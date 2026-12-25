import React, { useMemo, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { format, startOfWeek, addDays } from 'date-fns';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { GlucoseUnit } from '../utils/nightscout';
import type { NightscoutEntry, NightscoutTreatment } from '../utils/nightscout';
import {
  calculateAGPPercentiles,
  calculateGlucoseMetrics,
  DEFAULT_TARGET_RANGE,
  deduplicateTreatments,
  formatGlucose,
  isValidGlucoseEntry,
  largestRemainder,
  roundTo,
} from '../utils/metrics';
import type { TargetRangeConfig } from '../utils/metrics';

export interface GraphsViewProps {
  entries: NightscoutEntry[];
  treatments: NightscoutTreatment[];
  units: GlucoseUnit;
  targets?: TargetRangeConfig;
}

type GraphSubTab = 'overview' | 'overlay' | 'weekView' | 'calendar';
type OverlayGraphType = 'overlay' | 'scatter' | 'agp';

// Glooko weekday order: Monday (1) -> Sunday (0)
const GLOOKO_WEEKDAYS = [
  { dow: 1, short: 'Mon', full: 'Monday' },
  { dow: 2, short: 'Tue', full: 'Tuesday' },
  { dow: 3, short: 'Wed', full: 'Wednesday' },
  { dow: 4, short: 'Thu', full: 'Thursday' },
  { dow: 5, short: 'Fri', full: 'Friday' },
  { dow: 6, short: 'Sat', full: 'Saturday' },
  { dow: 0, short: 'Sun', full: 'Sunday' },
] as const;

const ALL_DOW_SET = new Set<number>([0, 1, 2, 3, 4, 5, 6]);
const WEEKDAYS_SET = new Set<number>([1, 2, 3, 4, 5]);
const WEEKENDS_SET = new Set<number>([0, 6]);

const WEEK_VIEW_PAGE_SIZE = 7;
const MAX_OVERLAY_DAY_LINES = 14;

const DAY_COLORS = [
  '#3C90F1',
  '#07B081',
  '#F4812A',
  '#8C65B9',
  '#D44042',
  '#01ACB7',
  '#DEA702',
];

function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

function getRangeColor(mgdl: number, targets: TargetRangeConfig): string {
  if (mgdl < targets.veryLow) return '#B8293D';
  if (mgdl < targets.low) return '#F0716F';
  if (mgdl <= targets.high) return '#58C496';
  if (mgdl <= targets.veryHigh) return '#F6C84C';
  return '#E87A24';
}

function getRangeTextColor(mgdl: number, targets: TargetRangeConfig): string {
  if (mgdl < targets.veryLow) return '#8F0F1C';
  if (mgdl < targets.low) return '#D44042';
  if (mgdl <= targets.high) return '#026E4F';
  if (mgdl <= targets.veryHigh) return '#997100';
  return '#A55103';
}

function formatTimeAxis(mins: number): string {
  if (mins === 0 || mins === 1440) return '12 AM';
  if (mins === 360) return '6 AM';
  if (mins === 720) return '12 PM';
  if (mins === 1080) return '6 PM';
  return '';
}

interface DayGroup {
  key: string;
  dateObj: Date;
  entries: NightscoutEntry[];
  treatments: NightscoutTreatment[];
  avgMgdl: number;
  tirPct: number;
  totalCarbs: number;
  totalBolus: number;
}

/** Compact inline SVG sparkline for Calendar day cells and Overlay weekday selector tiles */
const MiniGlucoseSparkline: React.FC<{
  entries: NightscoutEntry[];
  targets: TargetRangeConfig;
  width?: number;
  height?: number;
}> = ({ entries, targets, width = 104, height = 42 }) => {
  const maxVal = 350;
  const toX = (dateMs: number) => {
    const d = new Date(dateMs);
    const mins = d.getHours() * 60 + d.getMinutes();
    return (mins / 1440) * width;
  };
  const toY = (mgdl: number) => {
    const clamped = Math.max(20, Math.min(maxVal, mgdl));
    return height - (clamped / maxVal) * height;
  };

  const yHigh = toY(targets.high);
  const yLow = toY(targets.low);

  const points = entries
    .filter(isValidGlucoseEntry)
    .map((e) => `${toX(e.date).toFixed(1)},${toY(e.sgv).toFixed(1)}`)
    .join(' ');

  return (
    <svg
      width="100%"
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      className="block"
    >
      {/* Green Target Range Band */}
      <rect
        x={0}
        y={yHigh}
        width={width}
        height={Math.max(1, yLow - yHigh)}
        fill="rgba(88, 196, 150, 0.14)"
      />
      <line x1={0} y1={yHigh} x2={width} y2={yHigh} stroke="#58C496" strokeWidth={0.8} />
      <line x1={0} y1={yLow} x2={width} y2={yLow} stroke="#58C496" strokeWidth={0.8} />
      {points && (
        <polyline
          fill="none"
          stroke="#1E5AA8"
          strokeWidth={1.4}
          strokeLinejoin="round"
          strokeLinecap="round"
          points={points}
        />
      )}
    </svg>
  );
};

/** Glooko-style collapsible Graphs Legend */
const GraphsLegend: React.FC<{
  units: GlucoseUnit;
  targets: TargetRangeConfig;
  showAgpItems?: boolean;
}> = ({ units, targets, showAgpItems = false }) => {
  const [expanded, setExpanded] = useState(true);
  const lowVal = formatGlucose(targets.low, units);
  const highVal = formatGlucose(targets.high, units);
  const veryLowVal = formatGlucose(targets.veryLow, units);
  const veryHighVal = formatGlucose(targets.veryHigh, units);

  return (
    <div className="bg-white rounded-md border border-[#E2E6EC] px-5 py-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-bold uppercase tracking-wider text-[#555F6A]">Legend</span>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#3C90F1] hover:underline cursor-pointer"
        >
          {expanded ? (
            <>
              Show Less <ChevronUp className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              Show All <ChevronDown className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-[#2A3138]">
        {/* Glucose column */}
        <div>
          {expanded && (
            <div className="font-bold text-[#161C22] mb-2">Glucose</div>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex flex-col gap-[3px] w-3.5">
                <span className="h-[1.5px] w-full bg-[#58C496]" />
                <span className="h-[1.5px] w-full bg-[#58C496]" />
              </span>
              <span>
                Target Range ({lowVal} - {highVal} {units})
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#58C496]" />
              <span>In Target Range</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#F6C84C]" />
              <span>High ({highVal}–{veryHighVal})</span>
            </div>
            {expanded && (
              <>
                <div className="flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#E87A24]" />
                  <span>Very High (&gt;{veryHighVal})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#F0716F]" />
                  <span>Low ({veryLowVal}–{lowVal})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#B8293D]" />
                  <span>Very Low (&lt;{veryLowVal})</span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Curves & Percentiles column */}
        {expanded && (
          <div>
            <div className="font-bold text-[#161C22] mb-2">Types of Readings</div>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              <div className="flex items-center gap-1.5">
                <span className="inline-block w-4 h-[2px] bg-[#1E5AA8]" />
                <span>{showAgpItems ? 'Median / Average' : 'CGM Readings'}</span>
              </div>
              {showAgpItems && (
                <>
                  <div className="flex items-center gap-1.5">
                    <span className="inline-block w-3 h-3 rounded-[2px] bg-[#7CAEF0]/70" />
                    <span>25 - 75%</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="inline-block w-3 h-3 rounded-[2px] bg-[#C5DDF9]/80" />
                    <span>10 - 90%</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="inline-block w-4 border-t border-dashed border-[#4E8CD4]" />
                    <span>Lowest - Highest</span>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Insulin & Carbs column */}
        {expanded && (
          <div>
            <div className="font-bold text-[#161C22] mb-2">Insulin &amp; Carbs</div>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              <div className="flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2.5 rotate-45 bg-[#F4812A]" />
                <span>Carbs (g)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-3 rounded-[1px] bg-[#3C90F1]" />
                <span>Bolus Insulin (U)</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const GraphsView: React.FC<GraphsViewProps> = ({
  entries,
  treatments,
  units,
  targets = DEFAULT_TARGET_RANGE,
}) => {
  const [subTab, setSubTab] = useState<GraphSubTab>('overview');

  // Overview options (matching Glooko OverviewGraphOptionsSelector)
  const [overviewShowPercentiles, setOverviewShowPercentiles] = useState(true);
  const [overviewShowAverage, setOverviewShowAverage] = useState(true);

  // Overlay options (matching Glooko OverlayTabContainer)
  const [overlayGraphType, setOverlayGraphType] = useState<OverlayGraphType>('overlay');
  const [overlayConnectDays, setOverlayConnectDays] = useState(true);
  const [overlayShowAverage, setOverlayShowAverage] = useState(true);
  const [selectedDows, setSelectedDows] = useState<Set<number>>(() => new Set(ALL_DOW_SET));

  // Optional focused day when jumping from Calendar -> Week View
  const [focusedDayKey, setFocusedDayKey] = useState<string | null>(null);
  const [weekViewPage, setWeekViewPage] = useState(0);

  const yMax = units === GlucoseUnit.MMOL ? 24 : 400;
  const yInterval = units === GlucoseUnit.MMOL ? 6 : 100;
  const targetLow = formatGlucose(targets.low, units);
  const targetHigh = formatGlucose(targets.high, units);

  const validEntries = useMemo(() => entries.filter(isValidGlucoseEntry), [entries]);

  // Overall glucose metrics for Overview summary bar
  const overallMetrics = useMemo(
    () => calculateGlucoseMetrics(validEntries, units, targets),
    [validEntries, units, targets],
  );

  // Group entries & treatments by local calendar day
  const dayGroups = useMemo<DayGroup[]>(() => {
    const map = new Map<
      string,
      { dateObj: Date; entries: NightscoutEntry[]; treatments: NightscoutTreatment[] }
    >();
    const deduped = deduplicateTreatments(treatments);

    for (const e of validEntries) {
      const d = new Date(e.date);
      const key = localDateKey(d);
      if (!map.has(key)) {
        map.set(key, {
          dateObj: new Date(d.getFullYear(), d.getMonth(), d.getDate()),
          entries: [],
          treatments: [],
        });
      }
      map.get(key)!.entries.push(e);
    }

    for (const t of deduped) {
      const ts = t.date || new Date(t.created_at).getTime();
      if (!Number.isFinite(ts)) continue;
      const d = new Date(ts);
      const key = localDateKey(d);
      if (map.has(key)) {
        map.get(key)!.treatments.push(t);
      }
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([key, group]) => {
        const sortedEntries = group.entries.sort((a, b) => a.date - b.date);
        const avgMgdl =
          sortedEntries.reduce((a, e) => a + e.sgv, 0) / Math.max(1, sortedEntries.length);
        const inRange = sortedEntries.filter(
          (e) => e.sgv >= targets.low && e.sgv <= targets.high,
        ).length;
        const tirPct = Math.round((inRange / Math.max(1, sortedEntries.length)) * 100);
        const totalCarbs = roundTo(
          group.treatments.reduce((a, t) => a + (t.carbs || 0), 0),
          0,
        );
        const totalBolus = roundTo(
          group.treatments.reduce((a, t) => a + (t.insulin || 0), 0),
          1,
        );
        return {
          key,
          dateObj: group.dateObj,
          entries: sortedEntries,
          treatments: group.treatments,
          avgMgdl,
          tirPct,
          totalCarbs,
          totalBolus,
        };
      });
  }, [validEntries, treatments, targets]);

  const overviewAgpBins = useMemo(
    () => calculateAGPPercentiles(validEntries, units),
    [validEntries, units],
  );

  // Overview 24h AGP chart option (respecting Percentiles & Average checkboxes)
  const overviewAgpOption = useMemo(() => {
    const bins = overviewAgpBins;
    const wrapLabels = bins.length > 0 ? [...bins.map((b) => b.timeLabel), '24:00'] : [];
    const wrap = (fn: (b: (typeof bins)[number]) => number) =>
      bins.length > 0 ? [...bins.map(fn), fn(bins[0])] : [];

    const p10 = wrap((b) => b.p10);
    const p25 = wrap((b) => b.p25);
    const p50 = wrap((b) => b.p50);
    const p75 = wrap((b) => b.p75);
    const p90 = wrap((b) => b.p90);
    const min = wrap((b) => b.min);
    const max = wrap((b) => b.max);

    const band1090Diff = p90.map((v, i) => Math.max(0, Number((v - p10[i]).toFixed(2))));
    const band2575Diff = p75.map((v, i) => Math.max(0, Number((v - p25[i]).toFixed(2))));

    const series: Array<Record<string, unknown>> = [];

    if (overviewShowPercentiles) {
      series.push(
        {
          name: 'p10-base',
          type: 'line',
          stack: 'band1090',
          data: p10,
          lineStyle: { opacity: 0 },
          symbol: 'none',
          smooth: 0.25,
          silent: true,
        },
        {
          name: '10 - 90%',
          type: 'line',
          stack: 'band1090',
          data: band1090Diff,
          lineStyle: { opacity: 0 },
          areaStyle: { color: 'rgba(197, 221, 249, 0.55)' },
          symbol: 'none',
          smooth: 0.25,
        },
        {
          name: 'p25-base',
          type: 'line',
          stack: 'band2575',
          data: p25,
          lineStyle: { opacity: 0 },
          symbol: 'none',
          smooth: 0.25,
          silent: true,
        },
        {
          name: '25 - 75%',
          type: 'line',
          stack: 'band2575',
          data: band2575Diff,
          lineStyle: { opacity: 0 },
          areaStyle: { color: 'rgba(124, 174, 240, 0.55)' },
          symbol: 'none',
          smooth: 0.25,
        },
        {
          name: 'Highest',
          type: 'line',
          data: max,
          lineStyle: { color: '#4E8CD4', width: 1, type: 'dashed' },
          symbol: 'none',
          smooth: 0.25,
        },
        {
          name: 'Lowest',
          type: 'line',
          data: min,
          lineStyle: { color: '#4E8CD4', width: 1, type: 'dashed' },
          symbol: 'none',
          smooth: 0.25,
        },
      );
    }

    // Always attach target range markLine/markArea to the primary line (Median or invisible anchor)
    series.push({
      name: 'Median',
      type: 'line',
      data: p50,
      lineStyle: {
        color: '#1E5AA8',
        width: overviewShowAverage ? 2.4 : 0,
        opacity: overviewShowAverage ? 1 : 0,
      },
      symbol: 'none',
      smooth: 0.25,
      markLine: {
        silent: true,
        symbol: 'none',
        label: { show: false },
        lineStyle: { color: '#58C496', width: 1.4, type: 'solid' },
        data: [{ yAxis: targetLow }, { yAxis: targetHigh }],
      },
      markArea: {
        silent: true,
        itemStyle: { color: 'rgba(88, 196, 150, 0.07)' },
        data: [[{ yAxis: targetLow }, { yAxis: targetHigh }]],
      },
    });

    return {
      animation: false,
      grid: { top: 18, right: 20, bottom: 28, left: 42 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#FFFFFF',
        borderColor: '#E2E6EC',
        borderWidth: 1,
        textStyle: { color: '#161C22', fontSize: 12, fontFamily: 'Lato, sans-serif' },
        formatter: (params: Array<{ dataIndex: number }>) => {
          if (!params || !params.length || bins.length === 0) return '';
          const idx = params[0].dataIndex % bins.length;
          const b = bins[idx];
          if (!b) return '';
          const label = params[0].dataIndex === bins.length ? '24:00' : b.timeLabel;
          return `
            <div style="font-weight:700;margin-bottom:4px">${label}</div>
            <div>Highest: <b>${b.max}</b> ${units}</div>
            <div>90th: <b>${b.p90}</b> ${units}</div>
            <div>75th: <b>${b.p75}</b> ${units}</div>
            <div style="color:#1E5AA8">Median: <b>${b.p50}</b> ${units}</div>
            <div>25th: <b>${b.p25}</b> ${units}</div>
            <div>10th: <b>${b.p10}</b> ${units}</div>
            <div>Lowest: <b>${b.min}</b> ${units}</div>
          `;
        },
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: wrapLabels,
        axisLine: { lineStyle: { color: '#D0D7E2' } },
        axisTick: { show: false },
        axisLabel: {
          color: '#64707D',
          fontSize: 11,
          interval: 23,
          formatter: (val: string) => {
            if (val === '00:00' || val === '24:00') return '12 AM';
            if (val === '06:00') return '6 AM';
            if (val === '12:00') return '12 PM';
            if (val === '18:00') return '6 PM';
            return '';
          },
        },
        splitLine: {
          show: true,
          interval: 23,
          lineStyle: { color: '#EDF0F5', type: 'solid' },
        },
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: yMax,
        interval: yInterval,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#64707D', fontSize: 11 },
        splitLine: { lineStyle: { color: '#EDF0F5' } },
      },
      series,
    };
  }, [overviewAgpBins, overviewShowAverage, overviewShowPercentiles, targetHigh, targetLow, units, yInterval, yMax]);

  // Hourly TIR for Overview tab (single O(N) pass)
  const hourlyTirOption = useMemo(() => {
    const buckets = Array.from({ length: 24 }, () => ({
      vl: 0,
      l: 0,
      t: 0,
      hi: 0,
      vhi: 0,
      n: 0,
    }));

    for (const e of validEntries) {
      const h = new Date(e.date).getHours();
      const b = buckets[h];
      b.n++;
      if (e.sgv < targets.veryLow) b.vl++;
      else if (e.sgv < targets.low) b.l++;
      else if (e.sgv <= targets.high) b.t++;
      else if (e.sgv <= targets.veryHigh) b.hi++;
      else b.vhi++;
    }

    const hours = buckets.map((b, h) => {
      const label =
        h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`;
      if (b.n === 0) {
        return { label, veryLow: 0, low: 0, target: 0, high: 0, veryHigh: 0 };
      }
      const [veryLow, low, target, high, veryHigh] = largestRemainder([
        (b.vl / b.n) * 100,
        (b.l / b.n) * 100,
        (b.t / b.n) * 100,
        (b.hi / b.n) * 100,
        (b.vhi / b.n) * 100,
      ]);
      return { label, veryLow, low, target, high, veryHigh };
    });

    return {
      animation: false,
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { top: 16, right: 16, bottom: 28, left: 40 },
      xAxis: {
        type: 'category',
        data: hours.map((h) => h.label),
        axisLabel: { color: '#64707D', fontSize: 11, interval: 2 },
        axisLine: { lineStyle: { color: '#D0D7E2' } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        max: 100,
        axisLabel: { color: '#64707D', fontSize: 11, formatter: '{value}%' },
        splitLine: { lineStyle: { color: '#EDF0F5' } },
      },
      series: [
        { name: 'Very Low', type: 'bar', stack: 'tir', itemStyle: { color: '#B8293D' }, data: hours.map((h) => h.veryLow) },
        { name: 'Low', type: 'bar', stack: 'tir', itemStyle: { color: '#F0716F' }, data: hours.map((h) => h.low) },
        { name: 'Target Range', type: 'bar', stack: 'tir', itemStyle: { color: '#58C496' }, data: hours.map((h) => h.target) },
        { name: 'High', type: 'bar', stack: 'tir', itemStyle: { color: '#F6C84C' }, data: hours.map((h) => h.high) },
        { name: 'Very High', type: 'bar', stack: 'tir', itemStyle: { color: '#E87A24' }, data: hours.map((h) => h.veryHigh) },
      ],
    };
  }, [validEntries, targets]);

  // Day-of-week statistics for Overlay selector tiles
  const dowStats = useMemo(() => {
    const byDow = new Map<number, { count: number; entries: NightscoutEntry[] }>();
    for (const w of GLOOKO_WEEKDAYS) {
      byDow.set(w.dow, { count: 0, entries: [] });
    }
    for (const day of dayGroups) {
      const dow = day.dateObj.getDay();
      const rec = byDow.get(dow);
      if (rec) {
        rec.count += 1;
        // Keep the most recent day's entries for the mini preview
        if (rec.entries.length === 0) {
          rec.entries = day.entries;
        }
      }
    }
    return byDow;
  }, [dayGroups]);

  const filteredOverlayDays = useMemo(
    () => dayGroups.filter((d) => selectedDows.has(d.dateObj.getDay())),
    [dayGroups, selectedDows],
  );

  // Overlay chart option (supports Overlay, Scatter, and AGP modes)
  const overlayOption = useMemo(() => {
    const allMatchingEntries = filteredOverlayDays.flatMap((d) => d.entries);
    const visibleOverlayDays = filteredOverlayDays.slice(0, MAX_OVERLAY_DAY_LINES);

    // Compute 30-min binned average curve across ALL matching days
    const avgBins: number[][] = Array.from({ length: 48 }, () => []);
    for (const e of allMatchingEntries) {
      const dt = new Date(e.date);
      const bin = Math.min(47, Math.floor((dt.getHours() * 60 + dt.getMinutes()) / 30));
      avgBins[bin].push(e.sgv);
    }
    const avgData = avgBins
      .map((vals, i) =>
        vals.length > 0
          ? [i * 30 + 15, formatGlucose(vals.reduce((a, b) => a + b, 0) / vals.length, units)]
          : null,
      )
      .filter((pt): pt is [number, number] => pt !== null);

    const targetRangeDecorations = {
      markLine: {
        silent: true,
        symbol: 'none',
        label: { show: false },
        lineStyle: { color: '#58C496', width: 1.4 },
        data: [{ yAxis: targetLow }, { yAxis: targetHigh }],
      },
      markArea: {
        silent: true,
        itemStyle: { color: 'rgba(88, 196, 150, 0.08)' },
        data: [[{ yAxis: targetLow }, { yAxis: targetHigh }]],
      },
    };

    if (overlayGraphType === 'agp') {
      const bins = calculateAGPPercentiles(allMatchingEntries, units);
      const wrapLabels = bins.length > 0 ? [...bins.map((b) => b.timeLabel), '24:00'] : [];
      const wrap = (fn: (b: (typeof bins)[number]) => number) =>
        bins.length > 0 ? [...bins.map(fn), fn(bins[0])] : [];

      const p10 = wrap((b) => b.p10);
      const p25 = wrap((b) => b.p25);
      const p50 = wrap((b) => b.p50);
      const p75 = wrap((b) => b.p75);
      const p90 = wrap((b) => b.p90);

      const band1090Diff = p90.map((v, i) => Math.max(0, Number((v - p10[i]).toFixed(2))));
      const band2575Diff = p75.map((v, i) => Math.max(0, Number((v - p25[i]).toFixed(2))));

      return {
        animation: false,
        tooltip: {
          trigger: 'axis',
          backgroundColor: '#FFFFFF',
          borderColor: '#E2E6EC',
          borderWidth: 1,
          textStyle: { color: '#161C22', fontSize: 12, fontFamily: 'Lato, sans-serif' },
          formatter: (params: Array<{ dataIndex: number }>) => {
            if (!params || !params.length || bins.length === 0) return '';
            const idx = params[0].dataIndex % bins.length;
            const b = bins[idx];
            if (!b) return '';
            const label = params[0].dataIndex === bins.length ? '24:00' : b.timeLabel;
            return `
              <div style="font-weight:700;margin-bottom:4px">${label}</div>
              <div>90th: <b>${b.p90}</b> ${units}</div>
              <div>75th: <b>${b.p75}</b> ${units}</div>
              <div style="color:#1E5AA8">Median: <b>${b.p50}</b> ${units}</div>
              <div>25th: <b>${b.p25}</b> ${units}</div>
              <div>10th: <b>${b.p10}</b> ${units}</div>
            `;
          },
        },
        legend: {
          bottom: 0,
          data: ['10 - 90%', '25 - 75%', 'Median'],
          textStyle: { fontSize: 11, color: '#64707D' },
        },
        grid: { top: 18, right: 20, bottom: 48, left: 42 },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: wrapLabels,
          axisLine: { lineStyle: { color: '#D0D7E2' } },
          axisTick: { show: false },
          axisLabel: {
            color: '#64707D',
            fontSize: 11,
            interval: 23,
            formatter: (val: string) => {
              if (val === '00:00' || val === '24:00') return '12 AM';
              if (val === '06:00') return '6 AM';
              if (val === '12:00') return '12 PM';
              if (val === '18:00') return '6 PM';
              return '';
            },
          },
          splitLine: {
            show: true,
            interval: 23,
            lineStyle: { color: '#EDF0F5', type: 'solid' },
          },
        },
        yAxis: {
          type: 'value',
          min: 0,
          max: yMax,
          interval: yInterval,
          axisLabel: { color: '#64707D', fontSize: 11 },
          splitLine: { lineStyle: { color: '#EDF0F5' } },
        },
        series: [
          {
            name: 'p10-base',
            type: 'line',
            stack: 'band1090',
            data: p10,
            lineStyle: { opacity: 0 },
            symbol: 'none',
            smooth: 0.25,
            silent: true,
          },
          {
            name: '10 - 90%',
            type: 'line',
            stack: 'band1090',
            data: band1090Diff,
            lineStyle: { opacity: 0 },
            areaStyle: { color: 'rgba(197, 221, 249, 0.55)' },
            symbol: 'none',
            smooth: 0.25,
          },
          {
            name: 'p25-base',
            type: 'line',
            stack: 'band2575',
            data: p25,
            lineStyle: { opacity: 0 },
            symbol: 'none',
            smooth: 0.25,
            silent: true,
          },
          {
            name: '25 - 75%',
            type: 'line',
            stack: 'band2575',
            data: band2575Diff,
            lineStyle: { opacity: 0 },
            areaStyle: { color: 'rgba(124, 174, 240, 0.55)' },
            symbol: 'none',
            smooth: 0.25,
          },
          {
            name: 'Median',
            type: 'line',
            showSymbol: false,
            symbol: 'none',
            smooth: 0.25,
            lineStyle: { color: '#1E5AA8', width: 2.5 },
            data: p50,
            ...targetRangeDecorations,
          },
        ],
      };
    }

    const series: Array<Record<string, unknown>> = [];

    if (overlayGraphType === 'scatter') {
      series.push({
        name: 'Readings',
        type: 'scatter',
        symbolSize: 6,
        data: allMatchingEntries.map((e) => {
          const d = new Date(e.date);
          const mins = d.getHours() * 60 + d.getMinutes();
          return {
            value: [mins, formatGlucose(e.sgv, units)],
            itemStyle: { color: getRangeColor(e.sgv, targets) },
          };
        }),
        ...targetRangeDecorations,
      });
      if (overlayShowAverage && avgData.length > 0) {
        series.push({
          name: 'Average',
          type: 'line',
          showSymbol: false,
          smooth: 0.3,
          z: 10,
          lineStyle: { color: '#1E5AA8', width: 2.5 },
          data: avgData,
        });
      }
    } else {
      // Standard Overlay mode (cap only individual daily lines at 14)
      visibleOverlayDays.forEach((day, idx) => {
        series.push({
          name: format(day.dateObj, 'EEE MMM d'),
          type: overlayConnectDays ? 'line' : 'scatter',
          showSymbol: !overlayConnectDays,
          symbolSize: 5,
          smooth: 0.2,
          itemStyle: { color: DAY_COLORS[idx % DAY_COLORS.length] },
          lineStyle: { width: 1.6, color: DAY_COLORS[idx % DAY_COLORS.length], opacity: 0.78 },
          data: day.entries.map((e) => {
            const d = new Date(e.date);
            return [d.getHours() * 60 + d.getMinutes(), formatGlucose(e.sgv, units)];
          }),
          ...(idx === 0 ? targetRangeDecorations : {}),
        });
      });

      if (overlayShowAverage && avgData.length > 0) {
        series.push({
          name: 'Average',
          type: 'line',
          showSymbol: false,
          smooth: 0.3,
          z: 10,
          lineStyle: { color: '#161C22', width: 2.6 },
          data: avgData,
        });
      }
    }

    return {
      animation: false,
      tooltip: { trigger: 'axis' },
      legend: { bottom: 0, type: 'scroll', textStyle: { fontSize: 11, color: '#64707D' } },
      grid: { top: 18, right: 20, bottom: 48, left: 42 },
      xAxis: {
        type: 'value',
        min: 0,
        max: 1440,
        interval: 360,
        axisLabel: { color: '#64707D', fontSize: 11, formatter: formatTimeAxis },
        splitLine: { lineStyle: { color: '#EDF0F5' } },
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: yMax,
        interval: yInterval,
        axisLabel: { color: '#64707D', fontSize: 11 },
        splitLine: { lineStyle: { color: '#EDF0F5' } },
      },
      series,
    };
  }, [
    filteredOverlayDays,
    overlayConnectDays,
    overlayGraphType,
    overlayShowAverage,
    targetHigh,
    targetLow,
    targets,
    units,
    yInterval,
    yMax,
  ]);

  // Calendar weeks grouped Monday -> Sunday (most recent week first)
  const calendarWeeks = useMemo(() => {
    if (dayGroups.length === 0) return [];
    const byKey = new Map(dayGroups.map((d) => [d.key, d]));
    const weekMap = new Map<string, { weekStart: Date; days: Array<{ key: string; dateObj: Date; data: DayGroup | null }> }>();

    for (const day of dayGroups) {
      const ws = startOfWeek(day.dateObj, { weekStartsOn: 1 });
      const wsKey = localDateKey(ws);
      if (!weekMap.has(wsKey)) {
        const weekDays = Array.from({ length: 7 }, (_, i) => {
          const dt = addDays(ws, i);
          const dk = localDateKey(dt);
          return { key: dk, dateObj: dt, data: byKey.get(dk) ?? null };
        });
        weekMap.set(wsKey, { weekStart: ws, days: weekDays });
      }
    }

    return Array.from(weekMap.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([, w]) => w);
  }, [dayGroups]);

  const activeFocusedDay = useMemo(
    () => (focusedDayKey ? dayGroups.find((d) => d.key === focusedDayKey) ?? null : null),
    [dayGroups, focusedDayKey],
  );

  const weekViewDays = useMemo(() => {
    if (activeFocusedDay) return [activeFocusedDay];
    return dayGroups;
  }, [dayGroups, activeFocusedDay]);

  const totalWeekViewPages = Math.max(1, Math.ceil(weekViewDays.length / WEEK_VIEW_PAGE_SIZE));
  const safeWeekViewPage = Math.min(weekViewPage, totalWeekViewPages - 1);

  const paginatedWeekViewDays = useMemo(() => {
    if (activeFocusedDay) return weekViewDays;
    const start = safeWeekViewPage * WEEK_VIEW_PAGE_SIZE;
    return weekViewDays.slice(start, start + WEEK_VIEW_PAGE_SIZE);
  }, [activeFocusedDay, safeWeekViewPage, weekViewDays]);

  const toggleDow = (dow: number) => {
    setSelectedDows((prev) => {
      const next = new Set(prev);
      if (next.has(dow)) {
        next.delete(dow);
      } else {
        next.add(dow);
      }
      return next;
    });
  };

  const handleOpenDayInWeekView = (dayKey: string) => {
    setFocusedDayKey(dayKey);
    setSubTab('weekView');
  };

  const tabs: Array<{ id: GraphSubTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'overlay', label: 'Overlay' },
    { id: 'weekView', label: 'Week View' },
    { id: 'calendar', label: 'Calendar' },
  ];

  return (
    <div>
      {/* Glooko Folder-Style Sub-Tab Strip */}
      <div
        role="tablist"
        aria-label="Graphs views"
        className="flex items-end gap-1 border-b border-[#BFC6D1] px-1"
      >
        {tabs.map((t) => {
          const selected = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                setSubTab(t.id);
                if (t.id !== 'weekView') setFocusedDayKey(null);
              }}
              className={`px-5 py-2.5 text-sm rounded-t-[5px] border border-b-0 cursor-pointer transition-colors ${
                selected
                  ? 'bg-white border-[#BFC6D1] text-[#3C90F1] font-semibold -mb-px relative z-10'
                  : 'bg-[#F5F6FA] border-[#E2E6EC] text-[#555F6A] hover:text-[#161C22] hover:bg-white/70'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Main Content Container */}
      <div className="bg-white border border-t-0 border-[#BFC6D1] rounded-b-md p-6 space-y-5">
        {/* ================= OVERVIEW TAB ================= */}
        {subTab === 'overview' && (
          <div className="space-y-5">
            {/* Overview Control Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EDF0F5]">
              <div>
                <h3 className="text-base font-bold text-[#161C22]">
                  24-Hour Glucose Overview (AGP)
                </h3>
                <p className="text-xs text-[#64707D]">
                  Target Range: {targetLow} - {targetHigh} {units}
                </p>
              </div>
              <div className="flex items-center gap-5 text-xs font-medium text-[#2A3138]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={overviewShowPercentiles}
                    onChange={(e) => setOverviewShowPercentiles(e.target.checked)}
                    className="accent-[#3C90F1] cursor-pointer"
                  />
                  <span>Percentiles</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={overviewShowAverage}
                    onChange={(e) => setOverviewShowAverage(e.target.checked)}
                    className="accent-[#3C90F1] cursor-pointer"
                  />
                  <span>Average</span>
                </label>
              </div>
            </div>

            {overviewAgpBins.length === 0 ? (
              <div className="h-[240px] flex items-center justify-center text-sm text-[#64707D] border border-dashed border-[#E2E6EC] rounded">
                No glucose readings in this date range.
              </div>
            ) : (
              <ReactECharts option={overviewAgpOption} style={{ height: '320px', width: '100%' }} />
            )}

            {/* Glooko Statistics Overview Strip (5-Zone TIR + Average Glucose) */}
            {validEntries.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 bg-[#F5F6FA] rounded-md border border-[#E2E6EC] p-4">
                <div className="md:col-span-8">
                  <div className="text-xs font-bold text-[#161C22] mb-2">Time in Range</div>
                  <div className="flex h-6 w-full rounded overflow-hidden bg-[#E2E6EC]">
                    {overallMetrics.timeInVeryLow > 0 && (
                      <div
                        style={{ width: `${overallMetrics.timeInVeryLow}%`, backgroundColor: '#B8293D' }}
                        title={`Very Low: ${overallMetrics.timeInVeryLow}%`}
                      />
                    )}
                    {overallMetrics.timeInLow > 0 && (
                      <div
                        style={{ width: `${overallMetrics.timeInLow}%`, backgroundColor: '#F0716F' }}
                        title={`Low: ${overallMetrics.timeInLow}%`}
                      />
                    )}
                    {overallMetrics.timeInTarget > 0 && (
                      <div
                        style={{ width: `${overallMetrics.timeInTarget}%`, backgroundColor: '#58C496' }}
                        title={`In Target: ${overallMetrics.timeInTarget}%`}
                      />
                    )}
                    {overallMetrics.timeInHigh > 0 && (
                      <div
                        style={{ width: `${overallMetrics.timeInHigh}%`, backgroundColor: '#F6C84C' }}
                        title={`High: ${overallMetrics.timeInHigh}%`}
                      />
                    )}
                    {overallMetrics.timeInVeryHigh > 0 && (
                      <div
                        style={{ width: `${overallMetrics.timeInVeryHigh}%`, backgroundColor: '#E87A24' }}
                        title={`Very High: ${overallMetrics.timeInVeryHigh}%`}
                      />
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    <span className="font-bold text-[#8F0F1C]">
                      Very Low: {overallMetrics.timeInVeryLow}%
                    </span>
                    <span className="font-bold text-[#D44042]">
                      Low: {overallMetrics.timeInLow}%
                    </span>
                    <span className="font-bold text-[#026E4F]">
                      In Target: {overallMetrics.timeInTarget}%
                    </span>
                    <span className="font-bold text-[#997100]">
                      High: {overallMetrics.timeInHigh}%
                    </span>
                    <span className="font-bold text-[#A55103]">
                      Very High: {overallMetrics.timeInVeryHigh}%
                    </span>
                  </div>
                </div>
                <div className="md:col-span-4 flex items-center justify-around border-t md:border-t-0 md:border-l border-[#E2E6EC] pt-3 md:pt-0 md:pl-4">
                  <div className="text-center">
                    <div className="text-xs text-[#64707D]">Average Glucose</div>
                    <div className="text-xl font-bold text-[#161C22]">
                      {overallMetrics.mean}{' '}
                      <span className="text-xs font-normal text-[#64707D]">{units}</span>
                    </div>
                  </div>
                  <div className="text-center">
                    <div className="text-xs text-[#64707D]">SD / CV</div>
                    <div className="text-sm font-bold text-[#161C22]">
                      {overallMetrics.stdDev} / {overallMetrics.cv}%
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Hourly Time in Range */}
            <div className="pt-2 border-t border-[#EDF0F5]">
              <h3 className="text-base font-bold text-[#161C22] mb-1">Hourly Time in Range</h3>
              <p className="text-xs text-[#64707D] mb-3">
                Percentage of readings in each glucose range by hour of day.
              </p>
              {validEntries.length === 0 ? (
                <div className="h-[200px] flex items-center justify-center text-sm text-[#64707D] border border-dashed border-[#E2E6EC] rounded">
                  No glucose readings in this date range.
                </div>
              ) : (
                <ReactECharts option={hourlyTirOption} style={{ height: '250px', width: '100%' }} />
              )}
            </div>

            <GraphsLegend units={units} targets={targets} showAgpItems />
          </div>
        )}

        {/* ================= OVERLAY TAB ================= */}
        {subTab === 'overlay' && (
          <div className="space-y-5">
            {/* Overlay Controls Bar: Options + Graph Type Segmented Selector */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-5 text-xs font-medium text-[#2A3138]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={overlayConnectDays}
                    onChange={(e) => setOverlayConnectDays(e.target.checked)}
                    disabled={overlayGraphType !== 'overlay'}
                    className="accent-[#3C90F1] cursor-pointer"
                  />
                  <span>Connect Days</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={overlayShowAverage}
                    onChange={(e) => setOverlayShowAverage(e.target.checked)}
                    disabled={overlayGraphType === 'agp'}
                    className="accent-[#3C90F1] cursor-pointer"
                  />
                  <span>Average</span>
                </label>
              </div>

              {/* Glooko OverlayGraphTypeSelector */}
              <div className="inline-flex rounded overflow-hidden border border-[#3C90F1]">
                {(
                  [
                    { id: 'overlay', label: 'Overlay' },
                    { id: 'scatter', label: 'Scatter' },
                    { id: 'agp', label: 'AGP' },
                  ] as const
                ).map((mode, idx) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setOverlayGraphType(mode.id)}
                    className={`min-w-[96px] px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                      idx > 0 ? 'border-l border-[#3C90F1]' : ''
                    } ${
                      overlayGraphType === mode.id
                        ? 'bg-[#3C90F1] text-white'
                        : 'bg-white text-[#3C90F1] hover:bg-[#EBF1FF]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Glooko OverlayWeekdaysSelector Strip */}
            <div className="border-y border-[#BFC6D1] grid grid-cols-1 lg:grid-cols-8">
              <div className="p-3 lg:border-r border-[#BFC6D1] flex flex-col justify-between bg-[#F5F6FA]/60">
                <div>
                  <div className="text-sm font-bold text-[#161C22]">Days of Week</div>
                  <div className="text-xs text-[#555F6A] mt-0.5">
                    {filteredOverlayDays.length} of {dayGroups.length} days
                  </div>
                </div>
                <div className="flex flex-wrap gap-1 mt-2">
                  <button
                    type="button"
                    onClick={() => setSelectedDows(new Set(ALL_DOW_SET))}
                    className="px-2 py-0.5 text-[11px] font-semibold rounded border border-[#BFC6D1] bg-white text-[#2A3138] hover:border-[#3C90F1] hover:text-[#3C90F1] cursor-pointer"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDows(new Set(WEEKDAYS_SET))}
                    className="px-2 py-0.5 text-[11px] font-semibold rounded border border-[#BFC6D1] bg-white text-[#2A3138] hover:border-[#3C90F1] hover:text-[#3C90F1] cursor-pointer"
                  >
                    Weekdays
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDows(new Set(WEEKENDS_SET))}
                    className="px-2 py-0.5 text-[11px] font-semibold rounded border border-[#BFC6D1] bg-white text-[#2A3138] hover:border-[#3C90F1] hover:text-[#3C90F1] cursor-pointer"
                  >
                    Weekends
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7 grid grid-cols-7 divide-x divide-[#E2E6EC]">
                {GLOOKO_WEEKDAYS.map((w) => {
                  const stat = dowStats.get(w.dow) ?? { count: 0, entries: [] };
                  const enabled = selectedDows.has(w.dow);
                  return (
                    <button
                      key={w.short}
                      type="button"
                      onClick={() => toggleDow(w.dow)}
                      aria-pressed={enabled}
                      className={`p-2 text-center cursor-pointer transition-colors flex flex-col justify-between min-h-[86px] ${
                        enabled
                          ? 'bg-[#EBF1FF] ring-1 ring-inset ring-[#3C90F1]'
                          : 'bg-white opacity-55 hover:opacity-85 hover:bg-[#F5F6FA]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#161C22]">
                        {stat.count} - {w.short}
                      </div>
                      <div className="mt-1">
                        <MiniGlucoseSparkline
                          entries={stat.entries}
                          targets={targets}
                          height={36}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {dayGroups.length === 0 ? (
              <div className="py-12 text-center text-sm text-[#64707D]">
                No glucose readings in this range.
              </div>
            ) : filteredOverlayDays.length === 0 ? (
              <div className="py-12 text-center text-sm text-[#64707D]">
                Select at least one day of the week above to view overlay curves.
              </div>
            ) : (
              <>
                {overlayGraphType === 'overlay' &&
                  filteredOverlayDays.length > MAX_OVERLAY_DAY_LINES && (
                    <div className="text-xs text-[#555F6A] bg-[#F5F6FA] border border-[#E2E6EC] rounded px-3 py-1.5">
                      Showing most recent {MAX_OVERLAY_DAY_LINES} of {filteredOverlayDays.length}{' '}
                      individual days (Average reflects all {filteredOverlayDays.length} days).
                    </div>
                  )}
                <ReactECharts option={overlayOption} style={{ height: '360px', width: '100%' }} />
              </>
            )}

            <GraphsLegend
              units={units}
              targets={targets}
              showAgpItems={overlayGraphType === 'agp'}
            />
          </div>
        )}

        {/* ================= WEEK VIEW TAB ================= */}
        {subTab === 'weekView' && (
          <div className="space-y-4">
            {activeFocusedDay && (
              <div className="flex items-center justify-between bg-[#EBF1FF] border border-[#3C90F1]/40 rounded-md px-4 py-2 text-xs">
                <span className="font-semibold text-[#004784]">
                  Showing single day selected from Calendar
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFocusedDayKey(null);
                    setWeekViewPage(0);
                  }}
                  className="font-bold text-[#3C90F1] hover:underline cursor-pointer"
                >
                  Show All Days
                </button>
              </div>
            )}

            {!activeFocusedDay && weekViewDays.length > WEEK_VIEW_PAGE_SIZE && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F5F6FA] border border-[#E2E6EC] rounded-md px-4 py-2 text-xs">
                <span className="text-[#555F6A] font-medium">
                  Page {safeWeekViewPage + 1} of {totalWeekViewPages} ({weekViewDays.length} days)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeWeekViewPage === 0}
                    onClick={() => setWeekViewPage((p) => Math.max(0, p - 1))}
                    className="px-3 py-1 rounded border border-[#BFC6D1] bg-white font-semibold text-[#2A3138] hover:border-[#3C90F1] hover:text-[#3C90F1] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={safeWeekViewPage >= totalWeekViewPages - 1}
                    onClick={() =>
                      setWeekViewPage((p) => Math.min(totalWeekViewPages - 1, p + 1))
                    }
                    className="px-3 py-1 rounded border border-[#BFC6D1] bg-white font-semibold text-[#2A3138] hover:border-[#3C90F1] hover:text-[#3C90F1] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}

            {paginatedWeekViewDays.length === 0 ? (
              <div className="py-12 text-center text-sm text-[#64707D]">
                No daily glucose curves in this range.
              </div>
            ) : (
              paginatedWeekViewDays.map((day) => {
                const carbPoints = day.treatments
                  .filter((t) => typeof t.carbs === 'number' && t.carbs > 0)
                  .map((t) => {
                    const dt = new Date(t.date || t.created_at);
                    const mins = dt.getHours() * 60 + dt.getMinutes();
                    return {
                      value: [mins, targetLow, t.carbs],
                      carbs: t.carbs,
                    };
                  });

                const bolusPoints = day.treatments
                  .filter((t) => typeof t.insulin === 'number' && t.insulin > 0)
                  .map((t) => {
                    const dt = new Date(t.date || t.created_at);
                    const mins = dt.getHours() * 60 + dt.getMinutes();
                    return [mins, t.insulin];
                  });

                const maxBolus = Math.max(
                  10,
                  ...bolusPoints.map((b) => (typeof b[1] === 'number' ? b[1] : 0)),
                );

                const dailySeries: Array<Record<string, unknown>> = [
                  {
                    name: `Glucose (${units})`,
                    type: 'line',
                    yAxisIndex: 0,
                    showSymbol: false,
                    smooth: 0.2,
                    lineStyle: { color: '#1E5AA8', width: 2 },
                    data: day.entries.map((e) => {
                      const d = new Date(e.date);
                      return [d.getHours() * 60 + d.getMinutes(), formatGlucose(e.sgv, units)];
                    }),
                    markLine: {
                      silent: true,
                      symbol: 'none',
                      label: { show: false },
                      lineStyle: { color: '#58C496', width: 1.3 },
                      data: [{ yAxis: targetLow }, { yAxis: targetHigh }],
                    },
                    markArea: {
                      silent: true,
                      itemStyle: { color: 'rgba(88, 196, 150, 0.08)' },
                      data: [[{ yAxis: targetLow }, { yAxis: targetHigh }]],
                    },
                  },
                ];

                if (carbPoints.length > 0) {
                  dailySeries.push({
                    name: 'Carbs (g)',
                    type: 'scatter',
                    yAxisIndex: 0,
                    symbol: 'diamond',
                    symbolSize: 10,
                    itemStyle: { color: '#F4812A' },
                    label: {
                      show: true,
                      position: 'top',
                      formatter: (p: { data?: { carbs?: number } }) =>
                        p.data?.carbs ? `${p.data.carbs}g` : '',
                      fontSize: 10,
                      color: '#A55103',
                      fontWeight: 'bold',
                    },
                    data: carbPoints,
                  });
                }

                if (bolusPoints.length > 0) {
                  dailySeries.push({
                    name: 'Bolus (U)',
                    type: 'bar',
                    yAxisIndex: 1,
                    barWidth: 6,
                    itemStyle: { color: 'rgba(60, 144, 241, 0.75)', borderRadius: [2, 2, 0, 0] },
                    data: bolusPoints,
                  });
                }

                const dailyOption = {
                  animation: false,
                  tooltip: { trigger: 'axis' },
                  grid: { top: 18, right: 42, bottom: 24, left: 42 },
                  xAxis: {
                    type: 'value',
                    min: 0,
                    max: 1440,
                    interval: 360,
                    axisLabel: { color: '#64707D', fontSize: 10, formatter: formatTimeAxis },
                    splitLine: { lineStyle: { color: '#EDF0F5' } },
                  },
                  yAxis: [
                    {
                      type: 'value',
                      min: 0,
                      max: yMax,
                      interval: yInterval,
                      axisLabel: { color: '#64707D', fontSize: 10 },
                      splitLine: { lineStyle: { color: '#EDF0F5' } },
                    },
                    {
                      type: 'value',
                      min: 0,
                      max: Math.ceil(maxBolus * 1.6),
                      show: bolusPoints.length > 0,
                      axisLabel: {
                        color: '#3C90F1',
                        fontSize: 10,
                        formatter: '{value}U',
                      },
                      splitLine: { show: false },
                    },
                  ],
                  series: dailySeries,
                };

                const significantEvents = day.treatments.filter(
                  (t) =>
                    (typeof t.carbs === 'number' && t.carbs > 0) ||
                    (typeof t.insulin === 'number' && t.insulin > 0) ||
                    Boolean(t.notes),
                );

                return (
                  <div
                    key={day.key}
                    className="bg-white rounded-md border border-[#E2E6EC] p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2.5 border-b border-[#EDF0F5]">
                      <div className="font-bold text-sm text-[#161C22]">
                        {format(day.dateObj, 'EEEE, MMM d, yyyy')}
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-xs">
                        <span className="text-[#64707D]">
                          Avg:{' '}
                          <strong style={{ color: getRangeTextColor(day.avgMgdl, targets) }}>
                            {formatGlucose(day.avgMgdl, units)} {units}
                          </strong>
                        </span>
                        <span className="text-[#64707D]">
                          TIR: <strong className="text-[#026E4F]">{day.tirPct}%</strong>
                        </span>
                        {day.totalCarbs > 0 && (
                          <span className="px-2 py-0.5 rounded bg-[#FFF4E0] text-[#997100] font-bold">
                            {day.totalCarbs}g
                          </span>
                        )}
                        {day.totalBolus > 0 && (
                          <span className="px-2 py-0.5 rounded bg-[#EBF1FF] text-[#005FAD] font-bold">
                            {day.totalBolus}U
                          </span>
                        )}
                      </div>
                    </div>

                    <ReactECharts option={dailyOption} style={{ height: '190px', width: '100%' }} />

                    {/* Compact Events Strip (Glooko WeekViewDayContainer_Events) */}
                    {significantEvents.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-[#EDF0F5] flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-[#555F6A] mr-1">Events:</span>
                        {significantEvents.slice(0, 8).map((ev, i) => {
                          const dt = new Date(ev.date || ev.created_at);
                          const timeLabel = format(dt, 'h:mm a');
                          return (
                            <span
                              key={ev._id ?? `${day.key}-ev-${i}`}
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#F5F6FA] border border-[#E2E6EC] text-[#2A3138]"
                            >
                              <span className="text-[#64707D]">{timeLabel}</span>
                              {typeof ev.carbs === 'number' && ev.carbs > 0 && (
                                <span className="font-bold text-[#A55103]">{ev.carbs}g</span>
                              )}
                              {typeof ev.insulin === 'number' && ev.insulin > 0 && (
                                <span className="font-bold text-[#005FAD]">{ev.insulin}U</span>
                              )}
                              {ev.notes && (
                                <span className="text-[#555F6A] truncate max-w-[140px]">
                                  {ev.notes}
                                </span>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            <GraphsLegend units={units} targets={targets} />
          </div>
        )}

        {/* ================= CALENDAR TAB ================= */}
        {subTab === 'calendar' && (
          <div className="space-y-4">
            {calendarWeeks.length === 0 ? (
              <div className="py-12 text-center text-sm text-[#64707D]">
                No calendar data in this range.
              </div>
            ) : (
              <>
                <p className="text-xs text-[#64707D]">
                  Click any day to inspect its detailed 24-hour glucose, carbs, and insulin curve in
                  Week View.
                </p>

                {/* Mon–Sun Header Row (CalendarWeekAxisAbove) */}
                <div className="grid grid-cols-7 gap-2 text-center text-xs font-bold text-[#555F6A] pb-1 border-b border-[#E2E6EC]">
                  {GLOOKO_WEEKDAYS.map((w) => (
                    <div key={w.short}>{w.short}</div>
                  ))}
                </div>

                {/* Calendar Weeks */}
                <div className="space-y-3">
                  {calendarWeeks.map((week) => (
                    <div
                      key={localDateKey(week.weekStart)}
                      className="grid grid-cols-7 gap-2"
                    >
                      {week.days.map((cell) => {
                        if (!cell.data) {
                          return (
                            <div
                              key={cell.key}
                              className="rounded border border-[#EDF0F5] bg-[#F5F6FA]/60 p-2 min-h-[112px] flex flex-col justify-between"
                            >
                              <div className="text-[11px] text-[#A3ABB6]">
                                {format(cell.dateObj, 'MMM d')}
                              </div>
                              <div className="text-[10px] text-[#BFC6D1] text-center">—</div>
                            </div>
                          );
                        }

                        const d = cell.data;
                        return (
                          <button
                            key={cell.key}
                            type="button"
                            onClick={() => handleOpenDayInWeekView(d.key)}
                            aria-label={`${format(d.dateObj, 'MMM d')} Avg ${formatGlucose(d.avgMgdl, units)} ${units} TIR ${d.tirPct}%`}
                            className="text-left rounded border border-[#E2E6EC] bg-white hover:bg-[#EBF1FF] hover:border-[#3C90F1] p-2 min-h-[112px] flex flex-col justify-between cursor-pointer transition-colors"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[11px] font-bold text-[#161C22]">
                                {format(d.dateObj, 'MMM d')}
                              </span>
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#D8FDEB] text-[#026E4F]">
                                {d.tirPct}%
                              </span>
                            </div>

                            <div className="my-1">
                              <MiniGlucoseSparkline
                                entries={d.entries}
                                targets={targets}
                                height={42}
                              />
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                              <span
                                className="font-bold"
                                style={{ color: getRangeTextColor(d.avgMgdl, targets) }}
                              >
                                {formatGlucose(d.avgMgdl, units)} {units}
                              </span>
                              <span className="flex items-center gap-1">
                                {d.totalCarbs > 0 && (
                                  <span className="text-[#997100] font-semibold">
                                    {d.totalCarbs}g
                                  </span>
                                )}
                                {d.totalBolus > 0 && (
                                  <span className="text-[#005FAD] font-semibold">
                                    {d.totalBolus}U
                                  </span>
                                )}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </>
            )}

            <GraphsLegend units={units} targets={targets} />
          </div>
        )}
      </div>
    </div>
  );
};
