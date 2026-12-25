import { GlucoseUnit, getTreatmentTimestamp } from './nightscout';
import type {
  NightscoutEntry,
  NightscoutTreatment,
  NSProfileSettings,
  TimeValue,
} from './nightscout';

export const MGDL_PER_MMOL = 18.018;

export interface TargetRangeConfig {
  veryLow: number; // mg/dL, default 54
  low: number; // mg/dL, default 70
  high: number; // mg/dL, default 180
  veryHigh: number; // mg/dL, default 250
}

export const DEFAULT_TARGET_RANGE: TargetRangeConfig = {
  veryLow: 54,
  low: 70,
  high: 180,
  veryHigh: 250,
};

export interface DailyTimeBlocks {
  morningStart: number; // hour 0..23, default 6
  afternoonStart: number; // default 12
  eveningStart: number; // default 18
  nightStart: number; // default 22
}

export const DEFAULT_TIME_BLOCKS: DailyTimeBlocks = {
  morningStart: 6,
  afternoonStart: 12,
  eveningStart: 18,
  nightStart: 22,
};

export interface GlucoseMetrics {
  mean: number;
  stdDev: number;
  cv: number;
  gmi: number;
  gmiReliable: boolean;
  median: number;
  highest: number;
  lowest: number;
  timeInVeryHigh: number;
  timeInHigh: number;
  timeInTarget: number;
  timeInLow: number;
  timeInVeryLow: number;
  readingCount: number;
  activeDays: number;
  cgmActivePercent: number;
}

export function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

export function formatGlucose(mgdl: number, units: GlucoseUnit): number {
  return units === GlucoseUnit.MMOL
    ? roundTo(mgdl / MGDL_PER_MMOL, 1)
    : roundTo(mgdl, 0);
}

/**
 * Convert a Nightscout treatment's `glucose` field into canonical mg/dL,
 * respecting explicit `treatmentUnits` or Nightscout site `siteUnits`.
 */
export function normalizeTreatmentGlucoseMgdl(
  glucose: number,
  treatmentUnits?: string,
  siteUnits?: string,
): number {
  const rawUnit = (treatmentUnits || siteUnits || '').toLowerCase().trim();
  if (rawUnit.includes('mmol')) {
    return roundTo(glucose * MGDL_PER_MMOL, 1);
  }
  if (rawUnit.includes('mg')) {
    return glucose;
  }
  // Fallback heuristic only when neither treatment nor site reports units
  return glucose <= 30 ? roundTo(glucose * MGDL_PER_MMOL, 1) : glucose;
}

/**
 * Parse a Nightscout profile TimeValue into seconds from midnight [0, 86400].
 * Falls back to parsing `HH:MM` when `timeAsSeconds` is missing or non-finite.
 */
export function getTimeAsSeconds(tv: TimeValue): number {
  if (typeof tv.timeAsSeconds === 'number' && Number.isFinite(tv.timeAsSeconds)) {
    return Math.max(0, Math.min(86400, tv.timeAsSeconds));
  }
  if (typeof tv.time === 'string') {
    const match = tv.time.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (match) {
      const h = Number(match[1]);
      const m = Number(match[2]);
      const s = match[3] ? Number(match[3]) : 0;
      const total = h * 3600 + m * 60 + s;
      if (Number.isFinite(total)) {
        return Math.max(0, Math.min(86400, total));
      }
    }
  }
  return 0;
}

export function largestRemainder(rawFloats: number[], total = 100): number[] {
  if (!rawFloats || rawFloats.length === 0) return [];
  const sanitized = rawFloats.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const sum = sanitized.reduce((a, b) => a + b, 0);
  if (sum <= 0) return sanitized.map(() => 0);

  // Normalize so inputs always sum to `total`, preventing deficit > length crashes
  const scaled = sanitized.map((v) => (v / sum) * total);
  const floored = scaled.map(Math.floor);
  const remainders = scaled.map((v, i) => v - floored[i]);
  const deficit = Math.max(0, total - floored.reduce((a, b) => a + b, 0));

  const order = remainders
    .map((r, i) => ({ r, i }))
    .sort((a, b) => b.r - a.r);

  for (let k = 0; k < deficit && k < order.length; k++) {
    floored[order[k].i] += 1;
  }
  return floored;
}

function getPercentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = (sorted.length - 1) * p;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  const weight = index - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

export function isValidGlucoseEntry(e: NightscoutEntry): boolean {
  return (
    typeof e.sgv === 'number' &&
    Number.isFinite(e.sgv) &&
    e.sgv > 0 &&
    typeof e.date === 'number' &&
    Number.isFinite(e.date)
  );
}

export function calculateGlucoseMetrics(
  entries: NightscoutEntry[],
  units: GlucoseUnit,
  targets: TargetRangeConfig = DEFAULT_TARGET_RANGE,
  rangeDays = 14,
): GlucoseMetrics {
  const empty: GlucoseMetrics = {
    mean: 0,
    stdDev: 0,
    cv: 0,
    gmi: 0,
    gmiReliable: false,
    median: 0,
    highest: 0,
    lowest: 0,
    timeInVeryHigh: 0,
    timeInHigh: 0,
    timeInTarget: 0,
    timeInLow: 0,
    timeInVeryLow: 0,
    readingCount: 0,
    activeDays: 0,
    cgmActivePercent: 0,
  };

  if (!entries || entries.length === 0) return empty;
  const validEntries = entries.filter(isValidGlucoseEntry);
  const count = validEntries.length;
  if (count === 0) return empty;

  const sorted = validEntries.map((e) => e.sgv).sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const meanMgdl = sum / count;
  const variance = sorted.reduce((acc, v) => acc + Math.pow(v - meanMgdl, 2), 0) / count;
  const stdDevMgdl = Math.sqrt(variance);
  const cv = meanMgdl > 0 ? (stdDevMgdl / meanMgdl) * 100 : 0;
  const medianMgdl = getPercentile(sorted, 0.5);
  const lowestMgdl = sorted[0];
  const highestMgdl = sorted[sorted.length - 1];

  let veryLowCount = 0;
  let lowCount = 0;
  let targetCount = 0;
  let highCount = 0;
  let veryHighCount = 0;

  for (const sgv of sorted) {
    if (sgv < targets.veryLow) veryLowCount++;
    else if (sgv < targets.low) lowCount++;
    else if (sgv <= targets.high) targetCount++;
    else if (sgv <= targets.veryHigh) highCount++;
    else veryHighCount++;
  }

  const [timeInVeryLow, timeInLow, timeInTarget, timeInHigh, timeInVeryHigh] = largestRemainder([
    (veryLowCount / count) * 100,
    (lowCount / count) * 100,
    (targetCount / count) * 100,
    (highCount / count) * 100,
    (veryHighCount / count) * 100,
  ]);

  const gmi = 3.31 + 0.02392 * meanMgdl;

  const dayKeys = new Set(
    validEntries.map((e) => {
      const d = new Date(e.date);
      return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    }),
  );
  const activeDays = dayKeys.size;
  const effectiveDays = Number.isFinite(rangeDays) && rangeDays > 0 ? rangeDays : 1;
  const expectedReadings = effectiveDays * 288;
  const cgmActivePercent = Math.min(100, roundTo((count / expectedReadings) * 100, 1));
  const gmiReliable = activeDays >= 14 && cgmActivePercent >= 70;

  return {
    mean: formatGlucose(meanMgdl, units),
    stdDev: formatGlucose(stdDevMgdl, units),
    cv: roundTo(cv, 1),
    gmi: roundTo(gmi, 1),
    gmiReliable,
    median: formatGlucose(medianMgdl, units),
    highest: formatGlucose(highestMgdl, units),
    lowest: formatGlucose(lowestMgdl, units),
    timeInVeryHigh,
    timeInHigh,
    timeInTarget,
    timeInLow,
    timeInVeryLow,
    readingCount: count,
    activeDays,
    cgmActivePercent,
  };
}

