# Nightscout Sweeto — UX & Visual Design Spec (As-Built)

## 1. Design Goal
Provide diabetic healthcare professionals accustomed to **Glooko** an immediately familiar clinical interface branded **sweeto** for reviewing self-hosted Nightscout data—requiring zero clinician training while respecting Nightscout's data model.

---

## 2. Visual Design System
- **Typography**: `Lato, Helvetica Neue, Helvetica, Arial, sans-serif` (14px base); clean bold sans-serif (`Helvetica Neue` / `Helvetica`) lowercase white wordmark (`sweeto`).
- **Core Palette**:
  - Top Brand Banner: `#3C90F1` (height `72px`)
  - Sub-Navigation Bar: `#FFFFFF` (height `64px`, `1px solid #E4E4E4` bottom border, `3px` `#3C90F1` active underline)
  - Canvas & Cards: `#F5F6FA` canvas, `#FFFFFF` cards with `1px solid #E2E6EC` borders
  - Text: `#161C22` primary, `#64707D` muted
- **5-Zone TIR Palette**:
  - Very High: bar `#E87A24` / text `#A55103`
  - High: bar `#F6C84C` / text `#997100`
  - Target Range: bar `#58C496` / text `#026E4F`
  - Low: bar `#F0716F` / text `#D44042`
  - Very Low: bar `#B8293D` / text `#8F0F1C`
- **AGP Chart Palette**:
  - Median & dashed Lowest–Highest envelope: `#005FAD`
  - 25–75% band: `rgba(165, 200, 255, 0.75)`
  - 10–90% band: `rgba(212, 227, 255, 0.75)`
  - Target Range lines & tint: `#73E2BC` / `rgba(7, 176, 129, 0.04)`

---

## 3. Shared Application Chrome (`DashboardShell.tsx`)
1. **Top Brand Banner**: `sweeto` wordmark (left) + circular initials avatar menu (right: unit switch, connection mode indicator, Disconnect).
2. **Primary Sub-NavBar**: 6 tabs — `Summary`, `Graphs`, `Logbook`, `History`, `Insights`, `Devices`.
3. **Patient / Nightscout Header Card**:
   - Displays local Patient Display Name override (from Settings) or Nightscout `customTitle` / hostname, plus optional `DOB`, `Diabetes Type`, active `Profile`, and uploader `Source`.
   - Right action buttons: *Create Report for Print (PDF)*, *Export CSV*, *Refresh*, *Disconnect*, plus *Settings* gear icon beside the title.
4. **Controller Bar**:
   - `Time:` preset dropdown (`1 Week`, `2 Weeks`, `30 Days`, `90 Days`, `Custom Range`), bounded Start/End date inputs (`start <= end <= today`), and `<` / `>` range step buttons (`>` disabled at today).
   - `Readings:` segmented toggle (`BG` | `CGM`) and `mmol/L` | `mg/dL` unit toggle (persisted to `sessionStorage`).
   - Non-blocking amber banner when treatments fail to load while glucose data succeeds.

---

## 4. Page & Modal Specifications

| View | Layout & Clinical Features |
|---|---|
| **Login (`ConnectionPage`)** | Centered white card under `#3C90F1` `sweeto` banner with `Nightscout Login` (URL, Token/Secret, Token Type, Units) and `Nurse Access Code` tabs. |
| **Summary (`SummaryView` + `AGPChart`)** | **Main Card**: *Glucose (CGM/BG)* with `24×140px` vertical 5-zone TIR bar, aligned swatch/range breakdown, `% Time CGM Active` (or `Readings / day` in BG mode), zebra-shaded stats table (`GMI` [N/A in BG mode], `Average`, `SD`, `CV`, `Median`, `Highest`, `Lowest`), and **AGP** chart with dynamic `yMax`, 3-column SVG legend, and `What is AGP?` modal.<br>**Conditional Sidebar (`310px`)**: Renders *Medication* (TDD + Basal/Bolus split) and *Diet* (avg daily carbs) **only when Nightscout has data**; empty sidebar cards (`Activity`, `Weight`, `Blood Pressure`, etc.) are omitted and the main card expands full-width. |
| **Graphs (`GraphsView`)** | 4 folder-style sub-tabs: **Overview** (AGP with `Percentiles`/`Average` toggles, 5-zone TIR strip, Hourly TIR bar chart), **Overlay** (`Overlay | Scatter | AGP` segmented toggle, `Connect Days`/`Average`, 7-day Mon–Sun sparkline selector; full-range Scatter/AGP/Avg, 14-day cap on individual lines), **Week View** (7-day paginated daily multi-track charts with glucose, Carbs diamonds, Bolus bars, and Events strip), **Calendar** (Mon–Sun mini-curve grid with click-to-drill-down), plus collapsible `GraphsLegend`. |
| **Logbook (`LogbookView`)** | 24-hour (`12A`–`11P`) pump-diary grid with dynamic `NIGHT / MORNING / AFTERNOON / EVENING` timeline header, stacked hourly cells (pastel glucose band, italic carbs, lavender bolus, dashed temp-basal bar spanning duration/midnight, note dot), Daily Totals column, header KPI strip, 5-column period averages footer, and conditional logged-notes panel. |
| **History (`HistoryView`)** | 2-column (`3fr 1fr`) layout: date-grouped chronological timeline with `32×32` color-coded category icons, unit-normalized BG badges, expandable notes (left), and sticky multi-select `Filters` sidebar with `Select All` / `Clear All`, `Other` fallback category, live counts, and search (right). |
| **Insights (`InsightsView`)** | Folder-style tabs: **Set/Site Change** (5-bucket ECharts percentile chart + sortable `-12h / +6h` sparkline table with Time-of-Day colors and `BG | CGM` toggle), **Temporary Basal Decrease**, **Temporary Basal Increase** (sortable `-1h / During / +4h` sparkline tables comparing `absolute` rates against scheduled basal profile and excluding `duration <= 0` cancellations), and **Glucose Patterns** (time-of-day hotspots + Mon–Sun TIR). |
| **Devices (`DevicesView`)** | 2-column `DevicesPresenter` layout: `300px` left device sidebar (`Insulin Pump` hidden for CGM-only users + `Connected Devices` sorted newest-first) and right detail pane with `Pump Profiles | Device Settings` segmented tabs, 50/50 Basal Rate table & step chart, Active Insulin Time (DIA), and unit-converted `I:C Ratio`, `Correction Factor (ISF)`, and `BG Targets` tables. |
| **Settings (`SettingsModal`)** | Glooko `Data Settings` modal: local-only Patient/Report Header (`Name`, `DOB`, `Diabetes Type`), `Pump BG Entry Settings`, `Target BG Ranges` (Lower / Before Meal / After Meal + 5-zone bounds with strict ascending validation and zero `mmol/L ↔ mg/dL` rounding drift), and `Daily Time Ranges*` with ordering validation and `Restore Default`. |
| **Print Report (`CreateReportModal`)** | 2-column `Create Report for Print` modal: Time Frame pills (disabling presets wider than loaded data + custom date validation), all 7 Report Type checkboxes with dynamic page estimates and interactive info panel, `Black and White` / `Color` radio toggle, comment box, and multi-page vector PDF export. |
