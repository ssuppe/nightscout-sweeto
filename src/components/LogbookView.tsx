import React, { useMemo } from 'react';
import { format, startOfHour } from 'date-fns';
import { GlucoseUnit } from '../utils/nightscout';
import type { NightscoutEntry, NightscoutTreatment } from '../utils/nightscout';
import {
  DEFAULT_TARGET_RANGE,
  DEFAULT_TIME_BLOCKS,
  deduplicateTreatments,
  formatGlucose,
  isValidGlucoseEntry,
  roundTo,
} from '../utils/metrics';
import type {
  DailyTimeBlocks,
  TargetRangeConfig,
} from '../utils/metrics';

export interface LogbookViewProps {
  entries: NightscoutEntry[];
  treatments: NightscoutTreatment[];
  units: GlucoseUnit;
  targets?: TargetRangeConfig;
  timeBlocks?: DailyTimeBlocks;
}

type GlucoseStatus = 'none' | 'veryLow' | 'low' | 'target' | 'high' | 'veryHigh';
type PeriodKey = 'night' | 'morning' | 'afternoon' | 'evening';

interface HourlyCellData {
  hour: number;
  avgGlucose: number | null;
  minGlucose: number | null;
  maxGlucose: number | null;
  readingCount: number;
  status: GlucoseStatus;
  carbs: number;
  bolus: number;
  hasTempBasal: boolean;
  tempBasalLabel: string | null;
  notes: string[];
}

interface DayNoteItem {
  id: string;
  timeLabel: string;
  text: string;
  eventType: string;
}

interface HourlyLogbookDay {
  dateKey: string;
  dateObj: Date;
  hours: HourlyCellData[];
  dailyAvg: number | null;
  dailyStatus: GlucoseStatus;
  dailyTir: number | null;
  dailyCarbs: number;
  dailyBolus: number;
  readingCount: number;
  notes: DayNoteItem[];
}

interface PeriodSegment {
  period: PeriodKey;
  label: string;
  startHour: number;
  span: number;
}

interface PeriodAverageSummary {
  period: PeriodKey;
  label: string;
  rangeLabel: string;
  avgGlucose: number | null;
  status: GlucoseStatus;
  avgCarbs: number;
  avgBolus: number;
  readingCount: number;
}

interface OverallSummary {
  totalDays: number;
  overallAvg: number | null;
  overallStatus: GlucoseStatus;
  overallTir: number | null;
  avgDailyCarbs: number;
  avgDailyBolus: number;
  totalReadings: number;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);

const PERIOD_LABELS: Record<PeriodKey, string> = {
  night: 'Night',
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
};

const PERIOD_ORDER: PeriodKey[] = ['night', 'morning', 'afternoon', 'evening'];

// Glooko pump-diary glucose cell colors (.value-bg.normal / .above / .under + 5-zone extremes)
const BG_CELL_STYLE: Record<GlucoseStatus, string> = {
  none: '',
  veryLow: 'bg-[#B8293D] text-white',
  low: 'bg-[#FFB3AF] text-[#8F0F1C]',
  target: 'bg-[#73E2BC] text-[#024D37]',
  high: 'bg-[#FFC094] text-[#7A3B00]',
  veryHigh: 'bg-[#E87A24] text-white',
};

const STATUS_DOT_STYLE: Record<GlucoseStatus, string> = {
  none: 'bg-[#C5CCD6]',
  veryLow: 'bg-[#B8293D]',
  low: 'bg-[#FFB3AF] ring-1 ring-[#D44042]/40',
  target: 'bg-[#73E2BC] ring-1 ring-[#026E4F]/30',
  high: 'bg-[#FFC094] ring-1 ring-[#A55103]/30',
  veryHigh: 'bg-[#E87A24]',
};

function formatHourShort(h: number): string {
  const hr = ((h % 24) + 24) % 24;
  if (hr === 0) return '12A';
  if (hr < 12) return `${hr}A`;
  if (hr === 12) return '12P';
  return `${hr - 12}P`;
}

function formatHourRangeLabel(h: number): string {
  const hr = ((h % 24) + 24) % 24;
  if (hr === 0) return '12 AM';
  if (hr < 12) return `${hr} AM`;
  if (hr === 12) return '12 PM';
  return `${hr - 12} PM`;
}