export interface AGPBin {
  timeLabel: string;
  min: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  max: number;
}

export function calculateAGPPercentiles(
  entries: NightscoutEntry[],
  units: GlucoseUnit,
): AGPBin[] {
  if (!entries || entries.length === 0) return [];
  const validEntries = entries.filter(isValidGlucoseEntry);
  if (validEntries.length === 0) return [];

  const bins: number[][] = Array.from({ length: 96 }, () => []);

  for (const e of validEntries) {
    const d = new Date(e.date);
    const binIdx = Math.floor((d.getHours() * 60 + d.getMinutes()) / 15);
    if (binIdx >= 0 && binIdx < 96) {
      bins[binIdx].push(e.sgv);
    }
  }

  const rawBins = bins.map((vals, idx) => {
    const sorted = [...vals].sort((a, b) => a - b);
    const hour = Math.floor(idx / 4).toString().padStart(2, '0');
    const min = ((idx % 4) * 15).toString().padStart(2, '0');
    const timeLabel = `${hour}:${min}`;

    if (sorted.length === 0) {
      return { timeLabel, min: -1, p10: -1, p25: -1, p50: -1, p75: -1, p90: -1, max: -1 };
    }

    return {
      timeLabel,
      min: sorted[0],
      p10: getPercentile(sorted, 0.1),
      p25: getPercentile(sorted, 0.25),
      p50: getPercentile(sorted, 0.5),
      p75: getPercentile(sorted, 0.75),
      p90: getPercentile(sorted, 0.9),
      max: sorted[sorted.length - 1],
    };
  });

  const filledBins = rawBins.map((bin, idx) => {
    if (bin.p50 !== -1) return bin;
    let sourceIdx = -1;
    for (let step = 1; step <= 48; step++) {
      const l = (idx - step + 96) % 96;
      const r = (idx + step) % 96;
      if (rawBins[l].p50 !== -1) {
        sourceIdx = l;
        break;
      }
      if (rawBins[r].p50 !== -1) {
        sourceIdx = r;
        break;
      }
    }
    return sourceIdx === -1 ? bin : { ...rawBins[sourceIdx], timeLabel: bin.timeLabel };
  });

  return filledBins.map((bin) => ({
    timeLabel: bin.timeLabel,
    min: formatGlucose(bin.min, units),
    p10: formatGlucose(bin.p10, units),
    p25: formatGlucose(bin.p25, units),
    p50: formatGlucose(bin.p50, units),
    p75: formatGlucose(bin.p75, units),
    p90: formatGlucose(bin.p90, units),
    max: formatGlucose(bin.max, units),
  }));
}

export interface TreatmentSummary {
  hasInsulinData: boolean;
  hasCarbData: boolean;
  avgDailyBolus: number;
  scheduledDailyBasal: number;
  avgTotalDailyDose: number;
  bolusPercent: number;
  basalPercent: number;
  avgDailyCarbs: number;
  totalBolusCount: number;
  totalCarbEntries: number;
}

export function calculateScheduledDailyBasal(profile: NSProfileSettings | null): number {
  if (!profile?.basal || profile.basal.length === 0) return 0;
  const sorted = profile.basal
    .map((b) => ({
      sec: getTimeAsSeconds(b),
      val: Number(b.value),
    }))
    .filter((b) => Number.isFinite(b.val) && b.val >= 0)
    .sort((a, b) => a.sec - b.sec);

  if (sorted.length === 0) return 0;

  let total = 0;
  // If first segment doesn't start at 00:00, wrap the last segment's rate over [0, first.sec)
  if (sorted[0].sec > 0) {
    total += (sorted[0].sec / 3600) * sorted[sorted.length - 1].val;
  }

  for (let i = 0; i < sorted.length; i++) {
    const startSec = sorted[i].sec;
    const endSec = i + 1 < sorted.length ? sorted[i + 1].sec : 86400;
    const hours = Math.max(0, (endSec - startSec) / 3600);
    total += hours * sorted[i].val;
  }
  return roundTo(total, 1);
}

