# Nightscout Sweeto

A Glooko-familiar clinical diabetes analytics dashboard branded **sweeto** that connects directly to your personal [Nightscout](https://nightscout.github.io/) instance.

Built so diabetic healthcare professionals who are used to Glooko can effortlessly review self-hosted DIY Nightscout data with zero learning curve. Runs in a lightweight Docker container serving a browser-only SPA—all calculations run client-side in your browser, and no patient data is stored on external servers.

---

## Features

- **Summary & AGP** — Vertical 5-zone Time in Range stacked bar and breakdown, `% Time CGM Active` (or `Readings / day` in BG mode), zebra-shaded clinical stats (*GMI*, *Average*, *SD*, *CV*, *Median*, *Highest*, *Lowest*), Ambulatory Glucose Profile (**AGP**) with 10–90% & 25–75% bands and dashed Lowest–Highest envelope, plus conditional *Medication* (TDD + Basal/Bolus split) and *Diet* (average daily carbs) sidebar cards that are automatically omitted when Nightscout has no data for them.
- **Graphs** — Four sub-views with a collapsible legend: *Overview* (AGP + Hourly TIR), *Overlay* (`Overlay` / `Scatter` / `AGP` with Mon–Sun sparkline filters), *Week View* (paginated 24-hour multi-track charts with glucose, carb diamonds, bolus bars, and events), and *Calendar* (Mon–Sun mini-curve grid with click-to-drill-down).
- **Logbook** — Classic 24-hour (`12A`–`11P`) pump-diary grid with dynamic *Night / Morning / Afternoon / Evening* headers, color-coded hourly glucose, carbs, bolus, and temp-basal duration bars (including midnight crossings), daily totals, and period averages.
- **History** — Two-column date-grouped chronological timeline of treatments (boluses, carbs, temp basals, BG readings, site/sensor changes, exercise, notes) with a multi-select `Filters` sidebar and live search.
- **Insights** — Folder-tab clinical pattern views for *Set/Site Change* (5-bucket percentile chart + sortable `-12h / +6h` sparkline table), *Temporary Basal Decrease*, *Temporary Basal Increase* (classified against your scheduled basal profile), and *Glucose Patterns* (time-of-day hotspots and day-of-week TIR).
- **Devices** — Two-column *Pump Profiles* and *Device Settings* view powered by Nightscout `/api/v1/profile` and `/api/v1/devicestatus`: 50/50 Basal Rate table & step chart, Active Insulin Time (DIA), unit-converted *I:C Ratio*, *Correction Factor (ISF)*, *BG Targets*, and connected uploader/loop status.
- **Data & Display Settings** — Customize Target BG Ranges (Lower, Before Meal, After Meal, Very Low/High), Daily Time Ranges, preferred units (`mmol/L` or `mg/dL`), and optional local-only Patient Name / DOB / Diabetes Type header overrides for clinical printouts.
- **Create Report for Print (PDF) & CSV Export** — Glooko-style 2-column print builder (Time Frame selector, section checkboxes with dynamic page estimates, Color vs. Black & White, optional appointment comment) producing multi-page vector PDFs, plus formula-safe CSV exports for glucose entries and treatments.
- **Nurse Mode Access Code** — Lower the technical barrier for clinics and caregivers by pre-configuring a simple passcode in Docker/Caddy so medical staff can pull up reports without copying Nightscout URLs or read tokens.
- **Session-Only & Resilient** — Credentials stay in browser `sessionStorage` only; supports API Secrets, Access Tokens, JWTs, and public Nightscout instances; paginates 90-day histories automatically and degrades gracefully if treatments or profile endpoints fail.

---

## Screenshots

<details open>
<summary><b>Click to expand/collapse screenshots</b></summary>
<br/>

### Connection & Login
<p align="center">
  <img src="./docs/screenshots/1_login.png" alt="Nightscout Login Screen" width="420" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="./docs/screenshots/2_nurse_code.png" alt="Nurse Access Code Screen" width="420" />
</p>

### Clinical Reports & Views
<p align="center">
  <img src="./docs/screenshots/3_summary.png" alt="Summary and AGP" width="520" /><br/>
  <em>Summary & AGP: 5-zone TIR bar, clinical stats table, AGP percentile chart, and conditional Medication/Diet sidebar.</em>
</p>

<p align="center">
  <img src="./docs/screenshots/4_graphs.png" alt="Graphs Overview" width="520" /><br/>
  <em>Graphs: Overview, Overlay, Week View, and Calendar sub-tabs with collapsible legend.</em>
</p>

<p align="center">
  <img src="./docs/screenshots/5_logbook.png" alt="24-Hour Pump Diary Logbook" width="520" /><br/>
  <em>Logbook: 24-hour pump-diary grid with color-coded glucose, carbs, boluses, temp basals, and period averages.</em>
</p>

<p align="center">
  <img src="./docs/screenshots/6_history.png" alt="Treatment History" width="520" /><br/>
  <em>History: date-grouped event timeline paired with a multi-select Filters sidebar.</em>
</p>

<p align="center">
  <img src="./docs/screenshots/7_insights.png" alt="Pump and Glucose Insights" width="520" /><br/>
  <em>Insights: Set/Site Change percentile chart & sparkline table, Temp Basal Decrease/Increase, and Glucose Patterns.</em>
</p>

<p align="center">
  <img src="./docs/screenshots/8_devices.png" alt="Devices and Pump Profiles" width="520" /><br/>
  <em>Devices: Pump Profiles (Basal schedule & step chart, I:C Ratio, ISF, BG Targets, DIA) and connected uploader status.</em>
</p>
</details>

---

## 🚀 User Guide (How to Run & Self-Host)

### Prerequisites on Your Nightscout Server
For direct browser connections (**Nightscout Login**), your Nightscout instance must allow browser CORS requests:
```env
CORS_ALLOW_ORIGIN=*
```
*(When using **Nurse Mode**, requests are proxied server-side through Caddy so browser CORS is not required.)*

### 1. Self-Hosting via Docker (As-Is)
To run your own container instance on a Synology NAS, Raspberry Pi, Unraid, Portainer, or VPS:

#### Option A: Download Standalone Release (No Git required)
1. Download the latest `deployment.zip` from [GitHub Releases](https://github.com/ssuppe/nightscout-sweeto/releases).
2. Unzip it on your server or NAS.
3. Copy `nightscout-sweeto.env.example` to `nightscout-sweeto.env` and edit your credentials (optional).
4. Run:
   ```bash
   docker compose up -d
   ```
   *(Or run `./up.sh`)*

#### Option B: From a Cloned Git Repository
```bash
git clone https://github.com/ssuppe/nightscout-sweeto.git
cd nightscout-sweeto
cp .env.example .env   # Optional: configure Nurse Mode credentials
docker compose up --build -d
```
Open **`http://localhost:8121/`** in your browser.

### 2. Nurse Mode (Clinician & Caregiver Access)
Self-hosters can configure Nurse Access credentials in `.env` or `docker-deploy/nightscout-sweeto.env`:

```env
NURSE_ACCESS_CODE=your_clinic_passcode
NURSE_NIGHTSCOUT_URL=https://your-nightscout.example.com
NURSE_NIGHTSCOUT_TOKEN=your_read_token
```

- `NURSE_NIGHTSCOUT_URL` must be origin-only (no trailing slash).
- If `NURSE_ACCESS_CODE` is left blank, `/api/nurse/*` returns `503` (disabled).
- When enabled, medical staff can click **Nurse Access Code** and enter your passcode to pull up reports automatically without exposing your Nightscout URL or token.

For full standalone hosting instructions, see the [Docker Deployment Guide](docker-deploy/README.md).

### 3. Subpath Hosting (`/sweeto`)
To serve behind a reverse proxy at `/sweeto/`:
```bash
docker build --build-arg VITE_BASE=/sweeto/ -t nightscout-sweeto .
```
[`Caddyfile.prod`](Caddyfile.prod) includes built-in SPA and Nurse Mode proxy rules for both `/` and `/sweeto/*`.

---

## 🛠️ Developer & Contributor Guide

### Prerequisites
- Node.js 20+
- npm

### Local Development Setup
```bash
git clone https://github.com/ssuppe/nightscout-sweeto.git
cd nightscout-sweeto
npm install
npm run dev       # http://localhost:5173
```

### Verification Commands
```bash
npm test          # Vitest + React Testing Library (14 suites, 98 tests)
npm run lint      # oxlint static analysis
npm run build     # TypeScript check (tsc -b) + Vite production build
```

### Documentation & Maintainer Guides
- [Maintainer & Deployment Guide](docs/MAINTAINERS.md) — `just` task runner (`just build`, `just run-local`, `just release v1.0.0`).
- [Technical Architecture](docs/main/architecture.md) — Data flow, Nightscout client, clinical math invariants, and Caddy security.
- [UX & Visual Design Spec](docs/design/ux_spec.md) — Design tokens, 5-zone TIR palette, and page-by-page layout specs.

---

## Tech Stack
- **React 19** + **TypeScript**
- **Vite 6** + **Tailwind CSS v4**
- **Apache ECharts** (`echarts` + `echarts-for-react`)
- **Lucide React**
- **jsPDF** + **PapaParse**
- **Vitest** + **React Testing Library** + **oxlint**
- **Caddy** (production HTTP server & Nurse Mode reverse proxy)

---

## AI-Driven Development
*Please note: This software was written primarily with AI assistance and includes extensive automated tests across clinical math and UI views, but please always verify numbers against your Nightscout instance.*

---

## Related & Credits
- [Nightscout Docs](https://nightscout.github.io/)
- [Nightscout Lucid](https://github.com/ssuppe/nightscout-lucid) — Sibling Dexcom Clarity-inspired Nightscout dashboard