function getGlucoseStatus(mgdl: number, targets: TargetRangeConfig): GlucoseStatus {
  if (mgdl < targets.veryLow) return 'veryLow';
  if (mgdl < targets.low) return 'low';
  if (mgdl <= targets.high) return 'target';
  if (mgdl <= targets.veryHigh) return 'high';
  return 'veryHigh';
}

function getPeriodKey(hour: number, blocks: DailyTimeBlocks): PeriodKey {
  const inRange = (h: number, start: number, end: number) => {
    if (start === end) return false;
    return start < end ? h >= start && h < end : h >= start || h < end;
  };

  if (inRange(hour, blocks.morningStart, blocks.afternoonStart)) return 'morning';
  if (inRange(hour, blocks.afternoonStart, blocks.eveningStart)) return 'afternoon';
  if (inRange(hour, blocks.eveningStart, blocks.nightStart)) return 'evening';
  return 'night';
}

function buildPeriodSegments(blocks: DailyTimeBlocks): PeriodSegment[] {
  const segments: PeriodSegment[] = [];
  for (const h of HOURS) {
    const period = getPeriodKey(h, blocks);
    const prev = segments[segments.length - 1];
    if (prev && prev.period === period) {
      prev.span += 1;
    } else {
      segments.push({
        period,
        label: PERIOD_LABELS[period],
        startHour: h,
        span: 1,
      });
    }
  }
  return segments;
}

function formatDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

function isTempBasalTreatment(t: NightscoutTreatment): boolean {
  if (typeof t.duration === 'number' && t.duration <= 0) return false;
  const evt = (t.eventType || '').toLowerCase();
  return (
    evt.includes('temp basal') ||
    (typeof t.duration === 'number' &&
      t.duration > 0 &&
      (typeof t.absolute === 'number' || typeof t.percent === 'number'))
  );
}

function buildHourlyTooltip(cell: HourlyCellData, units: GlucoseUnit): string {
  const parts: string[] = [`${formatHourRangeLabel(cell.hour)}`];
  if (cell.avgGlucose !== null) {
    parts.push(
      `Avg ${cell.avgGlucose} ${units} (Min ${cell.minGlucose}, Max ${cell.maxGlucose} · ${cell.readingCount} ${
        cell.readingCount === 1 ? 'reading' : 'readings'
      })`,
    );
  }
  if (cell.carbs > 0) parts.push(`Carbs: ${cell.carbs}g`);
  if (cell.bolus > 0) parts.push(`Bolus: ${cell.bolus}U`);
  if (cell.tempBasalLabel) parts.push(`Temp Basal: ${cell.tempBasalLabel}`);
  if (cell.notes.length > 0) parts.push(`Note: ${cell.notes.join('; ')}`);
  return parts.join(' · ');
}

