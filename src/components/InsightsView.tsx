import React, { useMemo, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import {
  ArrowDown,
  ArrowUp,
  AlertTriangle,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { GlucoseUnit } from '../utils/nightscout';
import type {
  NightscoutEntry,
  NightscoutTreatment,
  NSProfileSettings,
} from '../utils/nightscout';
import {
  calculateGlucoseMetrics,
  DEFAULT_TARGET_RANGE,
  DEFAULT_TIME_BLOCKS,
  formatGlucose,
  getScheduledBasalAtTime,
  normalizeTreatmentGlucoseMgdl,
} from '../utils/metrics';
import type { DailyTimeBlocks, TargetRangeConfig } from '../utils/metrics';

export interface InsightsViewProps {
  entries: NightscoutEntry[];
  treatments: NightscoutTreatment[];
  units: GlucoseUnit;
  targets?: TargetRangeConfig;
  timeBlocks?: DailyTimeBlocks;
  activeProfile?: NSProfileSettings | null;
  siteUnits?: string;
}

type InsightsTabId = 'site_change' | 'temp_basal_decrease' | 'temp_basal_increase' | 'patterns';
type ReadingsSource = 'cgm' | 'bg';
type SortDir = 'asc' | 'desc';
type SiteSortField = 'date' | 'time' | 'elapsed';
type BasalSortField = 'date' | 'time' | 'rate' | 'duration';

interface GlucosePoint {
  ts: number;
  sgv: number; // always mg/dL internally
}

interface SiteChangeRow {
  id: string;
  ts: number;
  elapsedMs: number | null;
  bucketIndex: number | null; // 0..4 => <=1d, 2d, 3d, 4d, >=5d
  prePoints: GlucosePoint[];
  postPoints: GlucosePoint[];
  preAvgMgdl: number | null;
  postAvgMgdl: number | null;
}

interface TempBasalRow {
  id: string;
  ts: number;
  durationMin: number;
  rateLabel: string;
  rateNumeric: number;
  isSuspended: boolean;
  direction: 'decrease' | 'increase';
  prePoints: GlucosePoint[];
  duringPoints: GlucosePoint[];
  postPoints: GlucosePoint[];
  preAvgMgdl: number | null;
  duringAvgMgdl: number | null;
  postAvgMgdl: number | null;
}

const DOW_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const JS_DOW_MAP = [1, 2, 3, 4, 5, 6, 0];
const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

const BUCKET_LABELS = ['≤1 Day', '2 Days', '3 Days', '4 Days', '≥5 Days'];

// Glooko pump_insights.html Time-of-Day palette
const TOD_COLORS = {
  morning: '#F2BE2F',
  afternoon: '#52BDCC',
  evening: '#8B68C6',
  night: '#4E4774',
} as const;

function getTreatmentTimestamp(t: NightscoutTreatment): number {
  if (typeof t.date === 'number' && Number.isFinite(t.date)) return t.date;
  return new Date(t.created_at).getTime();
}

function getTimeOfDayKey(
  hour: number,
  blocks: DailyTimeBlocks,
): 'morning' | 'afternoon' | 'evening' | 'night' {
  if (hour >= blocks.morningStart && hour < blocks.afternoonStart) return 'morning';
  if (hour >= blocks.afternoonStart && hour < blocks.eveningStart) return 'afternoon';
  if (
    blocks.nightStart > blocks.eveningStart
      ? hour >= blocks.eveningStart && hour < blocks.nightStart
      : hour >= blocks.eveningStart
  ) {
    return 'evening';
  }
  return 'night';
}

function formatHour12(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  if (h === 0) return '12 AM';
  if (h < 12) return `${h} AM`;
  if (h === 12) return '12 PM';
  return `${h - 12} PM`;
}

function formatDateShort(ts: number): string {
  return new Date(ts).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatTimeShort(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatElapsedDuration(ms: number | null): string {
  if (ms === null || ms < 0) return '—';
  const totalHours = Math.round(ms / HOUR_MS);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days === 0) {
    return hours === 1 ? '1 hr' : `${hours} hrs`;
  }
  const dayLabel = days === 1 ? '1 day' : `${days} days`;
  if (hours === 0) return dayLabel;
  return `${dayLabel} ${hours === 1 ? '1 hr' : `${hours} hrs`}`;
}

function formatBasalDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '—';
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hrs === 0) return `${mins} min`;
  if (mins === 0) return hrs === 1 ? '1 hr' : `${hrs} hrs`;
  return `${hrs === 1 ? '1 hr' : `${hrs} hrs`} ${mins} min`;
}

function getBucketIndex(elapsedMs: number | null): number | null {
  if (elapsedMs === null || elapsedMs < 0) return null;
  const days = elapsedMs / DAY_MS;
  if (days < 1.5) return 0; // <= 1 Day
  if (days < 2.5) return 1; // 2 Days
  if (days < 3.5) return 2; // 3 Days
  if (days < 4.5) return 3; // 4 Days
  return 4; // >= 5 Days
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const w = idx - lo;
  return sorted[lo] * (1 - w) + sorted[hi] * w;
}

function avgOrNull(points: GlucosePoint[]): number | null {
  if (points.length === 0) return null;
  return points.reduce((acc, p) => acc + p.sgv, 0) / points.length;
}

function pointColor(sgv: number, targets: TargetRangeConfig): string {
  if (sgv < targets.veryLow) return '#B8293D';
  if (sgv < targets.low) return '#F0716F';
  if (sgv <= targets.high) return '#005FAD';
  if (sgv <= targets.veryHigh) return '#E8A317';
  return '#E87A24';
}

interface SparklineProps {
  points: GlucosePoint[];
  startTs: number;
  endTs: number;
  eventTs: number;
  highlightEndTs?: number;
  highlightFill?: string;
  targets: TargetRangeConfig;
}

const GlucoseSparkline: React.FC<SparklineProps> = ({
  points,
  startTs,
  endTs,
  eventTs,
  highlightEndTs,
  highlightFill = 'rgba(60, 144, 241, 0.12)',
  targets,
}) => {
  const width = 260;
  const height = 46;
  const padY = 5;
  const minVal = 40;
  const maxVal = 300;
  const span = Math.max(1, endTs - startTs);

  const toX = (ts: number) => Math.max(0, Math.min(width, ((ts - startTs) / span) * width));
  const toY = (sgv: number) => {
    const clamped = Math.max(minVal, Math.min(maxVal, sgv));
    const ratio = (clamped - minVal) / (maxVal - minVal);
    return height - padY - ratio * (height - padY * 2);
  };

  const targetTopY = toY(targets.high);
  const targetBottomY = toY(targets.low);
  const eventX = toX(eventTs);
  const sorted = [...points].sort((a, b) => a.ts - b.ts);

  const polylinePoints = sorted.map((p) => `${toX(p.ts).toFixed(1)},${toY(p.sgv).toFixed(1)}`).join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="block mx-auto overflow-visible"
      aria-hidden="true"
    >
      {/* Target range band */}
      <rect
        x={0}
        y={targetTopY}
        width={width}
        height={Math.max(1, targetBottomY - targetTopY)}
        fill="rgba(144, 244, 173, 0.28)"
      />
      {/* Optional temp basal duration highlight */}
      {typeof highlightEndTs === 'number' && highlightEndTs > eventTs && (
        <rect
          x={eventX}
          y={0}
          width={Math.max(2, toX(highlightEndTs) - eventX)}
          height={height}
          fill={highlightFill}
        />
      )}
      {/* Event vertical marker */}
      <line
        x1={eventX}
        x2={eventX}
        y1={0}
        y2={height}
        stroke="#3C90F1"
        strokeWidth={1.25}
        strokeDasharray="3 2"
      />
      {/* Glucose curve */}
      {sorted.length > 1 && (
        <polyline
          fill="none"
          stroke="#005FAD"
          strokeWidth={1.5}
          points={polylinePoints}
        />
      )}
      {sorted.map((p, idx) => (
        <circle
          key={`${p.ts}-${idx}`}
          cx={toX(p.ts)}
          cy={toY(p.sgv)}
          r={sorted.length <= 16 ? 2.4 : 1.6}
          fill={pointColor(p.sgv, targets)}
        />
      ))}
    </svg>
  );
};

