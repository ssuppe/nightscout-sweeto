# Nightscout Sweeto — Active Roadmap

## Stage 1: Project Scaffold, Core Data & Auth
- [x] Initialize Vite + React 19 + TypeScript + Tailwind CSS v4 + Vitest + oxlint scaffold
- [x] Implement `NightscoutClient` (entries, treatments, profile, status, devicestatus, Nurse Mode proxy) + unit tests
- [x] Implement `metrics.ts` (TIR with custom target ranges, GMI, Average, SD, CV, Median, Highest, Lowest, % Time CGM Active, AGP percentiles + min/max envelope, daily insulin/carb summaries, logbook bucketing) + unit tests
- [x] Implement Sweeto `ConnectionPage` (Manual Nightscout Login + Nurse Access Code) + unit tests

## Stage 2: App Shell & Summary Page
- [x] Build Glooko-faithful app chrome: Blue `#3C90F1` Top Banner (`sweeto` logo + session menu), White NavBar (`Summary`, `Graphs`, `Logbook`, `History`, `Insights`, `Devices`), Patient/Nightscout Header Card, and Controller Bar (Time Frame presets, date picker, `<`/`>` navigation, `BG | CGM` toggle, `mmol/L | mg/dL` toggle)
- [x] Build `SummaryView`: Glucose (CGM) vertical 5-zone TIR bar + table + `% Time CGM Active` + clinical stats table (GMI, Average, SD, CV, Median, Highest, Lowest) + AGP ECharts component (green target bands, 10–90% & 25–75% blue shading, solid median, dashed lowest–highest, `What is AGP?` modal)
- [x] Build conditional Right Sidebar (`Medication` / Insulin & `Diet` / Carbs cards shown only when data exists)

## Stage 3: Graphs & Logbook Views
- [x] Build `GraphsView` with sub-tabs: Overview, Overlay (day-of-week & weekly 24h curves), and Daily (per-day 24h glucose + carb/bolus markers)
- [x] Build `LogbookView`: chronological daily tabular logbook grouped by configurable time-of-day blocks with color-coded glucose values, carbs, and insulin boluses

## Stage 4: History, Insights, Devices & Settings
- [x] Build `HistoryView`: searchable, filterable treatment stream (boluses, carbs, temp basals, site/sensor changes, notes)
- [x] Build `InsightsView`: time-of-day hypo/hyper hotspots, day-of-week metrics comparison, and site-change / temp-basal insights
- [x] Build `DevicesView`: Nightscout profile schedules (Basal rate step chart & table, ICR, ISF, Target ranges, DIA) + device/uploader status
- [x] Build `SettingsModal`: custom target BG ranges, daily time-of-day blocks, units, and optional local-only Patient Name / DOB / Diabetes Type override

## Stage 5: PDF/CSV Export & Docker Deployment
- [x] Build Glooko-style `CreateReportModal` (time frame, section checkboxes, Color/B&W, comment) + multi-page PDF generator
- [x] Add CSV export utility (`csvExport.ts`) + unit tests
- [x] Add `Dockerfile`, `Caddyfile.prod` (port 8121, `/sweeto` subpath, `/api/nurse/*`), `docker-compose.yml`, `.env.example`, and `README.md`
- [x] Full verification gate (`npm test`, `npm run lint`, `npm run build`, and Playwright visual inspection)