export const LogbookView: React.FC<LogbookViewProps> = ({
  entries,
  treatments,
  units,
  targets = DEFAULT_TARGET_RANGE,
  timeBlocks = DEFAULT_TIME_BLOCKS,
}) => {
  const { days, periodAverages, overall, allNotes } = useMemo(() => {
    const dayMap = new Map<
      string,
      {
        dateObj: Date;
        hourSgvs: number[][];
        hourCarbs: number[];
        hourBolus: number[];
        hourTempBasal: boolean[];
        hourTempBasalLabel: (string | null)[];
        hourNotes: string[][];
        dayNotes: DayNoteItem[];
      }
    >();

    const ensureDay = (d: Date) => {
      const key = formatDateKey(d);
      let rec = dayMap.get(key);
      if (!rec) {
        rec = {
          dateObj: new Date(d.getFullYear(), d.getMonth(), d.getDate()),
          hourSgvs: Array.from({ length: 24 }, () => []),
          hourCarbs: Array.from({ length: 24 }, () => 0),
          hourBolus: Array.from({ length: 24 }, () => 0),
          hourTempBasal: Array.from({ length: 24 }, () => false),
          hourTempBasalLabel: Array.from({ length: 24 }, () => null),
          hourNotes: Array.from({ length: 24 }, () => []),
          dayNotes: [],
        };
        dayMap.set(key, rec);
      }
      return rec;
    };

    const periodSgvs: Record<PeriodKey, number[]> = {
      night: [],
      morning: [],
      afternoon: [],
      evening: [],
    };
    const periodCarbs: Record<PeriodKey, number> = {
      night: 0,
      morning: 0,
      afternoon: 0,
      evening: 0,
    };
    const periodBolus: Record<PeriodKey, number> = {
      night: 0,
      morning: 0,
      afternoon: 0,
      evening: 0,
    };

    const allValidSgvs: number[] = [];
    let rawTotalCarbs = 0;
    let rawTotalBolus = 0;

    for (const e of entries) {
      if (!isValidGlucoseEntry(e)) continue;
      const d = new Date(e.date);
      if (Number.isNaN(d.getTime())) continue;
      const hr = d.getHours();
      const rec = ensureDay(d);
      rec.hourSgvs[hr].push(e.sgv);
      periodSgvs[getPeriodKey(hr, timeBlocks)].push(e.sgv);
      allValidSgvs.push(e.sgv);
    }

    const dedupedTreatments = deduplicateTreatments(treatments);
    for (let idx = 0; idx < dedupedTreatments.length; idx++) {
      const t = dedupedTreatments[idx];
      const ts = t.date || new Date(t.created_at).getTime();
      if (!Number.isFinite(ts)) continue;
      const d = new Date(ts);
      if (Number.isNaN(d.getTime())) continue;
      const hr = d.getHours();
      const rec = ensureDay(d);
      const period = getPeriodKey(hr, timeBlocks);

      if (typeof t.carbs === 'number' && Number.isFinite(t.carbs) && t.carbs > 0) {
        rec.hourCarbs[hr] += t.carbs;
        periodCarbs[period] += t.carbs;
        rawTotalCarbs += t.carbs;
      }
      if (typeof t.insulin === 'number' && Number.isFinite(t.insulin) && t.insulin > 0) {
        rec.hourBolus[hr] += t.insulin;
        periodBolus[period] += t.insulin;
        rawTotalBolus += t.insulin;
      }
      if (isTempBasalTreatment(t)) {
        const label =
          typeof t.absolute === 'number'
            ? `${roundTo(t.absolute, 2)} U/h`
            : typeof t.percent === 'number'
              ? `${t.percent}%`
              : 'Active';
        const durationMins =
          typeof t.duration === 'number' && Number.isFinite(t.duration) ? t.duration : 30;
        const endMs = ts + durationMins * 60_000 - 1;
        for (let curMs = startOfHour(ts).getTime(); curMs <= endMs; curMs += 3_600_000) {
          const curDate = new Date(curMs);
          const curHr = curDate.getHours();
          const curRec = ensureDay(curDate);
          curRec.hourTempBasal[curHr] = true;
          curRec.hourTempBasalLabel[curHr] = label;
        }
      }
      const trimmedNote = t.notes?.trim();
      if (trimmedNote) {
        rec.hourNotes[hr].push(trimmedNote);
        rec.dayNotes.push({
          id: t._id || `${ts}-${hr}-${idx}`,
          timeLabel: format(d, 'h:mm a'),
          text: trimmedNote,
          eventType: t.eventType || 'Note',
        });
      }
    }

    const builtDays: HourlyLogbookDay[] = Array.from(dayMap.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([dateKey, rec]) => {
        const allDaySgvs: number[] = [];
        let dayCarbs = 0;
        let dayBolus = 0;

        const hours: HourlyCellData[] = HOURS.map((hr) => {
          const sgvs = rec.hourSgvs[hr];
          const carbs = roundTo(rec.hourCarbs[hr], 0);
          const bolus = roundTo(rec.hourBolus[hr], 1);
          dayCarbs += rec.hourCarbs[hr];
          dayBolus += rec.hourBolus[hr];

          if (sgvs.length === 0) {
            return {
              hour: hr,
              avgGlucose: null,
              minGlucose: null,
              maxGlucose: null,
              readingCount: 0,
              status: 'none',
              carbs,
              bolus,
              hasTempBasal: rec.hourTempBasal[hr],
              tempBasalLabel: rec.hourTempBasalLabel[hr],
              notes: rec.hourNotes[hr],
            };
          }

          allDaySgvs.push(...sgvs);
          const avgMgdl = sgvs.reduce((acc, v) => acc + v, 0) / sgvs.length;
          const minMgdl = Math.min(...sgvs);
          const maxMgdl = Math.max(...sgvs);

          return {
            hour: hr,
            avgGlucose: formatGlucose(avgMgdl, units),
            minGlucose: formatGlucose(minMgdl, units),
            maxGlucose: formatGlucose(maxMgdl, units),
            readingCount: sgvs.length,
            status: getGlucoseStatus(avgMgdl, targets),
            carbs,
            bolus,
            hasTempBasal: rec.hourTempBasal[hr],
            tempBasalLabel: rec.hourTempBasalLabel[hr],
            notes: rec.hourNotes[hr],
          };
        });

        const dailyAvgMgdl =
          allDaySgvs.length > 0
            ? allDaySgvs.reduce((acc, v) => acc + v, 0) / allDaySgvs.length
            : null;
        const dailyInRangeCount = allDaySgvs.filter(
          (v) => v >= targets.low && v <= targets.high,
        ).length;
        const dailyTir =
          allDaySgvs.length > 0 ? Math.round((dailyInRangeCount / allDaySgvs.length) * 100) : null;

        return {
          dateKey,
          dateObj: rec.dateObj,
          hours,
          dailyAvg: dailyAvgMgdl !== null ? formatGlucose(dailyAvgMgdl, units) : null,
          dailyStatus: dailyAvgMgdl !== null ? getGlucoseStatus(dailyAvgMgdl, targets) : 'none',
          dailyTir,
          dailyCarbs: roundTo(dayCarbs, 0),
          dailyBolus: roundTo(dayBolus, 1),
          readingCount: allDaySgvs.length,
          notes: rec.dayNotes,
        };
      });

    const totalDays = builtDays.length;
    const overallAvgMgdl =
      allValidSgvs.length > 0
        ? allValidSgvs.reduce((acc, v) => acc + v, 0) / allValidSgvs.length
        : null;
    const overallInRangeCount = allValidSgvs.filter(
      (v) => v >= targets.low && v <= targets.high,
    ).length;
    const overallTir =
      allValidSgvs.length > 0
        ? Math.round((overallInRangeCount / allValidSgvs.length) * 100)
        : null;

    const overallSummary: OverallSummary = {
      totalDays,
      overallAvg: overallAvgMgdl !== null ? formatGlucose(overallAvgMgdl, units) : null,
      overallStatus: overallAvgMgdl !== null ? getGlucoseStatus(overallAvgMgdl, targets) : 'none',
      overallTir,
      avgDailyCarbs: totalDays > 0 ? roundTo(rawTotalCarbs / totalDays, 0) : 0,
      avgDailyBolus: totalDays > 0 ? roundTo(rawTotalBolus / totalDays, 1) : 0,
      totalReadings: allValidSgvs.length,
    };

    const periodRanges: Record<PeriodKey, string> = {
      night: `${formatHourRangeLabel(timeBlocks.nightStart)} – ${formatHourRangeLabel(timeBlocks.morningStart)}`,
      morning: `${formatHourRangeLabel(timeBlocks.morningStart)} – ${formatHourRangeLabel(timeBlocks.afternoonStart)}`,
      afternoon: `${formatHourRangeLabel(timeBlocks.afternoonStart)} – ${formatHourRangeLabel(timeBlocks.eveningStart)}`,
      evening: `${formatHourRangeLabel(timeBlocks.eveningStart)} – ${formatHourRangeLabel(timeBlocks.nightStart)}`,
    };

    const builtPeriodAverages: PeriodAverageSummary[] = PERIOD_ORDER.map((period) => {
      const sgvs = periodSgvs[period];
      const avgMgdl =
        sgvs.length > 0 ? sgvs.reduce((acc, v) => acc + v, 0) / sgvs.length : null;
      return {
        period,
        label: PERIOD_LABELS[period],
        rangeLabel: periodRanges[period],
        avgGlucose: avgMgdl !== null ? formatGlucose(avgMgdl, units) : null,
        status: avgMgdl !== null ? getGlucoseStatus(avgMgdl, targets) : 'none',
        avgCarbs: totalDays > 0 ? roundTo(periodCarbs[period] / totalDays, 0) : 0,
        avgBolus: totalDays > 0 ? roundTo(periodBolus[period] / totalDays, 1) : 0,
        readingCount: sgvs.length,
      };
    });

    const collectedNotes = builtDays.flatMap((day) =>
      day.notes.map((n) => ({
        ...n,
        dateLabel: format(day.dateObj, 'EEE, MMM d'),
      })),
    );

    return {
      days: builtDays,
      periodAverages: builtPeriodAverages,
      overall: overallSummary,
      allNotes: collectedNotes,
    };
  }, [entries, treatments, units, targets, timeBlocks]);

  const periodSegments = useMemo(() => buildPeriodSegments(timeBlocks), [timeBlocks]);

  const dateSpanLabel = useMemo(() => {
    if (days.length === 0) return '';
    const newest = days[0].dateObj;
    const oldest = days[days.length - 1].dateObj;
    if (days.length === 1) {
      return `${format(newest, 'MMM d, yyyy')} · 1 day`;
    }
    return `${format(oldest, 'MMM d')} – ${format(newest, 'MMM d, yyyy')} · ${days.length} days`;
  }, [days]);

  const thresholdLabels = useMemo(() => {
    const vl = formatGlucose(targets.veryLow, units);
    const l = formatGlucose(targets.low, units);
    const h = formatGlucose(targets.high, units);
    const vh = formatGlucose(targets.veryHigh, units);
    return {
      veryLow: `<${vl}`,
      low: `${vl}–${l}`,
      target: `${l}–${h}`,
      high: `${h}–${vh}`,
      veryHigh: `>${vh}`,
    };
  }, [targets, units]);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-md border border-[#E2E6EC] overflow-hidden">
        {/* Header Bar */}
        <div className="px-6 py-4 border-b border-[#E2E6EE] flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#161C22]">Logbook</h2>
            <p className="text-xs text-[#64707D]">
              {dateSpanLabel ? `${dateSpanLabel} · ` : ''}
              Hourly glucose averages ({units}), carbohydrates, bolus insulin, and daily totals.
            </p>
          </div>

          {days.length > 0 && (
            <div
              data-testid="logbook-header-stats"
              className="flex flex-wrap items-center gap-3 sm:gap-5 text-xs"
            >
              <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-[#F5F6FA] border border-[#E2E6EE]">
                <span className={`w-2.5 h-2.5 rounded-full ${STATUS_DOT_STYLE[overall.overallStatus]}`} />
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[#64707D] font-semibold">
                    Avg BG
                  </div>
                  <div className="font-bold text-[#161C22] tabular-nums">
                    {overall.overallAvg !== null ? `${overall.overallAvg} ${units}` : '—'}
                  </div>
                </div>
              </div>

              <div className="px-3 py-1.5 rounded bg-[#F5F6FA] border border-[#E2E6EE]">
                <div className="text-[10px] uppercase tracking-wide text-[#64707D] font-semibold">
                  In Range
                </div>
                <div className="font-bold text-[#026E4F] tabular-nums">
                  {overall.overallTir !== null ? `${overall.overallTir}%` : '—'}
                </div>
              </div>

              <div className="px-3 py-1.5 rounded bg-[#F5F6FA] border border-[#E2E6EE]">
                <div className="text-[10px] uppercase tracking-wide text-[#64707D] font-semibold">
                  Avg Carbs/Day
                </div>
                <div className="font-bold text-[#161C22] tabular-nums">
                  {overall.avgDailyCarbs > 0 ? `${overall.avgDailyCarbs}g` : '—'}
                </div>
              </div>

              <div className="px-3 py-1.5 rounded bg-[#F5F6FA] border border-[#E2E6EE]">
                <div className="text-[10px] uppercase tracking-wide text-[#64707D] font-semibold">
                  Avg Bolus/Day
                </div>
                <div className="font-bold text-[#161C22] tabular-nums">
                  {overall.avgDailyBolus > 0 ? `${overall.avgDailyBolus}U` : '—'}
                </div>
              </div>
            </div>
          )}
        </div>

        {days.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#64707D]">
            No readings or treatments in this date range.
          </div>
        ) : (
          <>
            {/* Glooko-style 24-hour Pump Diary Grid */}
            <div className="overflow-x-auto" data-testid="logbook-grid">
              <div className="min-w-[1060px]">
                {/* Row 1: Time-of-Day Period Header (.pump-diary-period) */}
                <div className="grid grid-cols-[92px_1fr_156px] border-b border-[#E2E6EE] bg-white">
                  <div className="bg-[#F5F6FA] border-r border-[#E2E6EE]" />
                  <div
                    data-testid="logbook-period-header"
                    className="grid grid-cols-[repeat(24,minmax(0,1fr))] relative pt-2 pb-1"
                  >
                    <div
                      aria-hidden="true"
                      className="absolute left-0 right-0 top-[15px] h-[2px] bg-[#E2E6EE] pointer-events-none"
                    />
                    {periodSegments.map((seg) => (
                      <div
                        key={`${seg.period}-${seg.startHour}`}
                        style={{ gridColumn: `span ${seg.span} / span ${seg.span}` }}
                        className="relative z-10 flex items-center pl-1.5"
                      >
                        <span className="inline-flex items-center border-l-2 border-[#E2E6EE] bg-white pl-1.5 pr-2 text-[11px] font-semibold uppercase tracking-wide text-[#545454]">
                          {seg.label}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="border-l border-[#E2E6EE] px-3 pt-2 pb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[#545454]">
                    <span>Total</span>
                  </div>
                </div>

                {/* Row 2: 24-Hour Column Labels (.pump-diary-hours) */}
                <div className="grid grid-cols-[92px_1fr_156px] border-b border-[#E2E6EE] bg-[#FAFBFD] text-[11px] font-semibold uppercase text-[#545454]">
                  <div className="bg-[#F5F6FA] border-r border-[#E2E6EE] px-2.5 py-1.5 text-right">
                    Date
                  </div>
                  <div className="grid grid-cols-[repeat(24,minmax(0,1fr))]">
                    {HOURS.map((hr) => (
                      <div
                        key={hr}
                        className={`py-1.5 text-center border-r border-[#E2E6EE] last:border-r-0 ${
                          hr === timeBlocks.morningStart ||
                          hr === timeBlocks.afternoonStart ||
                          hr === timeBlocks.eveningStart ||
                          hr === timeBlocks.nightStart
                            ? 'text-[#161C22] font-bold'
                            : ''
                        }`}
                      >
                        {formatHourShort(hr)}
                      </div>
                    ))}
                  </div>
                  <div className="border-l border-[#E2E6EE] px-3 py-1.5 text-left">
                    Daily Stats
                  </div>
                </div>

                {/* Daily Rows (.pump-diary-day-wrapper) */}
                <div className="divide-y divide-[#E2E6EE]">
                  {days.map((day) => (
                    <div
                      key={day.dateKey}
                      className="grid grid-cols-[92px_1fr_156px] bg-white hover:bg-[#FAFBFD] transition-colors"
                    >
                      {/* Date Column (.pump-diary-date) */}
                      <div className="bg-[#F5F6FA] border-r border-[#E2E6EE] px-2.5 py-2 text-right flex flex-col justify-center">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-[#545454] leading-tight">
                          {format(day.dateObj, 'EEE')}
                        </div>
                        <div className="text-xs font-bold uppercase text-[#161C22] leading-tight mt-0.5">
                          {format(day.dateObj, 'MMM d')}
                        </div>
                        <div className="text-[10px] text-[#64707D] leading-tight mt-0.5">
                          {format(day.dateObj, 'yyyy')}
                        </div>
                      </div>

                      {/* 24 Hourly Cells (.logbook-hour) */}
                      <div className="grid grid-cols-[repeat(24,minmax(0,1fr))]">
                        {day.hours.map((cell) => {
                          const hasAny =
                            cell.avgGlucose !== null ||
                            cell.carbs > 0 ||
                            cell.bolus > 0 ||
                            cell.hasTempBasal ||
                            cell.notes.length > 0;
                          const tooltip = hasAny ? buildHourlyTooltip(cell, units) : undefined;

                          return (
                            <div
                              key={cell.hour}
                              title={tooltip}
                              className="border-r border-[#E2E6EE] last:border-r-0 flex flex-col justify-between min-h-[62px] text-center select-none"
                            >
                              {/* Row 1: Glucose (.value-bg) */}
                              <div
                                data-testid={`bg-cell-${day.dateKey}-${cell.hour}`}
                                data-status={cell.status}
                                className={`h-[20px] flex items-center justify-center text-[11px] font-bold tabular-nums leading-none ${BG_CELL_STYLE[cell.status]}`}
                              >
                                {cell.avgGlucose !== null ? cell.avgGlucose : ''}
                              </div>

                              {/* Row 2: Carbs (.value-carbs.number) */}
                              <div
                                data-testid={`carb-cell-${day.dateKey}-${cell.hour}`}
                                className={`h-[18px] flex items-center justify-center text-[11px] leading-none tabular-nums ${
                                  cell.carbs > 0
                                    ? 'bg-[#E2E6EE] text-[#161C22] italic font-medium'
                                    : ''
                                }`}
                              >
                                {cell.carbs > 0 ? `${cell.carbs}g` : ''}
                              </div>

                              {/* Row 3: Bolus Insulin (.value-bolus > .bolus) */}
                              <div
                                data-testid={`bolus-cell-${day.dateKey}-${cell.hour}`}
                                className={`h-[18px] flex items-center justify-center text-[11px] leading-none tabular-nums ${
                                  cell.bolus > 0
                                    ? 'bg-[#E0B8F4] text-[#3B185F] font-semibold'
                                    : ''
                                }`}
                              >
                                {cell.bolus > 0 ? `${cell.bolus}U` : ''}
                              </div>

                              {/* Row 4: Basal Timeline & Note Indicator (.basal-line) */}
                              <div className="h-[6px] flex items-center justify-center relative">
                                {cell.hasTempBasal && (
                                  <div
                                    data-testid={`basal-bar-${day.dateKey}-${cell.hour}`}
                                    className="w-full h-[2px] border-b-2 border-dashed border-[#724C9E]"
                                  />
                                )}
                                {cell.notes.length > 0 && (
                                  <span
                                    aria-label="Note logged"
                                    className="w-1.5 h-1.5 rounded-full bg-[#3C90F1] absolute right-0.5"
                                  />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Daily Totals Column (.pump-diary-total) */}
                      <div
                        data-testid={`daily-totals-${day.dateKey}`}
                        className="border-l border-[#E2E6EE] bg-white px-3 py-1.5 flex flex-col justify-center text-[11px] leading-[16px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#545454]">Avg BG</span>
                          <span className="font-bold text-[#161C22] tabular-nums inline-flex items-center gap-1">
                            {day.dailyAvg !== null ? (
                              <>
                                <span
                                  className={`w-2 h-2 rounded-full ${STATUS_DOT_STYLE[day.dailyStatus]}`}
                                />
                                {day.dailyAvg}
                              </>
                            ) : (
                              '—'
                            )}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#545454]">In Range</span>
                          <span className="font-medium text-[#026E4F] tabular-nums">
                            {day.dailyTir !== null ? `${day.dailyTir}%` : '—'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#545454]">Carbs</span>
                          <span className="text-[#161C22] tabular-nums">
                            {day.dailyCarbs > 0 ? `${day.dailyCarbs}g` : '—'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#545454]">Bolus</span>
                          <span className="text-[#161C22] tabular-nums">
                            {day.dailyBolus > 0 ? `${day.dailyBolus}U` : '—'}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Period Averages Footer (.pump-diary-averages) */}
                <div
                  data-testid="logbook-period-averages"
                  className="grid grid-cols-5 border-t-2 border-[#E2E6EE] bg-white text-xs"
                >
                  {periodAverages.map((p) => (
                    <div
                      key={p.period}
                      className="px-3 py-2.5 border-r border-[#E2E6EE] flex flex-col gap-1"
                    >
                      <div className="text-center">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-[#161C22]">
                          {p.label}
                        </div>
                        <div className="text-[10px] text-[#64707D]">{p.rangeLabel}</div>
                      </div>
                      <div className="mt-1 space-y-0.5 text-[11px]">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#545454]">Avg BG</span>
                          <span className="font-bold text-[#161C22] tabular-nums inline-flex items-center gap-1">
                            {p.avgGlucose !== null ? (
                              <>
                                <span
                                  className={`w-2 h-2 rounded-full ${STATUS_DOT_STYLE[p.status]}`}
                                />
                                {p.avgGlucose} {units}
                              </>
                            ) : (
                              '—'
                            )}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#545454]">Carbs/day</span>
                          <span className="text-[#545454] tabular-nums">
                            {p.avgCarbs > 0 ? `${p.avgCarbs}g` : '—'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#545454]">Bolus/day</span>
                          <span className="text-[#545454] tabular-nums">
                            {p.avgBolus > 0 ? `${p.avgBolus}U` : '—'}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}

                  {/* Shaded Overall Average (.pump-diary-averages .week-avg) */}
                  <div className="px-3 py-2.5 bg-[#F1F1F1] flex flex-col gap-1">
                    <div className="text-center">
                      <div className="text-[11px] font-bold uppercase tracking-wide text-[#161C22]">
                        Overall
                      </div>
                      <div className="text-[10px] text-[#64707D]">
                        {overall.totalDays} {overall.totalDays === 1 ? 'day' : 'days'} avg
                      </div>
                    </div>
                    <div className="mt-1 space-y-0.5 text-[11px]">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#545454]">Avg BG</span>
                        <span className="font-bold text-[#161C22] tabular-nums">
                          {overall.overallAvg !== null ? `${overall.overallAvg} ${units}` : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#545454]">Carbs/day</span>
                        <span className="text-[#161C22] tabular-nums">
                          {overall.avgDailyCarbs > 0 ? `${overall.avgDailyCarbs}g` : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#545454]">Bolus/day</span>
                        <span className="text-[#161C22] tabular-nums">
                          {overall.avgDailyBolus > 0 ? `${overall.avgDailyBolus}U` : '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Glooko Logbook Legend (.logbook-legend-container / .pd-legend) */}
            <div
              data-testid="logbook-legend"
              className="px-6 py-3 bg-[#FAFBFD] border-t border-[#E2E6EE] flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#545454]"
            >
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="font-semibold text-[#161C22] uppercase tracking-wide text-[10px]">
                  Glucose ({units}):
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-3 rounded-xs bg-[#B8293D]" />
                  Very Low ({thresholdLabels.veryLow})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-3 rounded-xs bg-[#FFB3AF] border border-[#D44042]/30" />
                  Below ({thresholdLabels.low})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-3 rounded-xs bg-[#73E2BC] border border-[#026E4F]/25" />
                  In Range ({thresholdLabels.target})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-3 rounded-xs bg-[#FFC094] border border-[#A55103]/25" />
                  Above ({thresholdLabels.high})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-3 rounded-xs bg-[#E87A24]" />
                  Very High ({thresholdLabels.veryHigh})
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <span className="px-1.5 py-0.5 rounded-xs bg-[#E2E6EE] text-[#161C22] italic text-[10px] leading-none">
                    g
                  </span>
                  Carbs
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="px-1.5 py-0.5 rounded-xs bg-[#E0B8F4] text-[#3B185F] font-semibold text-[10px] leading-none">
                    U
                  </span>
                  Bolus Insulin
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-0 border-b-2 border-dashed border-[#724C9E]" />
                  Temp Basal
                </span>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Logged Notes Section (.pump-diary-note-wrapper) — omitted when no notes */}
      {allNotes.length > 0 && (
        <div
          data-testid="logbook-notes"
          className="bg-white rounded-md border border-[#E2E6EC] overflow-hidden"
        >
          <div className="px-6 py-2.5 bg-[#F5F6FA] border-b border-[#E2E6EE] flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#545454]">
              Logged Notes
            </h3>
            <span className="text-[11px] text-[#64707D] tabular-nums">
              {allNotes.length} {allNotes.length === 1 ? 'note' : 'notes'}
            </span>
          </div>
          <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {allNotes.map((note) => (
              <div
                key={note.id}
                className="text-xs px-3 py-2 rounded bg-[#FAFBFD] border border-[#EDF0F5]"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#64707D] mb-0.5">
                  <span className="font-bold text-[#161C22]">
                    {note.dateLabel} · {note.timeLabel}
                  </span>
                  <span className="text-[10px] uppercase tracking-wide">{note.eventType}</span>
                </div>
                <div className="text-[#161C22] leading-snug">{note.text}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
