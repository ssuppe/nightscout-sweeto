import React, { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import { differenceInCalendarDays, format, subDays } from 'date-fns';
import { X } from 'lucide-react';
import { GlucoseUnit } from '../utils/nightscout';
import type {
  NightscoutEntry,
  NightscoutTreatment,
  NSProfileSettings,
} from '../utils/nightscout';
import {
  calculateAGPPercentiles,
  buildLogbookRows,
  calculateGlucoseMetrics,
  calculateTreatmentSummary,
  DEFAULT_TARGET_RANGE,
  DEFAULT_TIME_BLOCKS,
} from '../utils/metrics';
import type { DailyTimeBlocks, TargetRangeConfig } from '../utils/metrics';

export interface CreateReportModalProps {
  patientName: string;
  dob?: string;
  diabetesType?: string;
  startDate: Date;
  endDate: Date;
  rangeDays: number;
  entries: NightscoutEntry[];
  treatments: NightscoutTreatment[];
  activeProfile: NSProfileSettings | null;
  units: GlucoseUnit;
  targets?: TargetRangeConfig;
  timeBlocks?: DailyTimeBlocks;
  readingSource?: 'cgm' | 'bg';
  onClose: () => void;
}

type TimeFrameId = '1w' | '2w' | '30d' | '90d' | 'custom';
type ReportTypeId =
  | 'stats'
  | 'logbook'
  | 'dailyTrends'
  | 'dailyOverlay'
  | 'dailyOverview'
  | 'insights'
  | 'deviceSettings';

const TIME_FRAME_OPTIONS: { id: TimeFrameId; label: string; days?: number }[] = [
  { id: '1w', label: '1 Week', days: 7 },
  { id: '2w', label: '2 Weeks', days: 14 },
  { id: '30d', label: '30 Days', days: 30 },
  { id: '90d', label: '90 Days', days: 90 },
  { id: 'custom', label: 'Custom' },
];

const REPORT_DESCRIPTIONS: Record<
  ReportTypeId,
  { title: string; body: string; dataSource?: string }
> = {
  stats: {
    title: 'Statistics and Graphs',
    body: 'report is a quick way to view how often glucose readings fall above, below, or within targeted BG ranges.',
    dataSource: 'CGM, Meter',
  },
  logbook: {
    title: 'Logbook',
    body: 'report gives you a more detailed daily view over a specified date range, providing insights into glucose, carbs, and insulin data.',
    dataSource: 'CGM, Meter, Pump',
  },
  dailyTrends: {
    title: 'Daily Trends',
    body: 'report defaults to showing you the aggregate median glucose values, and the 10-90th, 25-75th percentile for all days of the week overlaid on top of each other for the time interval selected.',
  },
  dailyOverlay: {
    title: 'Daily Overlay',
    body: 'report overlaps blood glucose data so you can review patterns by day of the week, and from week-to-week.',
  },
  dailyOverview: {
    title: 'Daily Overview',
    body: 'shows glucose data consolidated with bolus, basal, and carb data for a better picture of how these events have an effect on glucose data.',
    dataSource: 'Meter, CGM, Pump',
  },
  insights: {
    title: 'Insights',
    body: 'report allows you to see the effect of set/site changes and temporary basal activities on glucose data so you can better optimize insulin management.',
    dataSource: 'CGM, Pump',
  },
  deviceSettings: {
    title: 'Device Settings',
    body: 'report allows you to see insulin pump device settings.',
  },
};

function inferTimeFrame(rangeDays: number): TimeFrameId {
  if (rangeDays === 7) return '1w';
  if (rangeDays === 14) return '2w';
  if (rangeDays === 30) return '30d';
  if (rangeDays === 90) return '90d';
  return 'custom';
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function getTimeBlockForHour(
  hour: number,
  blocks: DailyTimeBlocks,
): 'night' | 'morning' | 'afternoon' | 'evening' {
  if (hour >= blocks.morningStart && hour < blocks.afternoonStart) return 'morning';
  if (hour >= blocks.afternoonStart && hour < blocks.eveningStart) return 'afternoon';
  if (hour >= blocks.eveningStart && hour < blocks.nightStart) return 'evening';
  return 'night';
}

function estimateLogbookPages(days: number): [number, number] {
  if (days <= 7) return [1, 2];
  if (days <= 14) return [2, 3];
  if (days <= 30) return [5, 7];
  return [14, 18];
}

function formatDateInput(date: Date): string {
  return format(date, 'yyyy-MM-dd');
}

export const CreateReportModal: React.FC<CreateReportModalProps> = ({
  patientName,
  dob,
  diabetesType,
  startDate,
  endDate,
  rangeDays,
  entries,
  treatments,
  activeProfile,
  units,
  targets = DEFAULT_TARGET_RANGE,
  timeBlocks = DEFAULT_TIME_BLOCKS,
  readingSource = 'cgm',
  onClose,
}) => {
  const [timeFrame, setTimeFrame] = useState<TimeFrameId>(() => inferTimeFrame(rangeDays));
  const [customStart, setCustomStart] = useState<string>(() => formatDateInput(startDate));
  const [customEnd, setCustomEnd] = useState<string>(() => formatDateInput(endDate));

  const [selected, setSelected] = useState<Record<ReportTypeId, boolean>>({
    stats: true,
    logbook: true,
    dailyTrends: true,
    dailyOverlay: rangeDays <= 14,
    dailyOverview: true,
    insights: true,
    deviceSettings: Boolean(activeProfile),
  });
  const [dailyTrendsMeter, setDailyTrendsMeter] = useState(false);
  const [dailyTrendsCgm, setDailyTrendsCgm] = useState(true);
  const [activeInfo, setActiveInfo] = useState<ReportTypeId>('stats');
  const [printMode, setPrintMode] = useState<'bw' | 'color'>('color');
  const [comment, setComment] = useState('');
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);

  const hasDisabledPresets = TIME_FRAME_OPTIONS.some(
    (opt) => opt.days !== undefined && opt.days > rangeDays,
  );

  const { effectiveStart, effectiveEnd, effectiveDays, customDateError } = useMemo(() => {
    const loadedStart = new Date(startDate);
    loadedStart.setHours(0, 0, 0, 0);
    const loadedEnd = new Date(endDate);
    loadedEnd.setHours(23, 59, 59, 999);

    if (timeFrame === 'custom') {
      const s = new Date(`${customStart}T00:00:00`);
      const e = new Date(`${customEnd}T23:59:59.999`);
      if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
        return {
          effectiveStart: loadedStart,
          effectiveEnd: loadedEnd,
          effectiveDays: rangeDays,
          customDateError: 'Please enter valid start and end dates.',
        };
      }
      if (e < s) {
        return {
          effectiveStart: loadedStart,
          effectiveEnd: loadedEnd,
          effectiveDays: rangeDays,
          customDateError: 'Start date must be on or before end date.',
        };
      }
      const clampedStart = s < loadedStart ? loadedStart : s;
      const clampedEnd = e > loadedEnd ? loadedEnd : e;
      const finalStart = clampedStart <= clampedEnd ? clampedStart : s;
      const finalEnd = clampedStart <= clampedEnd ? clampedEnd : e;
      const d = Math.max(1, differenceInCalendarDays(finalEnd, finalStart) + 1);
      return {
        effectiveStart: finalStart,
        effectiveEnd: finalEnd,
        effectiveDays: d,
        customDateError: null,
      };
    }
    const presetDays = TIME_FRAME_OPTIONS.find((o) => o.id === timeFrame)?.days ?? rangeDays;
    const e = new Date(endDate);
    e.setHours(23, 59, 59, 999);
    const s = subDays(e, Math.max(0, presetDays - 1));
    s.setHours(0, 0, 0, 0);
    return {
      effectiveStart: s,
      effectiveEnd: e,
      effectiveDays: presetDays,
      customDateError: null,
    };
  }, [timeFrame, customStart, customEnd, startDate, endDate, rangeDays]);

  const overlayDisabled = effectiveDays > 14;
  const deviceSettingsDisabled = !activeProfile;

  const logbookPages = estimateLogbookPages(effectiveDays);
  const overlayPages = effectiveDays <= 7 ? 1 : 2;

  const { minPages, maxPages, hasAnySelected } = useMemo(() => {
    let min = 0;
    let max = 0;
    let count = 0;

    if (selected.stats) {
      min += 2;
      max += 2;
      count++;
    }
    if (selected.logbook) {
      min += logbookPages[0];
      max += logbookPages[1];
      count++;
    }
    if (selected.dailyTrends) {
      min += 1;
      max += 1;
      count++;
    }
    if (selected.dailyOverlay && !overlayDisabled) {
      min += overlayPages;
      max += overlayPages;
      count++;
    }
    if (selected.dailyOverview) {
      min += effectiveDays;
      max += effectiveDays;
      count++;
    }
    if (selected.insights) {
      min += 3;
      max += 3;
      count++;
    }
    if (selected.deviceSettings && !deviceSettingsDisabled) {
      min += 1;
      max += 1;
      count++;
    }

    return { minPages: min, maxPages: max, hasAnySelected: count > 0 };
  }, [selected, logbookPages, overlayDisabled, overlayPages, effectiveDays, deviceSettingsDisabled]);

  const toggleSection = (id: ReportTypeId) => {
    setSelected((prev) => ({ ...prev, [id]: !prev[id] }));
    setActiveInfo(id);
  };

  const handleGenerate = () => {
    if (customDateError) return;
    setGenerating(true);
    setGenerateError(null);
    try {
      const startMs = effectiveStart.getTime();
      const endMs = effectiveEnd.getTime();
      const scopedEntries = entries.filter((e) => e.date >= startMs && e.date <= endMs);
      const scopedTreatments = treatments.filter((t) => {
        const ts = t.date ?? (t.created_at ? new Date(t.created_at).getTime() : 0);
        return ts >= startMs && ts <= endMs;
      });

      const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
      const pageW = doc.internal.pageSize.getWidth();
      const brandColor: [number, number, number] =
        printMode === 'color' ? [60, 144, 241] : [45, 52, 60];
      const sourceLabel = readingSource === 'bg' ? 'BG' : 'CGM';

      // Header Banner
      doc.setFillColor(...brandColor);
      doc.rect(0, 0, pageW, 56, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(20);
      doc.text('sweeto', 36, 35);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.text('Nightscout Clinical Report', pageW - 36, 34, { align: 'right' });

      // Patient Info Strip
      let y = 80;
      const ensureSpace = (needed: number) => {
        if (y + needed > 780) {
          doc.addPage();
          y = 48;
        }
      };

      doc.setTextColor(22, 28, 34);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(15);
      doc.text(patientName, 36, y);
      y += 16;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(100, 112, 125);
      const metaParts = [
        `${format(effectiveStart, 'MMM d, yyyy')} – ${format(effectiveEnd, 'MMM d, yyyy')} (${effectiveDays} days)`,
        dob ? `DOB: ${dob}` : null,
        diabetesType ? `Diabetes: ${diabetesType}` : null,
      ].filter(Boolean);
      doc.text(metaParts.join('   |   '), 36, y);

      y += 22;

      // 1. Statistics and Graphs Section
      if (selected.stats) {
        const m = calculateGlucoseMetrics(scopedEntries, units, targets, effectiveDays);
        const ts = calculateTreatmentSummary(scopedTreatments, activeProfile, effectiveDays);

        doc.setDrawColor(226, 230, 236);
        doc.line(36, y, pageW - 36, y);
        y += 20;

        doc.setTextColor(22, 28, 34);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.text(`Statistics and Graphs (${sourceLabel})`, 36, y);
        y += 16;

        if (comment.trim()) {
          doc.setTextColor(22, 28, 34);
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(10);
          const commentLines = doc.splitTextToSize(
            `Comment: ${comment.trim()}`,
            pageW - 72,
          ) as string[];
          for (const line of commentLines) {
            ensureSpace(16);
            doc.text(line, 36, y);
            y += 14;
          }
          doc.setFont('helvetica', 'normal');
          y += 6;
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        const tirLines = [
          `Very High: ${m.timeInVeryHigh}%`,
          `High: ${m.timeInHigh}%`,
          `Target Range: ${m.timeInTarget}%`,
          `Low: ${m.timeInLow}%`,
          `Very Low: ${m.timeInVeryLow}%`,
          `% Time ${sourceLabel} Active: ${m.cgmActivePercent}% (${m.activeDays} days)`,
        ];
        const statLines = [
          `GMI: ${m.readingCount ? (m.gmiReliable ? `${m.gmi}%` : `N/A (${m.gmi}%)`) : 'N/A'}`,
          `Average: ${m.readingCount ? `${m.mean} ${units}` : '—'}`,
          `SD: ${m.readingCount ? `${m.stdDev} ${units}` : '—'}`,
          `CV: ${m.readingCount ? `${m.cv}%` : '—'}`,
          `Median: ${m.readingCount ? `${m.median} ${units}` : '—'}`,
          `Lowest / Highest: ${m.readingCount ? `${m.lowest} – ${m.highest} ${units}` : '—'}`,
        ];

        ensureSpace(tirLines.length * 16 + 16);
        for (let i = 0; i < tirLines.length; i++) {
          doc.text(tirLines[i], 36, y + i * 16);
          doc.text(statLines[i] || '', pageW / 2 + 10, y + i * 16);
        }
        y += tirLines.length * 16 + 14;

        if (ts.hasInsulinData || ts.hasCarbData) {
          ensureSpace(48);
          doc.setFont('helvetica', 'bold');
          doc.text('Insulin & Diet Averages', 36, y);
          y += 15;
          doc.setFont('helvetica', 'normal');
          if (ts.hasInsulinData) {
            doc.text(
              `Avg Total Daily Dose: ${ts.avgTotalDailyDose} U/day (Basal: ${ts.scheduledDailyBasal} U · Bolus: ${ts.avgDailyBolus} U)`,
              36,
              y,
            );
            y += 15;
          }
          if (ts.hasCarbData) {
            doc.text(
              `Avg Daily Carbs: ${ts.avgDailyCarbs} g/day (${ts.totalCarbEntries} entries)`,
              36,
              y,
            );
            y += 15;
          }
          y += 8;
        }
      }

      // 2. Daily Trends (AGP)
      if (selected.dailyTrends) {
        const buckets = calculateAGPPercentiles(scopedEntries, units);
        ensureSpace(90);
        doc.setDrawColor(226, 230, 236);
        doc.line(36, y, pageW - 36, y);
        y += 20;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.setTextColor(22, 28, 34);
        const sources = [dailyTrendsCgm ? 'CGM' : null, dailyTrendsMeter ? 'Meter' : null]
          .filter(Boolean)
          .join(', ');
        doc.text(`Daily Trends${sources ? ` (${sources})` : ''}`, 36, y);
        y += 16;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        const populated = buckets.filter((b) => b.p50 >= 0);
        if (populated.length > 0) {
          const sampleHours = populated.filter((_, idx) => idx % 16 === 0).slice(0, 6);
          const summaryStr = sampleHours
            .map((b) => `${b.timeLabel}: p50 ${b.p50} (IQR ${b.p25}–${b.p75})`)
            .join('  |  ');
          const trendLines = doc.splitTextToSize(summaryStr, pageW - 72) as string[];
          for (const line of trendLines) {
            ensureSpace(14);
            doc.text(line, 36, y);
            y += 13;
          }
          y += 8;
        } else {
          doc.text('No CGM percentile data available for this time range.', 36, y);
          y += 18;
        }
      }

      // 3. Daily Overlay (Weekday comparison)
      if (selected.dailyOverlay && !overlayDisabled) {
        ensureSpace(140);
        doc.setDrawColor(226, 230, 236);
        doc.line(36, y, pageW - 36, y);
        y += 20;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.setTextColor(22, 28, 34);
        doc.text(`Daily Overlay — Weekday Comparison (${units})`, 36, y);
        y += 18;

        const byWeekday: NightscoutEntry[][] = Array.from({ length: 7 }, () => []);
        for (const entry of scopedEntries) {
          byWeekday[new Date(entry.date).getDay()].push(entry);
        }

        doc.setFontSize(9);
        doc.setTextColor(100, 112, 125);
        doc.text('Day', 36, y);
        doc.text('Readings', 110, y);
        doc.text('Avg', 190, y);
        doc.text('TIR %', 265, y);
        doc.text('Range', 340, y);
        y += 12;

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(22, 28, 34);
        for (let dow = 0; dow < 7; dow++) {
          ensureSpace(16);
          const dm = calculateGlucoseMetrics(byWeekday[dow], units, targets, 1);
          doc.text(WEEKDAY_LABELS[dow], 36, y);
          doc.text(String(dm.readingCount), 110, y);
          doc.text(dm.readingCount ? `${dm.mean}` : '—', 190, y);
          doc.text(dm.readingCount ? `${dm.timeInTarget}%` : '—', 265, y);
          doc.text(dm.readingCount ? `${dm.lowest} – ${dm.highest}` : '—', 340, y);
          y += 14;
        }
        y += 10;
      }

      // Precompute Logbook rows if needed by Logbook or Daily Overview
      const logbookRows =
        selected.logbook || selected.dailyOverview
          ? buildLogbookRows(scopedEntries, scopedTreatments, units, timeBlocks, targets)
          : [];

      // 4. Daily Overview (Per-day Avg / TIR / Carbs / Bolus)
      if (selected.dailyOverview) {
        ensureSpace(90);
        doc.setDrawColor(226, 230, 236);
        doc.line(36, y, pageW - 36, y);
        y += 20;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.setTextColor(22, 28, 34);
        doc.text(`Daily Overview (${units})`, 36, y);
        y += 18;

        const entriesByDay = new Map<string, NightscoutEntry[]>();
        for (const entry of scopedEntries) {
          const d = new Date(entry.date);
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          const list = entriesByDay.get(key) ?? [];
          list.push(entry);
          entriesByDay.set(key, list);
        }

        doc.setFontSize(9);
        doc.setTextColor(100, 112, 125);
        doc.text('Date', 36, y);
        doc.text('Avg', 155, y);
        doc.text('TIR %', 235, y);
        doc.text('Carbs (g)', 325, y);
        doc.text('Bolus (U)', 420, y);
        y += 12;

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(22, 28, 34);
        if (logbookRows.length === 0) {
          doc.text('No daily data available for this time range.', 36, y);
          y += 16;
        } else {
          for (const row of logbookRows) {
            ensureSpace(16);
            const dayEntries = entriesByDay.get(row.dateKey) ?? [];
            const dayMetrics = calculateGlucoseMetrics(dayEntries, units, targets, 1);
            doc.text(format(row.dateObj, 'EEE MMM d'), 36, y);
            doc.text(row.dailyAvg !== null ? String(row.dailyAvg) : '—', 155, y);
            doc.text(dayMetrics.readingCount ? `${dayMetrics.timeInTarget}%` : '—', 235, y);
            doc.text(row.dailyCarbs > 0 ? String(row.dailyCarbs) : '—', 325, y);
            doc.text(row.dailyBolus > 0 ? String(row.dailyBolus) : '—', 420, y);
            y += 14;
          }
        }
        y += 10;
      }

      // 5. Logbook Section (all days in range, paginated)
      if (selected.logbook) {
        ensureSpace(90);
        doc.setDrawColor(226, 230, 236);
        doc.line(36, y, pageW - 36, y);
        y += 20;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.setTextColor(22, 28, 34);
        doc.text(`Logbook (${units})`, 36, y);
        y += 18;

        doc.setFontSize(9);
        doc.setTextColor(100, 112, 125);
        doc.text('Date', 36, y);
        doc.text('Night', 145, y);
        doc.text('Morning', 225, y);
        doc.text('Afternoon', 310, y);
        doc.text('Evening', 395, y);
        doc.text('Daily Avg', 485, y);
        y += 12;

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(22, 28, 34);
        for (const row of logbookRows) {
          ensureSpace(16);
          doc.text(format(row.dateObj, 'EEE MMM d'), 36, y);
          doc.text(
            row.blocks.night.avgGlucose !== null ? String(row.blocks.night.avgGlucose) : '—',
            145,
            y,
          );
          doc.text(
            row.blocks.morning.avgGlucose !== null ? String(row.blocks.morning.avgGlucose) : '—',
            225,
            y,
          );
          doc.text(
            row.blocks.afternoon.avgGlucose !== null
              ? String(row.blocks.afternoon.avgGlucose)
              : '—',
            310,
            y,
          );
          doc.text(
            row.blocks.evening.avgGlucose !== null ? String(row.blocks.evening.avgGlucose) : '—',
            395,
            y,
          );
          doc.text(row.dailyAvg !== null ? `${row.dailyAvg}` : '—', 485, y);
          y += 14;
        }
        y += 10;
      }

      // 6. Insights Section (Time-of-Day & Day-of-Week TIR)
      if (selected.insights) {
        ensureSpace(160);
        doc.setDrawColor(226, 230, 236);
        doc.line(36, y, pageW - 36, y);
        y += 20;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.setTextColor(22, 28, 34);
        doc.text('Insights — Time of Day & Day of Week', 36, y);
        y += 18;

        const byBlock: Record<'night' | 'morning' | 'afternoon' | 'evening', NightscoutEntry[]> = {
          night: [],
          morning: [],
          afternoon: [],
          evening: [],
        };
        const weekdayEntries: NightscoutEntry[] = [];
        const weekendEntries: NightscoutEntry[] = [];

        for (const entry of scopedEntries) {
          const d = new Date(entry.date);
          byBlock[getTimeBlockForHour(d.getHours(), timeBlocks)].push(entry);
          const dow = d.getDay();
          if (dow === 0 || dow === 6) weekendEntries.push(entry);
          else weekdayEntries.push(entry);
        }

        doc.setFontSize(9);
        doc.setTextColor(100, 112, 125);
        doc.text('Period', 36, y);
        doc.text('Readings', 155, y);
        doc.text(`Avg (${units})`, 235, y);
        doc.text('TIR %', 325, y);
        doc.text('Below Range %', 410, y);
        y += 12;

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(22, 28, 34);
        const insightRows: Array<{ label: string; items: NightscoutEntry[] }> = [
          { label: 'Night', items: byBlock.night },
          { label: 'Morning', items: byBlock.morning },
          { label: 'Afternoon', items: byBlock.afternoon },
          { label: 'Evening', items: byBlock.evening },
          { label: 'Weekdays (Mon–Fri)', items: weekdayEntries },
          { label: 'Weekends (Sat–Sun)', items: weekendEntries },
        ];

        for (const r of insightRows) {
          ensureSpace(16);
          const im = calculateGlucoseMetrics(r.items, units, targets, effectiveDays);
          doc.text(r.label, 36, y);
          doc.text(String(im.readingCount), 155, y);
          doc.text(im.readingCount ? String(im.mean) : '—', 235, y);
          doc.text(im.readingCount ? `${im.timeInTarget}%` : '—', 325, y);
          doc.text(
            im.readingCount ? `${im.timeInLow + im.timeInVeryLow}%` : '—',
            410,
            y,
          );
          y += 14;
        }
        y += 10;
      }

      // 7. Device Settings Section
      if (selected.deviceSettings && activeProfile) {
        ensureSpace(90);
        doc.setDrawColor(226, 230, 236);
        doc.line(36, y, pageW - 36, y);
        y += 20;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.setTextColor(22, 28, 34);
        doc.text('Device Settings', 36, y);
        y += 16;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.text(
          `DIA: ${activeProfile.dia} hrs   |   Timezone: ${activeProfile.timezone || 'UTC'}`,
          36,
          y,
        );
        y += 16;

        const basalStr = (activeProfile.basal || [])
          .map((b) => `${b.time}: ${b.value} U/h`)
          .join('  ·  ');
        const basalLines = doc.splitTextToSize(`Basal: ${basalStr || '—'}`, pageW - 72) as string[];
        for (const line of basalLines) {
          ensureSpace(16);
          doc.text(line, 36, y);
          y += 14;
        }
      }

      const filename = `sweeto-report-${format(effectiveStart, 'yyyyMMdd')}-${format(effectiveEnd, 'yyyyMMdd')}.pdf`;
      doc.save(filename);
      onClose();
    } catch (err) {
      setGenerateError(
        err instanceof Error
          ? `Failed to generate PDF report: ${err.message}`
          : 'Failed to generate PDF report.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const info = REPORT_DESCRIPTIONS[activeInfo];
  const estimatedLengthLabel =
    minPages === maxPages
      ? `${minPages} ${minPages === 1 ? 'page' : 'pages'}`
      : `${minPages} to ${maxPages} pages`;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-report-title"
        className="bg-white rounded-[5px] border border-[#E0E0E0] max-w-3xl w-full max-h-[92vh] overflow-y-auto shadow-2xl text-[#343434]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#F2F2F2] px-6 py-3.5 border-b border-[#E0E0E0] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <h2 id="create-report-title" className="text-lg font-normal text-[#474747]">
              Create Report for Print
            </h2>
            <span className="text-[11px] font-bold tracking-wide lowercase text-[#3C90F1] bg-white border border-[#DCE6F5] rounded px-1.5 py-0.5">
              sweeto
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report modal"
            className="text-[#64707D] hover:text-[#161C22] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-4 space-y-4 text-sm">
          {/* Time Frame */}
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="text-xs font-bold uppercase tracking-wide text-[#343434]">
                Time Frame
              </span>
              <span className="text-xs font-normal text-[#64707D]">
                {format(effectiveStart, 'MM/dd/yyyy')} - {format(effectiveEnd, 'MM/dd/yyyy')}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded border border-[#D4D8DF] overflow-hidden">
                {TIME_FRAME_OPTIONS.map((opt, idx) => {
                  const active = timeFrame === opt.id;
                  const presetDisabled = opt.days !== undefined && opt.days > rangeDays;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={presetDisabled}
                      title={
                        presetDisabled
                          ? `Widen the dashboard date range to at least ${opt.days} days first`
                          : undefined
                      }
                      onClick={() => setTimeFrame(opt.id)}
                      className={`px-3 py-1.5 text-xs transition-colors ${
                        idx > 0 ? 'border-l border-[#D4D8DF]' : ''
                      } ${
                        presetDisabled
                          ? 'bg-[#F5F7FA] text-[#A0AAB5] cursor-not-allowed'
                          : active
                            ? 'bg-[#3C90F1] text-white font-bold cursor-pointer'
                            : 'bg-white text-[#47525E] hover:bg-[#F5F7FA] cursor-pointer'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {timeFrame === 'custom' && (
                <div className="flex items-center gap-2">
                  <input
                    aria-label="Report start date"
                    type="date"
                    min={formatDateInput(startDate)}
                    max={formatDateInput(endDate)}
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="rounded border border-[#BFC6D1] px-2 py-1 text-xs focus:border-[#3C90F1] focus:outline-none"
                  />
                  <span className="text-xs text-[#64707D]">–</span>
                  <input
                    aria-label="Report end date"
                    type="date"
                    min={formatDateInput(startDate)}
                    max={formatDateInput(endDate)}
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="rounded border border-[#BFC6D1] px-2 py-1 text-xs focus:border-[#3C90F1] focus:outline-none"
                  />
                </div>
              )}
            </div>
            {hasDisabledPresets && (
              <p className="mt-1.5 text-[11px] text-[#64707D]">
                Presets larger than the loaded {rangeDays}-day window are disabled. Widen the
                dashboard date range first.
              </p>
            )}
            {customDateError && (
              <div
                role="alert"
                className="mt-2 rounded border border-[#F0716F] bg-[#FFF5F5] px-3 py-2 text-xs font-semibold text-[#B8293D]"
              >
                {customDateError}
              </div>
            )}
          </div>

          {/* Report Type + Interactive Info Panel */}
          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-[#343434] mb-2">
              Report Type
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_240px] gap-4 items-stretch">
              {/* Left column: Checkboxes + Print Options + Comment */}
              <div className="space-y-2.5">
                {/* Statistics and Graphs */}
                <div
                  onMouseEnter={() => setActiveInfo('stats')}
                  onFocus={() => setActiveInfo('stats')}
                  className="flex flex-wrap items-center gap-2 rounded px-1.5 py-0.5 hover:bg-[#F5F7FA]"
                >
                  <input
                    id="report-box-stats"
                    type="checkbox"
                    checked={selected.stats}
                    onChange={() => toggleSection('stats')}
                    className="accent-[#3C90F1]"
                  />
                  <label htmlFor="report-box-stats" className="text-sm cursor-pointer">
                    Statistics and Graphs
                  </label>
                  <span className="text-xs text-[#8A94A0]">2 pages</span>
                </div>

                {/* Logbook */}
                <div
                  onMouseEnter={() => setActiveInfo('logbook')}
                  onFocus={() => setActiveInfo('logbook')}
                  className="flex flex-wrap items-center gap-2 rounded px-1.5 py-0.5 hover:bg-[#F5F7FA]"
                >
                  <input
                    id="report-box-log"
                    type="checkbox"
                    checked={selected.logbook}
                    onChange={() => toggleSection('logbook')}
                    className="accent-[#3C90F1]"
                  />
                  <label htmlFor="report-box-log" className="text-sm cursor-pointer">
                    Logbook
                  </label>
                  <span className="text-xs text-[#8A94A0]">
                    {logbookPages[0]} to {logbookPages[1]} pages
                  </span>
                </div>

                {/* Daily Trends */}
                <div
                  onMouseEnter={() => setActiveInfo('dailyTrends')}
                  onFocus={() => setActiveInfo('dailyTrends')}
                  className="flex flex-wrap items-center gap-2 rounded px-1.5 py-0.5 hover:bg-[#F5F7FA]"
                >
                  <input
                    id="report-box-p-modal"
                    type="checkbox"
                    checked={selected.dailyTrends}
                    onChange={() => toggleSection('dailyTrends')}
                    className="accent-[#3C90F1]"
                  />
                  <label htmlFor="report-box-p-modal" className="text-sm cursor-pointer">
                    Daily Trends
                  </label>
                  <span className="text-xs text-[#8A94A0]">1 page</span>
                  <div className="inline-flex items-center gap-2.5 ml-2 text-xs text-[#47525E]">
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={dailyTrendsMeter}
                        disabled={!selected.dailyTrends}
                        onChange={(e) => setDailyTrendsMeter(e.target.checked)}
                        className="accent-[#3C90F1]"
                      />
                      Meter
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={dailyTrendsCgm}
                        disabled={!selected.dailyTrends}
                        onChange={(e) => setDailyTrendsCgm(e.target.checked)}
                        className="accent-[#3C90F1]"
                      />
                      CGM
                    </label>
                  </div>
                </div>

                {/* Daily Overlay */}
                <div
                  onMouseEnter={() => setActiveInfo('dailyOverlay')}
                  onFocus={() => setActiveInfo('dailyOverlay')}
                  className={`flex flex-wrap items-center gap-2 rounded px-1.5 py-0.5 hover:bg-[#F5F7FA] ${
                    overlayDisabled ? 'opacity-60' : ''
                  }`}
                >
                  <input
                    id="report-box-p-spaghetti"
                    type="checkbox"
                    checked={selected.dailyOverlay && !overlayDisabled}
                    disabled={overlayDisabled}
                    onChange={() => toggleSection('dailyOverlay')}
                    className="accent-[#3C90F1]"
                  />
                  <label
                    htmlFor="report-box-p-spaghetti"
                    className={`text-sm ${overlayDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    Daily Overlay
                  </label>
                  <span className="text-xs text-[#8A94A0]">
                    {overlayDisabled
                      ? 'Not Available in this time range'
                      : `${overlayPages} ${overlayPages === 1 ? 'page' : 'pages'}`}
                  </span>
                </div>

                {/* Daily Overview */}
                <div
                  onMouseEnter={() => setActiveInfo('dailyOverview')}
                  onFocus={() => setActiveInfo('dailyOverview')}
                  className="flex flex-wrap items-center gap-2 rounded px-1.5 py-0.5 hover:bg-[#F5F7FA]"
                >
                  <input
                    id="report-box-p-day"
                    type="checkbox"
                    checked={selected.dailyOverview}
                    onChange={() => toggleSection('dailyOverview')}
                    className="accent-[#3C90F1]"
                  />
                  <label htmlFor="report-box-p-day" className="text-sm cursor-pointer">
                    Daily Overview
                  </label>
                  <span className="text-xs text-[#8A94A0]">
                    {effectiveDays} {effectiveDays === 1 ? 'page' : 'pages'}
                  </span>
                </div>

                {/* Insights */}
                <div
                  onMouseEnter={() => setActiveInfo('insights')}
                  onFocus={() => setActiveInfo('insights')}
                  className="flex flex-wrap items-center gap-2 rounded px-1.5 py-0.5 hover:bg-[#F5F7FA]"
                >
                  <input
                    id="report-box-p-insights"
                    type="checkbox"
                    checked={selected.insights}
                    onChange={() => toggleSection('insights')}
                    className="accent-[#3C90F1]"
                  />
                  <label htmlFor="report-box-p-insights" className="text-sm cursor-pointer">
                    Insights
                  </label>
                  <span className="text-xs text-[#8A94A0]">3 pages</span>
                </div>

                {/* Device Settings */}
                <div
                  onMouseEnter={() => setActiveInfo('deviceSettings')}
                  onFocus={() => setActiveInfo('deviceSettings')}
                  className={`flex flex-wrap items-center gap-2 rounded px-1.5 py-0.5 hover:bg-[#F5F7FA] ${
                    deviceSettingsDisabled ? 'opacity-60' : ''
                  }`}
                >
                  <input
                    id="report-box-p-settings"
                    type="checkbox"
                    checked={selected.deviceSettings && !deviceSettingsDisabled}
                    disabled={deviceSettingsDisabled}
                    onChange={() => toggleSection('deviceSettings')}
                    className="accent-[#3C90F1]"
                  />
                  <label
                    htmlFor="report-box-p-settings"
                    className={`text-sm ${
                      deviceSettingsDisabled ? 'cursor-not-allowed' : 'cursor-pointer'
                    }`}
                  >
                    Device Settings
                  </label>
                  <span className="text-xs text-[#8A94A0]">
                    {deviceSettingsDisabled ? 'No device profile' : '1 page'}
                  </span>
                </div>

                {/* Print Options */}
                <div className="pt-3">
                  <div className="text-xs font-bold uppercase tracking-wide text-[#343434] mb-1.5">
                    Print Options
                  </div>
                  <div className="flex items-center gap-6">
                    <label className="inline-flex items-center gap-1.5 text-sm cursor-pointer">
                      <input
                        id="report-box-color-bw"
                        type="radio"
                        name="print-mode"
                        value="bw"
                        checked={printMode === 'bw'}
                        onChange={() => setPrintMode('bw')}
                        className="accent-[#3C90F1]"
                      />
                      Black and White
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-sm cursor-pointer">
                      <input
                        id="report-box-color-color"
                        type="radio"
                        name="print-mode"
                        value="color"
                        checked={printMode === 'color'}
                        onChange={() => setPrintMode('color')}
                        className="accent-[#3C90F1]"
                      />
                      Color
                    </label>
                  </div>
                </div>

                {/* Write a comment */}
                <div className="pt-2">
                  <label
                    htmlFor="report_comment"
                    className="block text-xs font-bold uppercase tracking-wide text-[#343434] mb-1.5"
                  >
                    Write a comment
                  </label>
                  <textarea
                    id="report_comment"
                    rows={3}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Type comments here. Comments will appear in the Statistics and Graphs section."
                    className="w-full rounded border border-[#BFC6D1] px-2.5 py-2 text-xs resize-none focus:border-[#3C90F1] focus:outline-none"
                  />
                </div>
              </div>

              {/* Middle divider with 'i' indicator */}
              <div className="hidden md:flex flex-col items-center">
                <span
                  aria-hidden="true"
                  className="w-6 h-6 rounded-full bg-[#3C90F1] text-white text-xs font-bold flex items-center justify-center mb-2 shrink-0"
                >
                  i
                </span>
                <div className="w-px flex-1 bg-[#E4E7EC]" />
              </div>

              {/* Right column: Interactive Report Description */}
              <div
                aria-live="polite"
                className="rounded border border-[#E4E7EC] bg-[#F9FAFC] p-4 flex flex-col justify-between text-xs text-[#47525E] leading-relaxed"
              >
                <div className="space-y-2.5">
                  <p>
                    The <strong className="font-bold text-[#161C22]">{info.title}</strong>{' '}
                    {info.body}
                  </p>
                  {info.dataSource && (
                    <p className="text-[11px] font-semibold text-[#64707D]">
                      Data Source: {info.dataSource}
                    </p>
                  )}
                </div>

                {/* Schematic preview card */}
                <div className="mt-4 rounded border border-[#E2E6EC] bg-white p-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#8A94A0] mb-2">
                    {info.title} Preview
                  </div>
                  <div className="space-y-1.5">
                    <div className="h-2 rounded-full bg-[#58C496]/80 w-4/5" />
                    <div className="h-2 rounded-full bg-[#F6C84C]/80 w-2/5" />
                    <div className="h-2 rounded-full bg-[#3C90F1]/70 w-3/4" />
                    <div className="h-2 rounded-full bg-[#E2E6EC] w-full" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        {generateError && (
          <div className="px-6 pb-3">
            <div
              role="alert"
              className="rounded border border-[#F0716F] bg-[#FFF5F5] px-3.5 py-2.5 text-xs font-semibold text-[#B8293D]"
            >
              {generateError}
            </div>
          </div>
        )}
        <div className="px-6 py-3.5 bg-[#F9FAFC] border-t border-[#E0E0E0] flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[#64707D]">
            Estimated report length: <strong className="text-[#343434]">{estimatedLengthLabel}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded bg-[#EAEAEA] hover:bg-[#DCDCDC] text-xs font-bold text-[#545454] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={generating || !hasAnySelected || Boolean(customDateError)}
              onClick={handleGenerate}
              className="px-6 py-2 rounded bg-[#3C90F1] hover:bg-[#2B7AD8] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {generating ? 'Creating…' : 'Create'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
