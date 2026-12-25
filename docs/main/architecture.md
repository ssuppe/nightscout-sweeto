# Nightscout Sweeto — Technical Architecture (As-Built)

## 1. System Overview
**nightscout-sweeto** is a browser-only, client-side clinical diabetes analytics SPA branded **sweeto**. It connects directly to a self-hosted [Nightscout](https://nightscout.github.io/) server (or through its own Caddy Nurse Mode proxy) and renders Glooko-familiar clinical reports with zero third-party data storage.

```mermaid
flowchart LR
  Browser["Browser SPA (React 19 + TS + ECharts)"]
  Caddy["Caddy Container (:8121 -> :80)"]
  NS["User's Nightscout API (/api/v1/*)"]

  Browser -- "Direct (CORS + Token / API Secret / JWT)" --> NS
  Browser -- "Nurse Mode (/api/nurse/* + X-Nurse-Access-Code)" --> Caddy
  Caddy -- "Validates passcode, strips header, injects token" --> NS
```

---

## 2. Tech Stack
- **UI**: React 19, TypeScript `~5.7`, Tailwind CSS v4, Lucide React
- **Visualizations**: Apache ECharts (`echarts` + `echarts-for-react`) + inline SVG sparklines
- **Export**: `jsPDF` (vector multi-page PDF reports), `PapaParse` (CSV export with formula neutralization)
- **Build & Quality**: Vite 6, Vitest + React Testing Library + jsdom (14 test files, 98 tests), `oxlint`
- **Production Runtime**: Multi-stage Docker (`node:20-alpine` → `caddy:alpine`), default port `8121`, root `/` and `/sweeto` subpath routing

---

## 3. Core Modules

### 3.1 Nightscout Client (`src/utils/nightscout.ts`)
- **Authentication**:
  - `AUTO` (default): 3-segment base64url JWT → `Authorization: Bearer`; hyphenated string → `?token=`; otherwise → `?api_secret=`; empty string `""` supported for public Nightscout instances.
  - Explicit overrides: `ACCESS_TOKEN`, `API_SECRET`, `JWT`.
  - **Nurse Mode**: When URL contains `/api/nurse`, sends `X-Nurse-Access-Code` header and omits query auth params.
- **Paginated Queries**:
  - `fetchEntries(from, to)` (`ENTRY_PAGE_SIZE = 50000`) and `fetchTreatments(from, to)` (`TREATMENT_PAGE_SIZE = 10000`) loop backward using exact `minTime` (decrementing by `1ms` only if `minTime >= currentToTime`) up to `MAX_PAGINATION_PAGES = 25`, preserving same-millisecond boundary records while deduplicating overlaps via `Map`.
- **Resilient Fetching (`DashboardShell.tsx`)**:
  - Static endpoints (`fetchProfile`, `fetchStatus`, `fetchDeviceStatus`) are fetched separately from date-scoped endpoints (`fetchEntries`, `fetchTreatments`).
  - `fetchProfile` and `fetchTreatments` degrade independently so glucose reports still render if a token lacks profile/treatment permissions or treatments time out.
- **Session Persistence (`src/App.tsx`)**:
  - Credentials (`url`, `token`, `tokenType`, `units`) live strictly in `sessionStorage` (guarded with `try/catch`); empty tokens (`""`) are preserved across reloads.

### 3.2 Clinical Analytics Engine (`src/utils/metrics.ts`)
- **Validation**: `isValidGlucoseEntry` requires finite `sgv > 0` and finite `date`.
- **Glucose Metrics (`calculateGlucoseMetrics`)**:
  - Mean, SD, CV (`SD / Mean * 100`), Median, Highest, Lowest, active days, `% Time CGM Active` (`count / (rangeDays * 288)` capped at 100%).
  - **GMI**: `3.31 + 0.02392 * meanMgdl`; marked clinically reliable when `activeDays >= 14 && cgmActivePercent >= 70`.
  - **5-Zone TIR**: Default consensus thresholds (`<54`, `54–69`, `70–180`, `181–250`, `>250 mg/dL`), customizable via `TargetRangeConfig`, distributed with `largestRemainder` so zones always sum to `100%` (and safely return all zeros on empty input).
- **AGP Percentiles (`calculateAGPPercentiles`)**:
  - 96 fifteen-minute bins (`min`, `p10`, `p25`, `p50`, `p75`, `p90`, `max`) with circular nearest-neighbor gap fill; returns `[]` when no valid positive SGVs exist.
- **Unit Normalization & Profiles**:
  - `MGDL_PER_MMOL = 18.018`; `normalizeTreatmentGlucoseMgdl(glucose, treatmentUnits, siteUnits)` converts `mmol/L` BG treatments to canonical `mg/dL`.
  - `getTimeAsSeconds(tv)` falls back to parsing `HH:MM` when `timeAsSeconds` is missing; `calculateScheduledDailyBasal` and `getScheduledBasalAtTime` wrap schedules that start after `00:00`.
- **Treatment Deduplication (`deduplicateTreatments`)**:
  - `O(N log N)` backward scan merging complementary bolus/carb uploads within 60s while preserving unrelated event types (`Temp Basal`, `BG Check`, `Site Change`, etc.).

### 3.3 Export Layer
- **CSV (`src/utils/csvExport.ts`)**: Always emits headers (even on empty arrays), skips invalid timestamps, neutralizes spreadsheet formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`), and defers `URL.revokeObjectURL`.
- **PDF (`src/components/CreateReportModal.tsx`)**: Vector `jsPDF` generator supporting Color / B&W, wrapped multi-line comments (`splitTextToSize`), paginated Logbook, Statistics & AGP summary, Daily Overlay, Daily Overview, Insights, and Device Settings scoped to the loaded window.

---

## 4. Deployment & Security (`Dockerfile`, `Caddyfile.prod`, `docker-compose.yml`, `vite.config.ts`)
- **Docker**: `npm ci --include=dev` followed by `NODE_ENV=production npm run build -- --base=$VITE_BASE`; supports root `/` and nested subpath builds.
- **Caddy Nurse Proxy (`/api/nurse/*` & `/sweeto/api/nurse/*`)**:
  - Returns `503` if `NURSE_ACCESS_CODE` is unset/empty (no default passcode).
  - Returns `401` on passcode mismatch; strips `X-Nurse-Access-Code` before proxying upstream.
  - Appends `token={$NURSE_NIGHTSCOUT_TOKEN:}` cleanly whether or not the request already has query parameters.
- **Vite Dev Proxy**: Mirrors `/api/nurse` and `/sweeto/api/nurse`, immediately destroys unauthorized `proxyReq` streams, strips `x-nurse-access-code`, and URL-encodes the Nightscout token.