/**
 * Look up the scheduled basal rate (U/hr) at a given local time of day.
 */
export function getScheduledBasalAtTime(
  profile: NSProfileSettings | null,
  date: Date,
): number | null {
  if (!profile?.basal || profile.basal.length === 0) return null;
  const sorted = profile.basal
    .map((b) => ({ sec: getTimeAsSeconds(b), val: Number(b.value) }))
    .filter((b) => Number.isFinite(b.val) && b.val >= 0)
    .sort((a, b) => a.sec - b.sec);
  if (sorted.length === 0) return null;

  const targetSec = date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
  let activeRate = sorted[sorted.length - 1].val;
  for (const seg of sorted) {
    if (seg.sec <= targetSec) {
      activeRate = seg.val;
    } else {
      break;
    }
  }
  return activeRate;
}

export function calculateTreatmentSummary(
  treatments: NightscoutTreatment[],
  profile: NSProfileSettings | null,
  rangeDays: number,
): TreatmentSummary {
  const days = Number.isFinite(rangeDays) && rangeDays > 0 ? rangeDays : 1;
  const deduped = deduplicateTreatments(treatments || []);
  let totalBolus = 0;
  let totalBolusCount = 0;
  let totalCarbs = 0;
  let totalCarbEntries = 0;

  for (const t of deduped) {
    const ins = Number(t.insulin);
    if (t.insulin !== null && t.insulin !== undefined && Number.isFinite(ins) && ins > 0) {
      totalBolus += ins;
      totalBolusCount++;
    }
    const carbs = Number(t.carbs);
    if (t.carbs !== null && t.carbs !== undefined && Number.isFinite(carbs) && carbs > 0) {
      totalCarbs += carbs;
      totalCarbEntries++;
    }
  }

  const scheduledDailyBasal = calculateScheduledDailyBasal(profile);
  const avgDailyBolus = roundTo(totalBolus / days, 1);
  const avgDailyCarbs = roundTo(totalCarbs / days, 0);
  const hasInsulinData = totalBolusCount > 0 || scheduledDailyBasal > 0;
  const hasCarbData = totalCarbEntries > 0;
  const avgTotalDailyDose = roundTo(avgDailyBolus + scheduledDailyBasal, 1);
  const bolusPercent =
    avgTotalDailyDose > 0 ? Math.round((avgDailyBolus / avgTotalDailyDose) * 100) : 0;
  const basalPercent = avgTotalDailyDose > 0 ? 100 - bolusPercent : 0;

  return {
    hasInsulinData,
    hasCarbData,
    avgDailyBolus,
    scheduledDailyBasal,
    avgTotalDailyDose,
    bolusPercent,
    basalPercent,
    avgDailyCarbs,
    totalBolusCount,
    totalCarbEntries,
  };
}

export interface LogbookBlockData {
  avgGlucose: number | null;
  minGlucose: number | null;
  maxGlucose: number | null;
  readingCount: number;
  totalCarbs: number;
  totalBolus: number;
  status: 'none' | 'veryLow' | 'low' | 'target' | 'high' | 'veryHigh';
}

export interface LogbookDayRow {
  dateKey: string;
  dateObj: Date;
  dailyAvg: number | null;
  dailyCarbs: number;
  dailyBolus: number;
  blocks: {
    night: LogbookBlockData;
    morning: LogbookBlockData;
    afternoon: LogbookBlockData;
    evening: LogbookBlockData;
  };
}

function getBlockKey(
  hour: number,
  blocks: DailyTimeBlocks,
): 'night' | 'morning' | 'afternoon' | 'evening' {
  if (hour >= blocks.morningStart && hour < blocks.afternoonStart) return 'morning';
  if (hour >= blocks.afternoonStart && hour < blocks.eveningStart) return 'afternoon';
  if (hour >= blocks.eveningStart && hour < blocks.nightStart) return 'evening';
  return 'night';
}

