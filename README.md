# Nightscout Sweeto

A Glooko-familiar clinical diabetes analytics dashboard branded **sweeto** that connects directly to your personal [Nightscout](https://nightscout.github.io/) instance.

Built so diabetic healthcare professionals who are used to Glooko can effortlessly review self-hosted DIY Nightscout data with zero learning curve. Runs in a lightweight Docker container serving a browser-only SPA—all calculations run client-side in your browser, and no patient data is stored on external servers.

---

## Features

- **Summary & AGP** — Vertical 5-zone Time in Range stacked bar and breakdown, `% Time CGM Active` (or `Readings / day` in BG mode), zebra-shaded clinical stats (*GMI*, *Average*, *SD*, *CV*, *Median*, *Highest*, *Lowest*), Ambulatory Glucose Profile (**AGP**) with 10–90% & 25–75% bands and dashed Lowest–Highest envelope, plus conditional *Medication* (TDD + Basal/Bolus split) and *Diet* (average daily carbs) sidebar cards that are automatically omitted when Nightscout has no data for them.
- **Graphs** — Four sub-views with a collapsible legend:
  - *Overview*: AGP with `Percentiles` / `Average` toggles, 5-zone TIR summary strip, and Hourly Time in Range chart.
  - *Overlay*: `Overlay` / `Scatter` / `AGP` modes with 7-day Mon–Sun sparkline filters.
  - *Week View*: Paginated 24-hour daily multi-track charts combining glucose, carb diamonds, bolus bars, and an events strip.
  - *Calendar*: Mon–Sun weekly mini-curve grid with click-to-drill-down.
- **Logbook** — Classic 24-hour (`12A`–`11P`) pump-diary grid with dynamic *Night / Morning / Afternoon / Evening* headers, color-coded hourly glucose, carbs, bolus, and temp-basal duration bars (including midnight crossings), daily totals, and period averages.
- **History** — Two-column date-grouped chronological timeline of treatments (boluses, carbs, temp basals, BG readings, site/sensor changes, exercise, notes) with a multi-select `Filters` sidebar and live search.
- **Insights** — Folder-tab clinical pattern views for *Set/Site Change* (5-bucket percentile chart + sortable `-12h / +6h` sparkline table), *Temporary Basal Decrease*, *Temporary Basal Increase* (classified against your scheduled basal profile), and *Glucose Patterns* (time-of-day hotspots and day-of-week TIR).
- **Devices** — Two-column *Pump Profiles* and *Device Settings* view powered by Nightscout `/api/v1/profile` and `/api/v1/devicestatus`: 50/50 Basal Rate table & step chart, Active Insulin Time (DIA), unit-converted *I:C Ratio*, *Correction Factor (ISF)*, *BG Targets*, and connected uploader/loop status.
- **Data & Display Settings** — Customize Target BG Ranges (Lower, Before Meal, After Meal, Very Low/High), Daily Time Ranges, preferred units (`mmol/L` or `mg/dL`), and optional local-only Patient Name / DOB / Diabetes Type header overrides for clinical printouts.
- **Create Report for Print (PDF) & CSV Export** — Glooko-style 2-column print builder (Time Frame selector, section checkboxes with dynamic page estimates, Color vs. Black & White, optional appointment comment) producing multi-page vector PDFs, plus formula-safe CSV exports for glucose entries and treatments.
- **Nurse Mode Access Code** — Lower the barrier for clinics and caregivers by configuring a simple passcode in Docker/Caddy so medical staff can view reports without copying long Nightscout URLs or read tokens.
- **Session-Only & Resilient** — Credentials stay in browser `sessionStorage` only; supports API Secrets, Access Tokens, JWTs, and public Nightscout instances; paginates 90-day histories automatically and degrades gracefully if treatments or profile endpoints fail.

---

## User Guide (Self-Hosting & Setup)

### Prerequisites on Your Nightscout Server
For direct browser connections (**Nightscout Login**), your Nightscout instance must allow browser CORS requests:
```env
CORS_ALLOW_ORIGIN=*
```
*(When using **Nurse Mode**, requests are proxied server-side through Caddy so browser CORS is not required.)*

### 1. Self-Hosting via Docker Compose
```bash
git clone https://github.com/ssuppe/nightscout-sweeto.git
cd nightscout-sweeto
cp .env.example .env   # Optional: configure Nurse Mode credentials
docker compose up --build -d
```
Open **`http://localhost:8121/`** in your browser.

### 2. Nurse Mode (Clinician & Caregiver Access)
To enable one-code clinician sign-in, set these variables in `.env`:

```env
NURSE_ACCESS_CODE=your_clinic_passcode
NURSE_NIGHTSCOUT_URL=https://your-nightscout.example.com
NURSE_NIGHTSCOUT_TOKEN=your_read_token
```

- `NURSE_NIGHTSCOUT_URL` should be the origin only (no trailing slash).
- If `NURSE_ACCESS_CODE` is left empty, `/api/nurse/*` returns `503` (disabled by default).
- Caddy validates `X-Nurse-Access-Code`, strips it before proxying upstream, and injects your read token server-side.

### 3. Subpath Hosting (`/sweeto`)
To serve the dashboard under `/sweeto/` behind a reverse proxy, build with `VITE_BASE=/sweeto/`:
```bash
docker build --build-arg VITE_BASE=/sweeto/ -t nightscout-sweeto .
```
[`Caddyfile.prod`](Caddyfile.prod) includes built-in SPA and Nurse Mode proxy rules for both `/` and `/sweeto/*`.

---

## Developer & Contributor Guide

### Prerequisites
- Node.js 20+
- npm

### Local Development
```bash
npm install
npm run dev       # Starts Vite dev server at http://localhost:5173
```

### Verification Commands
```bash
npm test          # Vitest + React Testing Library (14 suites, 98 tests)
npm run lint      # oxlint static analysis
npm run build     # TypeScript check (tsc -b) + Vite production build
```

### Documentation
- [Technical Architecture](docs/main/architecture.md) — Data flow, Nightscout client, clinical math invariants, and Caddy security.
- [UX & Visual Design Spec](docs/design/ux_spec.md) — Design tokens, 5-zone TIR palette, and page-by-page layout specifications.
- [Engineering Guide](AGENTS.md) — Project invariants and TDD workflow.

---

## Tech Stack
- **React 19** + **TypeScript**
- **Vite 6** + **Tailwind CSS v4**
- **Apache ECharts** (`echarts` + `echarts-for-react`)
- **Lucide React**
- **jsPDF** + **PapaParse**
- **Vitest** + **React Testing Library** + **oxlint**
- **Caddy** (production SPA server & Nurse Mode reverse proxy)

---

## AI-Driven Development Disclaimer
*This software was developed primarily with AI assistance and includes extensive automated unit tests across clinical calculations and UI views. Please always verify numbers against your Nightscout instance and never rely on it as a standalone medical device.*

---

## Related & Credits
- [Nightscout](https://nightscout.github.io/) — Open-source DIY CGM data platform
- [Nightscout Lucid](https://github.com/ssuppe/nightscout-lucid) — Sibling Dexcom Clarity-inspired Nightscout dashboard
