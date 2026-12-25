# Nightscout Sweeto

A Glooko-familiar clinical glucose analytics dashboard that connects directly to your personal [Nightscout](https://nightscout.github.io/) instance.

Designed for diabetic healthcare professionals who are used to Glooko, allowing them to review self-hosted DIY Nightscout data with zero learning curve. All calculations run client-side in the browser; no patient data is stored on external servers.

---

## Features

- **Summary** — Vertical 5-zone Time in Range bar & breakdown, `% Time CGM Active`, clinical stats (*GMI*, *Average*, *SD*, *CV*, *Median*, *Highest*, *Lowest*), Ambulatory Glucose Profile (**AGP**) with dashed lowest–highest envelope, plus conditional *Medication* & *Diet* sidebar cards (automatically omitted when no data exists).
- **Graphs** — *Overview* (AGP + Hourly TIR), *Overlay* (day-of-week filterable 24-hour curves), and *Daily* (consecutive 24-hour curves with carb/bolus totals).
- **Logbook** — Classic chronological daily table grouped into configurable time-of-day blocks (*Night*, *Morning*, *Afternoon*, *Evening*) with color-coded glucose averages, carbs, and boluses.
- **History** — Searchable, category-filterable chronological stream of Nightscout treatments (boluses, carbs, temp basals, site/sensor changes, notes).
- **Insights** — Time-of-day hypo/hyper pattern flags, day-of-week stability comparison, and pump/site-change activity.
- **Devices** — Nightscout profile schedules (*Basal Rate* step chart & table, *Carb Ratios*, *ISF*, *Target Ranges*, *DIA*) and connected uploader/loop status.
- **Settings** — Custom target BG ranges, daily time-of-day blocks, units (`mmol/L` / `mg/dL`), and local-only Patient Name / DOB / Diabetes Type header overrides for clinical printouts.
- **Create Report for Print (PDF) & CSV Export** — Generate multi-page clinical PDFs (Color or B&W, with optional appointment note) and export raw glucose/treatment CSVs.
- **Nurse Mode Access Code** — Pre-configure a simple clinic passcode in Docker/Caddy so clinicians can pull up reports without copying Nightscout URLs or tokens.

---

## Quick Start (Self-Hosting via Docker)

```bash
cp .env.example .env   # Optional: configure NURSE_ACCESS_CODE for clinician login
docker compose up --build -d
```

Open `http://localhost:8121/` in your browser.

For subpath hosting (e.g. `/sweeto`), pass `VITE_BASE=/sweeto/` as a Docker build argument.

---

## Local Development

```bash
npm install
npm run dev       # http://localhost:5173
npm test          # Vitest + React Testing Library
npm run lint      # oxlint
npm run build     # TypeScript check + Vite production build
```