function getGlucoseStatus(
  avgMgdl: number | null,
  targets: TargetRangeConfig,
): LogbookBlockData['status'] {
  if (avgMgdl === null) return 'none';
  if (avgMgdl < targets.veryLow) return 'veryLow';
  if (avgMgdl < targets.low) return 'low';
  if (avgMgdl <= targets.high) return 'target';
  if (avgMgdl <= targets.veryHigh) return 'high';
  return 'veryHigh';
}

function localDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function buildLogbookRows(
  entries: NightscoutEntry[],
  treatments: NightscoutTreatment[],
  units: GlucoseUnit,
  blocks: DailyTimeBlocks = DEFAULT_TIME_BLOCKS,
  targets: TargetRangeConfig = DEFAULT_TARGET_RANGE,
): LogbookDayRow[] {
  const dayMap = new Map<
    string,
    {
      dateObj: Date;
      sgvs: Record<'night' | 'morning' | 'afternoon' | 'evening', number[]>;
      carbs: Record<'night' | 'morning' | 'afternoon' | 'evening', number>;
      bolus: Record<'night' | 'morning' | 'afternoon' | 'evening', number>;
    }
  >();

  const ensureDay = (d: Date) => {
    const key = localDateKey(d);
    let rec = dayMap.get(key);
    if (!rec) {
      rec = {
        dateObj: new Date(d.getFullYear(), d.getMonth(), d.getDate()),
        sgvs: { night: [], morning: [], afternoon: [], evening: [] },
        carbs: { night: 0, morning: 0, afternoon: 0, evening: 0 },
        bolus: { night: 0, morning: 0, afternoon: 0, evening: 0 },
      };
      dayMap.set(key, rec);
    }
    return rec;
  };

  for (const e of entries) {
    if (!isValidGlucoseEntry(e)) continue;
    const d = new Date(e.date);
    const rec = ensureDay(d);
    rec.sgvs[getBlockKey(d.getHours(), blocks)].push(e.sgv);
  }

  for (const t of deduplicateTreatments(treatments || [])) {
    const ts = getTreatmentTimestamp(t);
    if (!Number.isFinite(ts)) continue;
    const d = new Date(ts);
    const rec = ensureDay(d);
    const blk = getBlockKey(d.getHours(), blocks);
    if (typeof t.carbs === 'number' && Number.isFinite(t.carbs) && t.carbs > 0) {
      rec.carbs[blk] += t.carbs;
    }
    if (typeof t.insulin === 'number' && Number.isFinite(t.insulin) && t.insulin > 0) {
      rec.bolus[blk] += t.insulin;
    }
  }

  const makeBlock = (
    sgvs: number[],
    carbs: number,
    bolus: number,
  ): LogbookBlockData => {
    if (sgvs.length === 0) {
      return {
        avgGlucose: null,
        minGlucose: null,
        maxGlucose: null,
        readingCount: 0,
        totalCarbs: roundTo(carbs, 0),
        totalBolus: roundTo(bolus, 1),
        status: 'none',
      };
    }
    const avgMgdl = sgvs.reduce((a, b) => a + b, 0) / sgvs.length;
    const minMgdl = Math.min(...sgvs);
    const maxMgdl = Math.max(...sgvs);
    return {
      avgGlucose: formatGlucose(avgMgdl, units),
      minGlucose: formatGlucose(minMgdl, units),
      maxGlucose: formatGlucose(maxMgdl, units),
      readingCount: sgvs.length,
      totalCarbs: roundTo(carbs, 0),
      totalBolus: roundTo(bolus, 1),
      status: getGlucoseStatus(avgMgdl, targets),
    };
  };

  return Array.from(dayMap.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([dateKey, rec]) => {
      const allSgvs = [
        ...rec.sgvs.night,
        ...rec.sgvs.morning,
        ...rec.sgvs.afternoon,
        ...rec.sgvs.evening,
      ];
      const dailyAvgMgdl =
        allSgvs.length > 0 ? allSgvs.reduce((a, b) => a + b, 0) / allSgvs.length : null;
      const dailyCarbs = roundTo(
        rec.carbs.night + rec.carbs.morning + rec.carbs.afternoon + rec.carbs.evening,
        0,
      );
      const dailyBolus = roundTo(
        rec.bolus.night + rec.bolus.morning + rec.bolus.afternoon + rec.bolus.evening,
        1,
      );
      return {
        dateKey,
        dateObj: rec.dateObj,
        dailyAvg: dailyAvgMgdl !== null ? formatGlucose(dailyAvgMgdl, units) : null,
        dailyCarbs,
        dailyBolus,
        blocks: {
          night: makeBlock(rec.sgvs.night, rec.carbs.night, rec.bolus.night),
          morning: makeBlock(rec.sgvs.morning, rec.carbs.morning, rec.bolus.morning),
          afternoon: makeBlock(rec.sgvs.afternoon, rec.carbs.afternoon, rec.bolus.afternoon),
          evening: makeBlock(rec.sgvs.evening, rec.carbs.evening, rec.bolus.evening),
        },
      };
    });
}

