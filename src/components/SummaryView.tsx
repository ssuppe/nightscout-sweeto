import React, { useMemo } from 'react';
import { HelpCircle } from 'lucide-react';
import { GlucoseUnit } from '../utils/nightscout';
import type {
  NightscoutEntry,
  NightscoutTreatment,
  NSProfileSettings,
} from '../utils/nightscout';
import {
  calculateGlucoseMetrics,
  calculateTreatmentSummary,
  DEFAULT_TARGET_RANGE,
  formatGlucose,
} from '../utils/metrics';
import type { TargetRangeConfig } from '../utils/metrics';
import type { ReadingSource } from '../types/settings';
import { AGPChart } from './AGPChart';

export interface SummaryViewProps {
  entries: NightscoutEntry[];
  treatments: NightscoutTreatment[];
  activeProfile: NSProfileSettings | null;
  units: GlucoseUnit;
  targets?: TargetRangeConfig;
  rangeDays: number;
  readingSource: ReadingSource;
}

export const SummaryView: React.FC<SummaryViewProps> = ({
  entries,
  treatments,
  activeProfile,
  units,
  targets = DEFAULT_TARGET_RANGE,
  rangeDays,
  readingSource,
}) => {
  const metrics = useMemo(
    () => calculateGlucoseMetrics(entries, units, targets, rangeDays),
    [entries, units, targets, rangeDays],
  );

  const treatmentSummary = useMemo(
    () => calculateTreatmentSummary(treatments, activeProfile, rangeDays),
    [treatments, activeProfile, rangeDays],
  );

  const hasSidebar = treatmentSummary.hasInsulinData || treatmentSummary.hasCarbData;

  const tVeryHigh = formatGlucose(targets.veryHigh, units);
  const tHigh = formatGlucose(targets.high, units);
  const tLow = formatGlucose(targets.low, units);
  const tVeryLow = formatGlucose(targets.veryLow, units);

  const step = units === GlucoseUnit.MMOL ? 0.1 : 1;
  const highRangeStart = Number((tHigh + step).toFixed(units === GlucoseUnit.MMOL ? 1 : 0));
  const lowRangeEnd = Number((tLow - step).toFixed(units === GlucoseUnit.MMOL ? 1 : 0));
  const effectiveDays = Number.isFinite(rangeDays) && rangeDays > 0 ? rangeDays : 1;
  const readingsPerDay = Number((metrics.readingCount / effectiveDays).toFixed(1));

  const tirRows = [
    {
      label: 'Very High',
      range: `> ${tVeryHigh} ${units}`,
      pct: metrics.timeInVeryHigh,
      barColor: '#E87A24',
      textColor: '#A55103',
      extended: false,
    },
    {
      label: 'High',
      range: highRangeStart <= tVeryHigh ? `${highRangeStart}-${tVeryHigh} ${units}` : '—',
      pct: metrics.timeInHigh,
      barColor: '#F6C84C',
      textColor: '#997100',
      extended: false,
    },
    {
      label: 'Target Range',
      range: `${tLow}-${tHigh} ${units}`,
      pct: metrics.timeInTarget,
      barColor: '#58C496',
      textColor: '#026E4F',
      extended: true,
    },
    {
      label: 'Low',
      range: lowRangeEnd >= tVeryLow ? `${tVeryLow}-${lowRangeEnd} ${units}` : '—',
      pct: metrics.timeInLow,
      barColor: '#F0716F',
      textColor: '#D44042',
      extended: false,
    },
    {
      label: 'Very Low',
      range: `< ${tVeryLow} ${units}`,
      pct: metrics.timeInVeryLow,
      barColor: '#B8293D',
      textColor: '#8F0F1C',
      extended: false,
    },
  ];

  const statsRows = [
    {
      label: 'GMI',
      value:
        readingSource === 'bg' || metrics.readingCount === 0
          ? 'N/A'
          : metrics.gmiReliable
            ? `${metrics.gmi}%`
            : `N/A (${metrics.gmi}%)`,
      tooltip:
        'Glucose Management Indicator estimates HbA1c from mean CGM glucose. Requires ≥14 days and ≥70% active CGM time for clinical reliability.',
    },
    {
      label: 'Average',
      value: metrics.readingCount ? `${metrics.mean} ${units}` : '—',
    },
    {
      label: 'SD',
      value: metrics.readingCount ? `${metrics.stdDev} ${units}` : '—',
    },
    {
      label: 'CV',
      value: metrics.readingCount ? `${metrics.cv}%` : '—',
    },
    {
      label: 'Median',
      value: metrics.readingCount ? `${metrics.median} ${units}` : '—',
    },
    {
      label: 'Highest',
      value: metrics.readingCount ? `${metrics.highest} ${units}` : '—',
    },
    {
      label: 'Lowest',
      value: metrics.readingCount ? `${metrics.lowest} ${units}` : '—',
    },
  ];

  return (
    <div
      className={`grid gap-3 items-start ${
        hasSidebar ? 'grid-cols-1 lg:grid-cols-[1fr_310px]' : 'grid-cols-1'
      }`}
    >
      {/* Left Primary Glucose + AGP InfoPanel */}
      <div className="bg-white rounded-[4px] border border-[#E2E6EC]">
        {/* Section 1: Glucose (CGM / BG) */}
        <section className="py-6 px-5" data-testid="info-panel-glucose">
          <header className="flex items-center gap-1.5 mb-5">
            <h2 className="text-[18px] leading-[22px] font-bold text-[#161C22]">
              Glucose ({readingSource === 'cgm' ? 'CGM' : 'BG'})
            </h2>
            <span
              title="Time in Range and summary statistics for the selected date window."
              className="text-[#161C22]/60 hover:text-[#1478D5] cursor-help"
            >
              <HelpCircle className="h-4 w-4" />
            </span>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-[auto_1fr] gap-6 items-start">
            {/* Left: SingleGlucoseColumn + SingleGlucoseColumnLabels + % Time CGM Active */}
            <div className="flex flex-col">
              <div className="flex items-start gap-2 pl-2">
                {/* Vertical 5-zone bar (Glooko: 24px x 140px) */}
                <div
                  className="w-[24px] h-[140px] rounded-[2px] overflow-hidden flex flex-col bg-[#EDF0F5] shrink-0"
                  aria-label="Time in Range bar"
                >
                  {metrics.readingCount > 0 &&
                    tirRows.map((row) =>
                      row.pct > 0 ? (
                        <div
                          key={row.label}
                          style={{
                            height: `${row.pct}%`,
                            backgroundColor: row.barColor,
                          }}
                          title={`${row.label}: ${row.pct}% (${row.range})`}
                        />
                      ) : null,
                    )}
                </div>

                {/* SingleGlucoseColumnLabels */}
                <div className="flex flex-col justify-center">
                  {tirRows.map((row) => (
                    <div
                      key={row.label}
                      className={`flex items-center ${row.extended ? 'h-[32px]' : 'h-[27px]'}`}
                    >
                      <span
                        className="w-[10px] h-[10px] shrink-0 mr-1"
                        style={{ backgroundColor: row.barColor }}
                      />
                      <span
                        className="w-[40px] pl-[5px] text-left text-[14px] font-medium tabular-nums shrink-0"
                        style={{ color: row.textColor }}
                      >
                        {row.pct}%
                      </span>
                      <div className="pl-2 flex items-baseline gap-1.5 whitespace-nowrap">
                        <span className="text-[14px] font-bold text-[#161C22]">
                          {row.label}
                        </span>
                        <span className="text-[13px] text-[#161C22]/75">
                          {row.range}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* % Time CGM Active / Readings per day Footer (Glooko chartStatsContainer) */}
              <div className="mt-2.5 ml-2 min-w-[288px] flex items-center justify-between bg-[#F5F6FA] rounded-[3px] px-2 py-1.5 text-[13px]">
                {readingSource === 'bg' ? (
                  <>
                    <span className="text-[#161C22]">Readings / day</span>
                    <span className="font-bold text-[#161C22] tabular-nums">
                      {readingsPerDay} ({metrics.readingCount} total)
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[#161C22]">% Time CGM Active</span>
                    <span className="font-bold text-[#161C22] tabular-nums">
                      {metrics.cgmActivePercent}% ({metrics.activeDays}{' '}
                      {metrics.activeDays === 1 ? 'day' : 'days'})
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Right: Glooko HorizontalTable with alternating #F5F6FA zebra shading */}
            <div className="w-full pr-1">
              <table
                aria-label="Glucose statistics"
                className="w-full border-collapse text-[14px]"
              >
                <tbody>
                  {statsRows.map((row, idx) => (
                    <tr
                      key={row.label}
                      className={`h-[26px] leading-[26px] ${idx % 2 === 0 ? 'bg-[#F5F6FA]' : 'bg-white'}`}
                    >
                      <th
                        scope="row"
                        className="text-left font-normal text-[#161C22] px-2 min-w-[100px]"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          {row.label}
                          {row.tooltip && (
                            <span
                              title={row.tooltip}
                              className="text-[#161C22]/60 hover:text-[#1478D5] cursor-help"
                            >
                              <HelpCircle className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </span>
                      </th>
                      <td className="text-right text-[#161C22]/75 pr-2 tabular-nums">
                        {row.value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Section 2: AGP */}
        <section className="py-6 px-5 border-t border-[#E2E6EC]">
          <AGPChart entries={entries} units={units} targets={targets} />
        </section>
      </div>

      {/* Right Sidebar: Unified Glooko InfoPanel — only rendered for categories with data */}
      {hasSidebar && (
        <aside
          data-testid="summary-sidebar-panel"
          className="bg-white rounded-[4px] border border-[#E2E6EC]"
        >
          {treatmentSummary.hasInsulinData && (
            <section className="p-4">
              <header className="flex items-center gap-1.5 mb-4">
                <h3 className="text-[18px] leading-[22px] font-bold text-[#161C22]">
                  Medication
                </h3>
                <span
                  title="Daily average insulin delivery calculated from Nightscout bolus treatments and scheduled basal profile."
                  className="text-[#161C22]/60 hover:text-[#1478D5] cursor-help"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                </span>
              </header>

              <div className="flex items-baseline justify-between mb-3">
                <span className="text-[13px] text-[#161C22]/75">Avg Total Daily Dose</span>
                <span className="text-[16px] font-bold text-[#161C22] tabular-nums">
                  {treatmentSummary.avgTotalDailyDose} U/day
                </span>
              </div>

              {/* Basal vs Bolus Split Bar */}
              {treatmentSummary.avgTotalDailyDose > 0 && (
                <div className="w-full h-2.5 rounded-[2px] overflow-hidden flex bg-[#EDF0F5] mb-3">
                  <div
                    style={{ width: `${treatmentSummary.basalPercent}%` }}
                    className="bg-[#3C90F1]"
                    title={`Basal: ${treatmentSummary.basalPercent}%`}
                  />
                  <div
                    style={{ width: `${treatmentSummary.bolusPercent}%` }}
                    className="bg-[#58C496]"
                    title={`Bolus: ${treatmentSummary.bolusPercent}%`}
                  />
                </div>
              )}

              <table className="w-full border-collapse text-[13px]">
                <tbody>
                  <tr className="h-[26px] bg-[#F5F6FA]">
                    <th scope="row" className="text-left font-normal text-[#161C22] px-2">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-[1px] bg-[#3C90F1]" />
                        Basal (Scheduled)
                      </span>
                    </th>
                    <td className="text-right text-[#161C22]/75 pr-2 tabular-nums">
                      {treatmentSummary.scheduledDailyBasal} U ({treatmentSummary.basalPercent}%)
                    </td>
                  </tr>
                  <tr className="h-[26px] bg-white">
                    <th scope="row" className="text-left font-normal text-[#161C22] px-2">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-[1px] bg-[#58C496]" />
                        Bolus ({treatmentSummary.totalBolusCount} logged)
                      </span>
                    </th>
                    <td className="text-right text-[#161C22]/75 pr-2 tabular-nums">
                      {treatmentSummary.avgDailyBolus} U ({treatmentSummary.bolusPercent}%)
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>
          )}

          {treatmentSummary.hasInsulinData && treatmentSummary.hasCarbData && (
            <hr className="border-t border-[#E2E6EC] m-0" />
          )}

          {treatmentSummary.hasCarbData && (
            <section className="p-4">
              <header className="flex items-center gap-1.5 mb-4">
                <h3 className="text-[18px] leading-[22px] font-bold text-[#161C22]">
                  Diet
                </h3>
                <span
                  title="Daily average carbohydrate intake from Nightscout treatments."
                  className="text-[#161C22]/60 hover:text-[#1478D5] cursor-help"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                </span>
              </header>

              <table className="w-full border-collapse text-[13px]">
                <tbody>
                  <tr className="h-[26px] bg-[#F5F6FA]">
                    <th scope="row" className="text-left font-normal text-[#161C22] px-2">
                      Avg Daily Carbs
                    </th>
                    <td className="text-right font-bold text-[#161C22] pr-2 tabular-nums">
                      {treatmentSummary.avgDailyCarbs} g/day
                    </td>
                  </tr>
                  <tr className="h-[26px] bg-white">
                    <th scope="row" className="text-left font-normal text-[#161C22] px-2">
                      Carb Entries
                    </th>
                    <td className="text-right text-[#161C22]/75 pr-2 tabular-nums">
                      {treatmentSummary.totalCarbEntries}
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>
          )}
        </aside>
      )}
    </div>
  );
};