interface TimeOfDayLegendBarProps {
  visible: boolean;
  onClose: () => void;
  timeBlocks: DailyTimeBlocks;
}

const TimeOfDayLegendBar: React.FC<TimeOfDayLegendBarProps> = ({
  visible,
  onClose,
  timeBlocks,
}) => {
  return (
    <div className="bg-[#F5F6FA] border-y border-[#E2E6EC] px-4 py-2 min-h-[36px] flex items-center">
      {visible ? (
        <div
          role="note"
          className="relative bg-[#F7FCFF] border-2 border-[#D2EBFE] rounded px-4 py-2 text-xs text-[#454545] flex flex-wrap items-center gap-x-6 gap-y-1.5 w-full"
        >
          <div className="flex items-center gap-2">
            <span className="inline-block w-3.5 h-3.5 rounded-[2px]" style={{ backgroundColor: TOD_COLORS.morning }} />
            <span>
              <strong>Morning:</strong> {formatHour12(timeBlocks.morningStart)} -{' '}
              {formatHour12(timeBlocks.afternoonStart)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block w-3.5 h-3.5 rounded-[2px]" style={{ backgroundColor: TOD_COLORS.afternoon }} />
            <span>
              <strong>Afternoon:</strong> {formatHour12(timeBlocks.afternoonStart)} -{' '}
              {formatHour12(timeBlocks.eveningStart)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block w-3.5 h-3.5 rounded-[2px]" style={{ backgroundColor: TOD_COLORS.evening }} />
            <span>
              <strong>Evening:</strong> {formatHour12(timeBlocks.eveningStart)} -{' '}
              {formatHour12(timeBlocks.nightStart)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block w-3.5 h-3.5 rounded-[2px]" style={{ backgroundColor: TOD_COLORS.night }} />
            <span>
              <strong>Night:</strong> {formatHour12(timeBlocks.nightStart)} -{' '}
              {formatHour12(timeBlocks.morningStart)}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close time of day legend"
            className="ml-auto text-[#3C90F1] hover:bg-[#D2EBFE] rounded p-0.5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="text-[11px] text-[#64707D]">
          Click the <span className="font-bold text-[#3C90F1]">?</span> icon next to TIME for color-coded time-of-day blocks.
        </div>
      )}
    </div>
  );
};

export const InsightsView: React.FC<InsightsViewProps> = ({
  entries,
  treatments,
  units,
  targets = DEFAULT_TARGET_RANGE,
  timeBlocks = DEFAULT_TIME_BLOCKS,
  activeProfile = null,
  siteUnits,
}) => {
  const [activeTab, setActiveTab] = useState<InsightsTabId>('site_change');
  const [readingsSource, setReadingsSource] = useState<ReadingsSource>('cgm');
  const [showPatternInfo, setShowPatternInfo] = useState(false);
  const [showTimeLegend, setShowTimeLegend] = useState(false);

  // Sorting state for Set/Site Change table
  const [siteSortField, setSiteSortField] = useState<SiteSortField>('date');
  const [siteSortDir, setSiteSortDir] = useState<SortDir>('desc');

  // Sorting state for Temp Basal tables
  const [basalSortField, setBasalSortField] = useState<BasalSortField>('date');
  const [basalSortDir, setBasalSortDir] = useState<SortDir>('desc');

  // Normalize CGM and BG glucose points (sorted ascending by timestamp)
  const glucoseSeries = useMemo(() => {
    const cgmPoints: GlucosePoint[] = entries
      .filter((e) => typeof e.sgv === 'number' && Number.isFinite(e.sgv) && e.sgv > 0)
      .map((e) => ({ ts: e.date, sgv: e.sgv }))
      .sort((a, b) => a.ts - b.ts);

    const bgPoints: GlucosePoint[] = treatments
      .filter((t) => typeof t.glucose === 'number' && Number.isFinite(t.glucose) && t.glucose > 0)
      .map((t) => ({
        ts: getTreatmentTimestamp(t),
        sgv: normalizeTreatmentGlucoseMgdl(t.glucose as number, t.units, siteUnits),
      }))
      .filter((p) => Number.isFinite(p.ts))
      .sort((a, b) => a.ts - b.ts);

    return { cgmPoints, bgPoints };
  }, [entries, treatments, siteUnits]);

  const activeGlucosePoints =
    readingsSource === 'bg' ? glucoseSeries.bgPoints : glucoseSeries.cgmPoints;

  // Build Set / Site Change rows
  const siteChangeRows = useMemo<SiteChangeRow[]>(() => {
    const siteEvents = treatments
      .filter((t) => {
        const et = (t.eventType || '').toLowerCase();
        return (
          et.includes('site') ||
          et.includes('cannula') ||
          et.includes('pod') ||
          et.includes('infusion')
        );
      })
      .map((t) => ({ id: t._id || t.created_at, ts: getTreatmentTimestamp(t) }))
      .filter((e) => Number.isFinite(e.ts))
      .sort((a, b) => a.ts - b.ts);

    return siteEvents.map((ev, idx) => {
      const prevTs = idx > 0 ? siteEvents[idx - 1].ts : null;
      const elapsedMs = prevTs !== null ? ev.ts - prevTs : null;
      const preStart = ev.ts - 12 * HOUR_MS;
      const postEnd = ev.ts + 6 * HOUR_MS;

      const prePoints = activeGlucosePoints.filter((p) => p.ts >= preStart && p.ts <= ev.ts);
      const postPoints = activeGlucosePoints.filter((p) => p.ts > ev.ts && p.ts <= postEnd);

      return {
        id: ev.id,
        ts: ev.ts,
        elapsedMs,
        bucketIndex: getBucketIndex(elapsedMs),
        prePoints,
        postPoints,
        preAvgMgdl: avgOrNull(prePoints),
        postAvgMgdl: avgOrNull(postPoints),
      };
    });
  }, [treatments, activeGlucosePoints]);

  // Bucket stats for Set/Site Change Pattern chart (5 buckets: <=1d, 2d, 3d, 4d, >=5d)
  const siteBuckets = useMemo(() => {
    return BUCKET_LABELS.map((label, idx) => {
      const matchingRows = siteChangeRows.filter((r) => r.bucketIndex === idx);
      const sgvs = matchingRows
        .flatMap((r) => r.prePoints.map((p) => p.sgv))
        .sort((a, b) => a - b);

      if (sgvs.length === 0) {
        return {
          label,
          eventCount: matchingRows.length,
          p10: null as number | null,
          p25: null as number | null,
          p50: null as number | null,
          p75: null as number | null,
          p90: null as number | null,
        };
      }

      return {
        label,
        eventCount: matchingRows.length,
        p10: formatGlucose(percentile(sgvs, 0.1), units),
        p25: formatGlucose(percentile(sgvs, 0.25), units),
        p50: formatGlucose(percentile(sgvs, 0.5), units),
        p75: formatGlucose(percentile(sgvs, 0.75), units),
        p90: formatGlucose(percentile(sgvs, 0.9), units),
      };
    });
  }, [siteChangeRows, units]);

  // ECharts option for Set/Site Change bucket percentile chart
  const bucketChartOption = useMemo(() => {
    const lowTarget = formatGlucose(targets.low, units);
    const highTarget = formatGlucose(targets.high, units);
    const defaultMax = units === GlucoseUnit.MMOL ? 22 : 350;
    const maxP90 = siteBuckets.reduce(
      (max, b) => (b.p90 !== null && b.p90 > max ? b.p90 : max),
      0,
    );
    const yMax =
      maxP90 > defaultMax
        ? units === GlucoseUnit.MMOL
          ? Math.ceil((maxP90 + 1) / 2) * 2
          : Math.ceil((maxP90 + 20) / 50) * 50
        : defaultMax;

    return {
      animation: false,
      grid: { top: 16, right: 16, bottom: 24, left: 46 },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: Array<{ dataIndex?: number }>) => {
          const idx = params[0]?.dataIndex ?? 0;
          const b = siteBuckets[idx];
          if (!b || b.p50 === null) {
            return `<strong>${b?.label ?? ''}</strong><br/>No readings`;
          }
          return [
            `<strong>${b.label}</strong> (${b.eventCount} events)`,
            `90th: ${b.p90} ${units}`,
            `75th: ${b.p75} ${units}`,
            `Median: <strong>${b.p50} ${units}</strong>`,
            `25th: ${b.p25} ${units}`,
            `10th: ${b.p10} ${units}`,
          ].join('<br/>');
        },
      },
      xAxis: {
        type: 'category',
        data: BUCKET_LABELS,
        axisLine: { lineStyle: { color: '#EBEBEB' } },
        axisTick: { show: false },
        axisLabel: { show: false },
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: yMax,
        splitLine: { lineStyle: { color: '#F0F2F5' } },
        axisLabel: { color: '#64707D', fontSize: 11 },
      },
      series: [
        // Invisible base for 10-90 band
        {
          name: 'p10_base',
          type: 'bar',
          stack: 'outer',
          barWidth: 26,
          itemStyle: { color: 'transparent' },
          data: siteBuckets.map((b) => b.p10 ?? 0),
          silent: true,
        },
        // 10% - 90% band (#D4E3FF)
        {
          name: '10% - 90%',
          type: 'bar',
          stack: 'outer',
          barWidth: 26,
          itemStyle: { color: '#D4E3FF', borderRadius: 2 },
          data: siteBuckets.map((b) =>
            b.p10 !== null && b.p90 !== null ? Number((b.p90 - b.p10).toFixed(1)) : 0,
          ),
          markArea: {
            silent: true,
            itemStyle: { color: 'rgba(144, 244, 173, 0.22)' },
            data: [[{ yAxis: lowTarget }, { yAxis: highTarget }]],
          },
        },
        // Invisible base for 25-75 band
        {
          name: 'p25_base',
          type: 'bar',
          stack: 'inner',
          barWidth: 26,
          barGap: '-100%',
          itemStyle: { color: 'transparent' },
          data: siteBuckets.map((b) => b.p25 ?? 0),
          silent: true,
        },
        // 25% - 75% band (#A5C8FF)
        {
          name: '25% - 75%',
          type: 'bar',
          stack: 'inner',
          barWidth: 26,
          itemStyle: { color: '#A5C8FF', borderRadius: 2 },
          data: siteBuckets.map((b) =>
            b.p25 !== null && b.p75 !== null ? Number((b.p75 - b.p25).toFixed(1)) : 0,
          ),
        },
        // Median dots (#005FAD)
        {
          name: 'Medians',
          type: 'scatter',
          symbolSize: 11,
          itemStyle: { color: '#005FAD', borderColor: '#FFFFFF', borderWidth: 1.5 },
          z: 10,
          data: siteBuckets.map((b) => b.p50),
        },
      ],
    };
  }, [siteBuckets, targets, units]);

  // Build Temp Basal Decrease & Increase rows
  const { tempBasalDecreases, tempBasalIncreases } = useMemo(() => {
    const rawBasals = treatments.filter((t) => {
      const et = (t.eventType || '').toLowerCase();
      const isSuspend = et.includes('suspend');
      if (!isSuspend && typeof t.duration === 'number' && t.duration <= 0) {
        return false;
      }
      return (
        et.includes('temp basal') ||
        isSuspend ||
        (et.includes('basal') && typeof t.duration === 'number' && t.duration > 0)
      );
    });

    const positiveAbsolutes = rawBasals
      .map((t) => t.absolute)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
      .sort((a, b) => a - b);
    const medianAbsolute =
      positiveAbsolutes.length > 0 ? percentile(positiveAbsolutes, 0.5) : 0.8;

    const decreases: TempBasalRow[] = [];
    const increases: TempBasalRow[] = [];

    for (const t of rawBasals) {
      const ts = getTreatmentTimestamp(t);
      if (!Number.isFinite(ts)) continue;
      const durationMin = typeof t.duration === 'number' && t.duration > 0 ? t.duration : 30;
      const et = (t.eventType || '').toLowerCase();

      let direction: 'decrease' | 'increase' | null = null;
      let rateLabel = '—';
      let rateNumeric = 0;
      let isSuspended = false;

      if (et.includes('suspend')) {
        direction = 'decrease';
        rateLabel = '0 u/hr';
        rateNumeric = -100;
        isSuspended = true;
      } else if (typeof t.percent === 'number' && Number.isFinite(t.percent) && t.percent !== 0) {
        if (t.percent < 0) {
          direction = 'decrease';
          rateLabel = `${t.percent}%`;
          rateNumeric = t.percent;
          isSuspended = t.percent <= -100;
        } else if (t.percent > 0) {
          direction = 'increase';
          rateLabel = `+${t.percent}%`;
          rateNumeric = t.percent;
        }
      } else if (typeof t.absolute === 'number' && Number.isFinite(t.absolute)) {
        const scheduled = getScheduledBasalAtTime(activeProfile ?? null, new Date(ts));
        if (t.absolute === 0) {
          direction = 'decrease';
          rateLabel = '0 u/hr';
          rateNumeric = 0;
          isSuspended = true;
        } else if (scheduled !== null) {
          if (t.absolute < scheduled) {
            direction = 'decrease';
            rateLabel = `${t.absolute.toFixed(2)} u/hr`;
            rateNumeric = t.absolute;
          } else if (t.absolute > scheduled) {
            direction = 'increase';
            rateLabel = `${t.absolute.toFixed(2)} u/hr`;
            rateNumeric = t.absolute;
          }
        } else if (t.absolute < medianAbsolute) {
          direction = 'decrease';
          rateLabel = `${t.absolute.toFixed(2)} u/hr`;
          rateNumeric = t.absolute;
        } else {
          direction = 'increase';
          rateLabel = `${t.absolute.toFixed(2)} u/hr`;
          rateNumeric = t.absolute;
        }
      }

      if (!direction) continue;

      const preStart = ts - HOUR_MS;
      const duringEnd = ts + durationMin * 60 * 1000;
      const postEnd = duringEnd + 4 * HOUR_MS;

      const prePoints = glucoseSeries.cgmPoints.filter((p) => p.ts >= preStart && p.ts < ts);
      const duringPoints = glucoseSeries.cgmPoints.filter((p) => p.ts >= ts && p.ts <= duringEnd);
      const postPoints = glucoseSeries.cgmPoints.filter((p) => p.ts > duringEnd && p.ts <= postEnd);

      const row: TempBasalRow = {
        id: t._id || `${ts}-${rateLabel}`,
        ts,
        durationMin,
        rateLabel,
        rateNumeric,
        isSuspended,
        direction,
        prePoints,
        duringPoints,
        postPoints,
        preAvgMgdl: avgOrNull(prePoints),
        duringAvgMgdl: avgOrNull(duringPoints),
        postAvgMgdl: avgOrNull(postPoints),
      };

      if (direction === 'decrease') decreases.push(row);
      else increases.push(row);
    }

    return { tempBasalDecreases: decreases, tempBasalIncreases: increases };
  }, [treatments, glucoseSeries.cgmPoints, activeProfile]);

  // Sorted Site Change rows
  const sortedSiteRows = useMemo(() => {
    const dir = siteSortDir === 'asc' ? 1 : -1;
    return [...siteChangeRows].sort((a, b) => {
      if (siteSortField === 'date') return (a.ts - b.ts) * dir;
      if (siteSortField === 'time') {
        const da = new Date(a.ts);
        const db = new Date(b.ts);
        const minsA = da.getHours() * 60 + da.getMinutes();
        const minsB = db.getHours() * 60 + db.getMinutes();
        return (minsA - minsB) * dir;
      }
      return ((a.elapsedMs ?? -1) - (b.elapsedMs ?? -1)) * dir;
    });
  }, [siteChangeRows, siteSortField, siteSortDir]);

  const sortBasalRows = (rows: TempBasalRow[]) => {
    const dir = basalSortDir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      if (basalSortField === 'date') return (a.ts - b.ts) * dir;
      if (basalSortField === 'time') {
        const da = new Date(a.ts);
        const db = new Date(b.ts);
        return (da.getHours() * 60 + da.getMinutes() - (db.getHours() * 60 + db.getMinutes())) * dir;
      }
      if (basalSortField === 'rate') return (a.rateNumeric - b.rateNumeric) * dir;
      return (a.durationMin - b.durationMin) * dir;
    });
  };

  const toggleSiteSort = (field: SiteSortField) => {
    if (siteSortField === field) {
      setSiteSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSiteSortField(field);
      setSiteSortDir('desc');
    }
  };

  const toggleBasalSort = (field: BasalSortField) => {
    if (basalSortField === field) {
      setBasalSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setBasalSortField(field);
      setBasalSortDir('desc');
    }
  };

  // Time-of-day block insights (Glucose Patterns tab)
  const blockInsights = useMemo(() => {
    const blocks: {
      key: 'night' | 'morning' | 'afternoon' | 'evening';
      label: string;
      color: string;
      filter: (h: number) => boolean;
    }[] = [
      {
        key: 'night',
        label: 'Overnight / Night',
        color: TOD_COLORS.night,
        filter: (h) =>
          timeBlocks.nightStart < timeBlocks.morningStart
            ? h >= timeBlocks.nightStart && h < timeBlocks.morningStart
            : h >= timeBlocks.nightStart || h < timeBlocks.morningStart,
      },
      {
        key: 'morning',
        label: 'Morning',
        color: TOD_COLORS.morning,
        filter: (h) => h >= timeBlocks.morningStart && h < timeBlocks.afternoonStart,
      },
      {
        key: 'afternoon',
        label: 'Afternoon',
        color: TOD_COLORS.afternoon,
        filter: (h) => h >= timeBlocks.afternoonStart && h < timeBlocks.eveningStart,
      },
      {
        key: 'evening',
        label: 'Evening',
        color: TOD_COLORS.evening,
        filter: (h) =>
          timeBlocks.nightStart > timeBlocks.eveningStart
            ? h >= timeBlocks.eveningStart && h < timeBlocks.nightStart
            : h >= timeBlocks.eveningStart,
      },
    ];

    return blocks.map((b) => {
      const subset = entries.filter((e) => b.filter(new Date(e.date).getHours()));
      const m = calculateGlucoseMetrics(subset, units, targets, 1);
      const lowTotal = m.timeInLow + m.timeInVeryLow;
      const highTotal = m.timeInHigh + m.timeInVeryHigh;
      return { ...b, metrics: m, lowTotal, highTotal };
    });
  }, [entries, units, targets, timeBlocks]);

  // Day-of-week breakdown (Glucose Patterns tab)
  const dowStats = useMemo(() => {
    return DOW_NAMES.map((name, idx) => {
      const jsDow = JS_DOW_MAP[idx];
      const subset = entries.filter((e) => new Date(e.date).getDay() === jsDow);
      return { name, metrics: calculateGlucoseMetrics(subset, units, targets, 1) };
    });
  }, [entries, units, targets]);

  // Bolus / Override summary for Glucose Patterns tab
  const therapySummary = useMemo(() => {
    let bolusCount = 0;
    let overrideCount = 0;
    for (const t of treatments) {
      if (typeof t.insulin === 'number' && t.insulin > 0) bolusCount++;
      const et = (t.eventType || '').toLowerCase();
      if (et.includes('override') || et.includes('profile switch')) overrideCount++;
    }
    return { bolusCount, overrideCount };
  }, [treatments]);

  const renderSortIcon = (active: boolean, dir: SortDir) => {
    if (!active) return null;
    return dir === 'asc' ? (
      <ArrowUp className="inline h-3 w-3 ml-1" />
    ) : (
      <ArrowDown className="inline h-3 w-3 ml-1" />
    );
  };

  const renderTempBasalPanel = (
    rows: TempBasalRow[],
    tableLabel: string,
    direction: 'decrease' | 'increase',
  ) => {
    const sorted = sortBasalRows(rows);
    const highlightFill =
      direction === 'decrease' ? 'rgba(240, 113, 111, 0.16)' : 'rgba(60, 144, 241, 0.14)';

    return (
      <div>
        <TimeOfDayLegendBar
          visible={showTimeLegend}
          onClose={() => setShowTimeLegend(false)}
          timeBlocks={timeBlocks}
        />

        <div className="overflow-x-auto">
          <table
            aria-label={tableLabel}
            className="w-full text-left border-collapse text-xs text-[#454545]"
          >
            <thead>
              <tr className="border-b border-[#E1E1E1] bg-white text-[11px] font-bold uppercase tracking-wide text-[#454545]">
                <th
                  onClick={() => toggleBasalSort('date')}
                  className={`py-3.5 px-4 cursor-pointer select-none border-r border-[#F0F2F5] ${
                    basalSortField === 'date'
                      ? 'bg-[#EBF1FF] text-[#1478D5]'
                      : 'hover:bg-[#F3F3F3]'
                  }`}
                >
                  DATE
                  {renderSortIcon(basalSortField === 'date', basalSortDir)}
                </th>
                <th
                  onClick={() => toggleBasalSort('time')}
                  className={`py-3.5 px-4 text-center cursor-pointer select-none border-r border-[#F0F2F5] ${
                    basalSortField === 'time'
                      ? 'bg-[#EBF1FF] text-[#1478D5]'
                      : 'hover:bg-[#F3F3F3]'
                  }`}
                >
                  <button
                    type="button"
                    aria-label="Time of day legend"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowTimeLegend((v) => !v);
                    }}
                    className="inline-flex items-center justify-center w-5 h-5 mr-1.5 rounded-full border-2 border-[#3C90F1] text-[#3C90F1] bg-white text-[11px] font-bold leading-none cursor-pointer"
                  >
                    ?
                  </button>
                  TIME
                  {renderSortIcon(basalSortField === 'time', basalSortDir)}
                </th>
                <th
                  onClick={() => toggleBasalSort('rate')}
                  className={`py-3.5 px-4 text-center cursor-pointer select-none border-r border-[#F0F2F5] ${
                    basalSortField === 'rate'
                      ? 'bg-[#EBF1FF] text-[#1478D5]'
                      : 'hover:bg-[#F3F3F3]'
                  }`}
                >
                  TEMP BASAL RATE
                  {renderSortIcon(basalSortField === 'rate', basalSortDir)}
                </th>
                <th
                  onClick={() => toggleBasalSort('duration')}
                  className={`py-3.5 px-4 text-center cursor-pointer select-none border-r border-[#F0F2F5] ${
                    basalSortField === 'duration'
                      ? 'bg-[#EBF1FF] text-[#1478D5]'
                      : 'hover:bg-[#F3F3F3]'
                  }`}
                >
                  DURATION
                  {renderSortIcon(basalSortField === 'duration', basalSortDir)}
                </th>
                <th className="py-2.5 px-4 text-center min-w-[290px]">
                  <div className="font-bold">GLUCOSE</div>
                  <div className="mt-1 flex items-center justify-between text-[11px] font-normal normal-case text-[#64707D]">
                    <span>-1 hr</span>
                    <span>During</span>
                    <span>+4 hrs</span>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E1E1E1]">
              {sorted.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 px-6 text-center text-sm text-[#64707D]">
                    No temporary basal {direction === 'decrease' ? 'decreases' : 'increases'} logged in this date range.
                  </td>
                </tr>
              ) : (
                sorted.map((row) => {
                  const hour = new Date(row.ts).getHours();
                  const todKey = getTimeOfDayKey(hour, timeBlocks);
                  const preStart = row.ts - HOUR_MS;
                  const duringEnd = row.ts + row.durationMin * 60 * 1000;
                  const postEnd = duringEnd + 4 * HOUR_MS;
                  const allRowPoints = [
                    ...row.prePoints,
                    ...row.duringPoints,
                    ...row.postPoints,
                  ];

                  return (
                    <tr
                      key={row.id}
                      className="hover:bg-[#EBF1FF] transition-colors border-y border-transparent hover:border-[#1478D5]"
                    >
                      <td className="py-4 px-4 font-medium text-[#161C22] whitespace-nowrap">
                        {formatDateShort(row.ts)}
                      </td>
                      <td
                        className="py-4 px-4 text-center font-bold whitespace-nowrap"
                        style={{ color: TOD_COLORS[todKey] }}
                      >
                        {formatTimeShort(row.ts)}
                      </td>
                      <td className="py-4 px-4 text-center">
                        <div className="text-[15px] font-bold text-[#161C22] tabular-nums">
                          {row.rateLabel}
                        </div>
                        {row.isSuspended && (
                          <span className="inline-block mt-1 px-2 py-0.5 rounded bg-[#FDECEC] text-[#D44042] text-[10px] font-bold uppercase tracking-wide">
                            suspended
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-4 text-center text-[14px] text-[#161C22] tabular-nums whitespace-nowrap">
                        {formatBasalDuration(row.durationMin)}
                      </td>
                      <td className="py-2.5 px-4">
                        <GlucoseSparkline
                          points={allRowPoints}
                          startTs={preStart}
                          endTs={postEnd}
                          eventTs={row.ts}
                          highlightEndTs={duringEnd}
                          highlightFill={highlightFill}
                          targets={targets}
                        />
                        <div className="mt-1 flex items-center justify-between text-[11px] text-[#64707D] tabular-nums max-w-[260px] mx-auto">
                          <span>
                            {row.preAvgMgdl !== null
                              ? `${formatGlucose(row.preAvgMgdl, units)}`
                              : '—'}
                          </span>
                          <span className="font-semibold text-[#161C22]">
                            {row.duringAvgMgdl !== null
                              ? `${formatGlucose(row.duringAvgMgdl, units)} ${units}`
                              : '—'}
                          </span>
                          <span>
                            {row.postAvgMgdl !== null
                              ? `${formatGlucose(row.postAvgMgdl, units)}`
                              : '—'}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const tabs: { id: InsightsTabId; label: string; count?: number }[] = [
    { id: 'site_change', label: 'Set/Site Change', count: siteChangeRows.length },
    {
      id: 'temp_basal_decrease',
      label: 'Temporary Basal Decrease',
      count: tempBasalDecreases.length,
    },
    {
      id: 'temp_basal_increase',
      label: 'Temporary Basal Increase',
      count: tempBasalIncreases.length,
    },
    { id: 'patterns', label: 'Glucose Patterns' },
  ];

  return (
    <div className="space-y-0">
      {/* Glooko Folder-Style Insights Tabs */}
      <div role="tablist" aria-label="Insights Views" className="flex flex-wrap items-end gap-1">
        {tabs.map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 text-[13px] rounded-t-[5px] border border-b-0 transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-white border-[#CCCCCC] text-[#3C90F1] font-semibold relative z-10 -mb-[1px]'
                  : 'bg-[#F5F6FA] border-[#CCCCCC] text-[#454545] hover:bg-[#EDF0F5]'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span
                  className={`ml-2 px-1.5 py-0.5 rounded-full text-[11px] tabular-nums ${
                    isSelected
                      ? 'bg-[#EBF1FF] text-[#1478D5]'
                      : 'bg-[#E2E6EC] text-[#64707D]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Tab Panel */}
      <div className="bg-white border border-[#E2E6EC] rounded-b-[10px] rounded-tr-[10px] overflow-hidden">
        {/* TAB 1: Set / Site Change */}
        {activeTab === 'site_change' && (
          <div id="set_site_change_tab">
            {/* Top Pattern Graph Section */}
            <div className="px-6 py-5 sm:px-10 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#454545]">
                    Set / Site Change Pattern
                  </h2>
                  <button
                    type="button"
                    aria-label="Pattern info"
                    onClick={() => setShowPatternInfo((v) => !v)}
                    className="inline-flex items-center justify-center w-[21px] h-[21px] rounded-full border-2 border-[#3C90F1] text-[#3C90F1] bg-white text-xs font-bold leading-none cursor-pointer hover:bg-[#EBF1FF]"
                  >
                    ?
                  </button>
                </div>

                {/* BG / CGM Toggle Buttons */}
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setReadingsSource('bg')}
                    className={`px-3 py-1 text-xs rounded-[3px] border border-[#3C90F1] transition-colors cursor-pointer ${
                      readingsSource === 'bg'
                        ? 'bg-[#3C90F1] text-white font-semibold'
                        : 'bg-white text-[#3C90F1] hover:bg-[#EBF1FF]'
                    }`}
                  >
                    BG
                  </button>
                  <button
                    type="button"
                    onClick={() => setReadingsSource('cgm')}
                    className={`px-3 py-1 text-xs rounded-[3px] border border-[#3C90F1] transition-colors cursor-pointer ${
                      readingsSource === 'cgm'
                        ? 'bg-[#3C90F1] text-white font-semibold'
                        : 'bg-white text-[#3C90F1] hover:bg-[#EBF1FF]'
                    }`}
                  >
                    CGM
                  </button>
                </div>
              </div>

              {showPatternInfo && (
                <div className="mt-3 bg-[#F7FCFF] border-2 border-[#D2EBFE] rounded px-4 py-2.5 text-xs text-[#454545] flex items-start justify-between gap-4">
                  <p>
                    Displays median, 25%–75%, and 10%–90% glucose percentiles from the 12 hours
                    prior to each set or site change, grouped by the number of days since the
                    previous change.
                  </p>
                  <button
                    type="button"
                    aria-label="Close pattern info"
                    onClick={() => setShowPatternInfo(false)}
                    className="text-[#3C90F1] hover:bg-[#D2EBFE] rounded p-0.5 cursor-pointer shrink-0"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Left Legend + Right Bucket Chart */}
              <div className="mt-4 flex flex-col md:flex-row items-stretch gap-6">
                <div className="md:w-52 shrink-0 flex flex-col justify-center space-y-2.5 text-xs text-[#454545]">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-block w-3 h-3 rounded-full bg-[#005FAD]" />
                    <span>Medians</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="inline-block w-3 h-3 bg-[#A5C8FF]" />
                    <span>25% - 75%</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="inline-block w-3 h-3 bg-[#D4E3FF]" />
                    <span>10% - 90%</span>
                  </div>
                  <p className="pt-2 text-[11px] leading-relaxed text-[#64707D]">
                    Medians and percentiles are calculated from glucose readings in the 12 hours
                    prior to each set/site change.
                  </p>
                </div>

                <div className="flex-1 min-w-0 border-l border-[#EBEBEB] pl-2">
                  <ReactECharts
                    option={bucketChartOption}
                    style={{ height: 205, width: '100%' }}
                    notMerge
                  />
                </div>
              </div>

              {/* Bucket Time Between & Event Count Footer Rows */}
              <div className="mt-2 border-t border-[#EBEBEB] pt-2.5 grid grid-cols-6 items-center text-xs text-[#454545]">
                <div className="font-medium text-[#64707D]">Time Between</div>
                {siteBuckets.map((b) => (
                  <div key={b.label} className="text-center font-bold border-l border-[#E2E6EC]">
                    {b.label}
                  </div>
                ))}
              </div>
              <div className="mt-2 border-t border-dashed border-[#EBEBEB] pt-2 grid grid-cols-6 items-center text-xs text-[#454545]">
                <div className="font-medium text-[#64707D]"># of Events</div>
                {siteBuckets.map((b) => (
                  <div
                    key={`${b.label}-cnt`}
                    className="text-center text-[17px] font-normal text-[#454545] tabular-nums"
                  >
                    {b.eventCount}
                  </div>
                ))}
              </div>
            </div>

            {/* Time-of-Day Legend Strip */}
            <TimeOfDayLegendBar
              visible={showTimeLegend}
              onClose={() => setShowTimeLegend(false)}
              timeBlocks={timeBlocks}
            />

            {/* Set / Site Change Table */}
            <div className="overflow-x-auto">
              <table
                aria-label="Set/Site Change"
                className="w-full text-left border-collapse text-xs text-[#454545]"
              >
                <thead>
                  <tr className="border-b border-[#E1E1E1] bg-white text-[11px] font-bold uppercase tracking-wide text-[#454545]">
                    <th
                      onClick={() => toggleSiteSort('date')}
                      className={`py-3.5 px-4 cursor-pointer select-none border-r border-[#F0F2F5] ${
                        siteSortField === 'date'
                          ? 'bg-[#EBF1FF] text-[#1478D5]'
                          : 'hover:bg-[#F3F3F3]'
                      }`}
                    >
                      DATE
                      {renderSortIcon(siteSortField === 'date', siteSortDir)}
                    </th>
                    <th
                      onClick={() => toggleSiteSort('time')}
                      className={`py-3.5 px-4 text-center cursor-pointer select-none border-r border-[#F0F2F5] ${
                        siteSortField === 'time'
                          ? 'bg-[#EBF1FF] text-[#1478D5]'
                          : 'hover:bg-[#F3F3F3]'
                      }`}
                    >
                      <button
                        type="button"
                        aria-label="Time of day legend"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowTimeLegend((v) => !v);
                        }}
                        className="inline-flex items-center justify-center w-5 h-5 mr-1.5 rounded-full border-2 border-[#3C90F1] text-[#3C90F1] bg-white text-[11px] font-bold leading-none cursor-pointer"
                      >
                        ?
                      </button>
                      TIME
                      {renderSortIcon(siteSortField === 'time', siteSortDir)}
                    </th>
                    <th
                      onClick={() => toggleSiteSort('elapsed')}
                      className={`py-3.5 px-4 text-center cursor-pointer select-none border-r border-[#F0F2F5] ${
                        siteSortField === 'elapsed'
                          ? 'bg-[#EBF1FF] text-[#1478D5]'
                          : 'hover:bg-[#F3F3F3]'
                      }`}
                    >
                      TIME SINCE CHANGE
                      {renderSortIcon(siteSortField === 'elapsed', siteSortDir)}
                    </th>
                    <th className="py-2.5 px-4 text-center min-w-[290px]">
                      <div className="font-bold">GLUCOSE</div>
                      <div className="mt-1 flex items-center justify-between text-[11px] font-normal normal-case text-[#64707D] max-w-[260px] mx-auto">
                        <span>-12 hours</span>
                        <span>+6 hours</span>
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E1E1E1]">
                  {sortedSiteRows.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-12 px-6 text-center text-sm text-[#64707D]">
                        No set or site changes logged in this date range.
                      </td>
                    </tr>
                  ) : (
                    sortedSiteRows.map((row) => {
                      const hour = new Date(row.ts).getHours();
                      const todKey = getTimeOfDayKey(hour, timeBlocks);
                      const preStart = row.ts - 12 * HOUR_MS;
                      const postEnd = row.ts + 6 * HOUR_MS;
                      const allRowPoints = [...row.prePoints, ...row.postPoints];

                      return (
                        <tr
                          key={row.id}
                          className="hover:bg-[#EBF1FF] transition-colors border-y border-transparent hover:border-[#1478D5]"
                        >
                          <td className="py-4 px-4 font-medium text-[#161C22] whitespace-nowrap">
                            {formatDateShort(row.ts)}
                          </td>
                          <td
                            className="py-4 px-4 text-center font-bold whitespace-nowrap"
                            style={{ color: TOD_COLORS[todKey] }}
                          >
                            {formatTimeShort(row.ts)}
                          </td>
                          <td className="py-4 px-4 text-center text-[14px] text-[#161C22] tabular-nums whitespace-nowrap">
                            {formatElapsedDuration(row.elapsedMs)}
                          </td>
                          <td className="py-2.5 px-4">
                            <GlucoseSparkline
                              points={allRowPoints}
                              startTs={preStart}
                              endTs={postEnd}
                              eventTs={row.ts}
                              targets={targets}
                            />
                            <div className="mt-1 flex items-center justify-between text-[11px] text-[#64707D] tabular-nums max-w-[260px] mx-auto">
                              <span>
                                Pre:{' '}
                                <strong className="text-[#161C22]">
                                  {row.preAvgMgdl !== null
                                    ? `${formatGlucose(row.preAvgMgdl, units)} ${units}`
                                    : '—'}
                                </strong>
                              </span>
                              <span>
                                Post:{' '}
                                <strong className="text-[#161C22]">
                                  {row.postAvgMgdl !== null
                                    ? `${formatGlucose(row.postAvgMgdl, units)} ${units}`
                                    : '—'}
                                </strong>
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: Temporary Basal Decrease */}
        {activeTab === 'temp_basal_decrease' && (
          <div id="temp_basal_decrease_tab">
            {renderTempBasalPanel(
              tempBasalDecreases,
              'Temporary Basal Decrease',
              'decrease',
            )}
          </div>
        )}

        {/* TAB 3: Temporary Basal Increase */}
        {activeTab === 'temp_basal_increase' && (
          <div id="temp_basal_increase_tab">
            {renderTempBasalPanel(
              tempBasalIncreases,
              'Temporary Basal Increase',
              'increase',
            )}
          </div>
        )}

        {/* TAB 4: Glucose Patterns (Time-of-Day & Day-of-Week) */}
        {activeTab === 'patterns' && (
          <div className="p-6 space-y-6">
            <div>
              <h2 className="text-lg font-bold text-[#161C22] mb-1">
                Time-of-Day Glucose Patterns
              </h2>
              <p className="text-xs text-[#64707D] mb-4">
                Highlights periods with elevated hypoglycemia (&gt;4% below target) or
                hyperglycemia (&gt;25% above target).
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {blockInsights.map((b) => {
                  const hasHypoFlag = b.metrics.readingCount > 0 && b.lowTotal > 4;
                  const hasHyperFlag = b.metrics.readingCount > 0 && b.highTotal > 25;
                  return (
                    <div
                      key={b.key}
                      className="rounded border border-[#E2E6EC] p-4 bg-[#FAFBFD] flex flex-col justify-between"
                      style={{ borderTopWidth: 3, borderTopColor: b.color }}
                    >
                      <div>
                        <div
                          className="text-xs font-bold uppercase tracking-wider"
                          style={{ color: b.color }}
                        >
                          {b.label}
                        </div>
                        <div className="mt-2 flex items-baseline gap-2">
                          <span className="text-xl font-bold text-[#161C22] tabular-nums">
                            {b.metrics.readingCount ? `${b.metrics.mean}` : '—'}
                          </span>
                          <span className="text-xs text-[#64707D]">{units}</span>
                        </div>
                        <div className="mt-1 text-xs text-[#026E4F] font-bold">
                          {b.metrics.timeInTarget}% in target
                        </div>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-[#EDF0F5] space-y-1 text-xs">
                        {hasHypoFlag && (
                          <div className="flex items-center gap-1.5 text-[#D44042] font-bold">
                            <TrendingDown className="h-3.5 w-3.5" />
                            {b.lowTotal}% Low / Very Low
                          </div>
                        )}
                        {hasHyperFlag && (
                          <div className="flex items-center gap-1.5 text-[#A55103] font-bold">
                            <TrendingUp className="h-3.5 w-3.5" />
                            {b.highTotal}% High / Very High
                          </div>
                        )}
                        {!hasHypoFlag && !hasHyperFlag && b.metrics.readingCount > 0 && (
                          <div className="text-[#026E4F]">Within clinical targets</div>
                        )}
                        {b.metrics.readingCount === 0 && (
                          <div className="text-[#9BA5B1]">No data</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Day of Week Comparison */}
            <div className="rounded-md border border-[#E2E6EC] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#EDF0F5] bg-[#FAFBFD]">
                <h3 className="text-base font-bold text-[#161C22]">Day-of-Week Breakdown</h3>
                <p className="text-xs text-[#64707D]">
                  Compare weekday vs. weekend glucose stability and Time in Range.
                </p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F7F8FB] border-b border-[#E2E6EC] text-[#64707D]">
                      <th className="py-2.5 px-4 font-bold">Day</th>
                      <th className="py-2.5 px-4 font-bold text-right">Average</th>
                      <th className="py-2.5 px-4 font-bold text-right">SD</th>
                      <th className="py-2.5 px-4 font-bold text-right">CV</th>
                      <th className="py-2.5 px-4 font-bold w-56">Time in Range</th>
                      <th className="py-2.5 px-4 font-bold text-right">In Target</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF0F5]">
                    {dowStats.map(({ name, metrics: m }) => (
                      <tr key={name} className="hover:bg-[#FAFBFD]">
                        <td className="py-2.5 px-4 font-bold text-[#161C22]">{name}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums">
                          {m.readingCount ? `${m.mean} ${units}` : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums">
                          {m.readingCount ? `${m.stdDev} ${units}` : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums">
                          {m.readingCount ? `${m.cv}%` : '—'}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="w-full h-3 rounded-xs overflow-hidden flex bg-[#EDF0F5]">
                            {m.readingCount > 0 && (
                              <>
                                <div
                                  style={{
                                    width: `${m.timeInVeryLow}%`,
                                    backgroundColor: '#B8293D',
                                  }}
                                />
                                <div
                                  style={{
                                    width: `${m.timeInLow}%`,
                                    backgroundColor: '#F0716F',
                                  }}
                                />
                                <div
                                  style={{
                                    width: `${m.timeInTarget}%`,
                                    backgroundColor: '#58C496',
                                  }}
                                />
                                <div
                                  style={{
                                    width: `${m.timeInHigh}%`,
                                    backgroundColor: '#F6C84C',
                                  }}
                                />
                                <div
                                  style={{
                                    width: `${m.timeInVeryHigh}%`,
                                    backgroundColor: '#E87A24',
                                  }}
                                />
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-bold text-[#026E4F] tabular-nums">
                          {m.readingCount ? `${m.timeInTarget}%` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Bolus & Override Summary (only when present) */}
            {(therapySummary.bolusCount > 0 || therapySummary.overrideCount > 0) && (
              <div className="rounded-md border border-[#E2E6EC] p-5 bg-[#FAFBFD]">
                <div className="flex items-center gap-2 mb-3">
                  <AlertTriangle className="h-4 w-4 text-[#3C90F1]" />
                  <h3 className="text-sm font-bold text-[#161C22]">
                    Bolus &amp; Override Activity
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  {therapySummary.bolusCount > 0 && (
                    <div className="rounded border border-[#EDF0F5] bg-white p-3.5">
                      <div className="text-xs text-[#64707D]">Bolus Events Logged</div>
                      <div className="text-xl font-bold text-[#161C22] mt-1 tabular-nums">
                        {therapySummary.bolusCount}
                      </div>
                    </div>
                  )}
                  {therapySummary.overrideCount > 0 && (
                    <div className="rounded border border-[#EDF0F5] bg-white p-3.5">
                      <div className="text-xs text-[#64707D]">Overrides / Profile Switches</div>
                      <div className="text-xl font-bold text-[#161C22] mt-1 tabular-nums">
                        {therapySummary.overrideCount}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