function isMergeableBolusOrCarb(t: NightscoutTreatment): boolean {
  const et = (t.eventType || '').toLowerCase();
  if (
    et.includes('temp basal') ||
    et.includes('suspend') ||
    et.includes('site') ||
    et.includes('sensor') ||
    et.includes('bg check')
  ) {
    return false;
  }
  const hasCarbs = typeof t.carbs === 'number' && Number.isFinite(t.carbs) && t.carbs > 0;
  const hasInsulin = typeof t.insulin === 'number' && Number.isFinite(t.insulin) && t.insulin > 0;
  return hasCarbs || hasInsulin;
}

/**
 * Merges duplicate/split bolus+carb records uploaded within 60 seconds
 * (e.g. a Carb Correction + Correction Bolus for the same meal) in O(N log N),
 * while preserving unrelated event types (Temp Basal, BG Check, Site Change, etc.).
 */
export function deduplicateTreatments(treatments: NightscoutTreatment[]): NightscoutTreatment[] {
  if (!treatments || treatments.length === 0) return [];
  const sorted = [...treatments].sort((a, b) => {
    const dateA = getTreatmentTimestamp(a);
    const dateB = getTreatmentTimestamp(b);
    return (Number.isFinite(dateA) ? dateA : 0) - (Number.isFinite(dateB) ? dateB : 0);
  });

  const unique: NightscoutTreatment[] = [];
  const uniqueTimes: number[] = [];

  for (const item of sorted) {
    const itemDate = getTreatmentTimestamp(item);
    if (!isMergeableBolusOrCarb(item) || !Number.isFinite(itemDate)) {
      unique.push({ ...item });
      uniqueTimes.push(Number.isFinite(itemDate) ? itemDate : -Infinity);
      continue;
    }

    // Scan backward from end — O(1) amortized since sorted by time
    let matchIdx = -1;
    for (let i = unique.length - 1; i >= 0; i--) {
      if (itemDate - uniqueTimes[i] >= 60000) break;
      if (isMergeableBolusOrCarb(unique[i])) {
        matchIdx = i;
        break;
      }
    }

    if (matchIdx === -1) {
      unique.push({ ...item });
      uniqueTimes.push(itemDate);
    } else {
      const existing = unique[matchIdx];
      if (typeof item.carbs === 'number' && Number.isFinite(item.carbs)) {
        existing.carbs = Math.max(existing.carbs || 0, item.carbs);
      }
      if (typeof item.insulin === 'number' && Number.isFinite(item.insulin)) {
        existing.insulin = Math.max(existing.insulin || 0, item.insulin);
      }
      if (item.notes && !existing.notes?.includes(item.notes)) {
        existing.notes = existing.notes ? `${existing.notes}; ${item.notes}` : item.notes;
      }
    }
  }

  return unique;
}
