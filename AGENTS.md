# Nightscout Sweeto — Engineering Guide

## Project Overview
**nightscout-sweeto** is a browser-only, client-side Nightscout analytics dashboard branded **sweeto** that mirrors the look, feel, and clinical workflows of Glooko so diabetic healthcare professionals can effortlessly read self-hosted DIY Nightscout data.

## Tech Stack
- **React 19** + **TypeScript** (`~5.7`)
- **Vite 6** + **Tailwind CSS v4**
- **Apache ECharts** (`echarts` + `echarts-for-react`) for AGP, Overlay, Daily, and Basal charts
- **Lucide React** for UI icons
- **jsPDF** + **html2canvas** for multi-page clinical PDF reports
- **PapaParse** for CSV export
- **Vitest** + **React Testing Library** + **jsdom** for testing
- **oxlint** for linting
- **Caddy** (production static SPA server + `/api/nurse/*` Nurse Access Code proxy)

## Design System Invariants
- **Font**: `Lato, Helvetica, Arial, sans-serif` (14px base)
- **Top Brand Banner**: `#3C90F1`, 72px height, white lowercase `sweeto` wordmark
- **Sub-Navigation**: `#FFFFFF`, 64px height, `1px solid #E4E4E4` border, 3px `#3C90F1` active underline
- **Canvas & Cards**: `#F5F6FA` canvas, `#FFFFFF` cards with `1px solid #E2E6EC` borders
- **5-Zone TIR Palette**:
  - Very High: bar `#E87A24` / text `#A55103`
  - High: bar `#F6C84C` / text `#997100`
  - Target Range: bar `#58C496` / text `#026E4F`
  - Low: bar `#F0716F` / text `#D44042`
  - Very Low: bar `#B8293D` / text `#8F0F1C`
- **Empty Sidebar Cards**: Omit sidebar cards (`Medication`, `Diet`, etc.) when Nightscout has no data for them.

## Development Workflow
- Follow strict **Red/Green TDD**: write failing tests first, implement minimal code to pass, then refactor.
- Keep `TASKS.md` updated as the active roadmap.
- **Verification Gates** (must pass before completing each stage):
  - `npm test`
  - `npm run lint`
  - `npm run build`
