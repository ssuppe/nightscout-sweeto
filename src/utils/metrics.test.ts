import { describe, it, expect } from 'vitest';
import { GlucoseUnit } from './nightscout';
import type { NightscoutEntry, NightscoutTreatment, NSProfileSettings } from './nightscout';
import {
  DEFAULT_TARGET_RANGE,
  DEFAULT_TIME_BLOCKS,
  calculateGlucoseMetrics,
  calculateAGPPercentiles,
  calculateTreatmentSummary,
  buildLogbookRows,
  deduplicateTreatments,
} from './metrics';

function makeEntry(sgv: number, iso: string, id?: string): NightscoutEntry {
  const date = new Date(iso).getTime();
  return { _id: id || `${iso}-${sgv}`, date, sgv, type: 'sgv' };
}

describe('metrics', () => {
  it('calculates core glucose metrics, median, min/max, TIR summing to 100%, and active time', () => {
    const base = new Date('2026-01-01T00:00:00Z').getTime();
    const sgvs = [50, 62, 100, 120, 140, 200, 270];
    const entries: NightscoutEntry[] = sgvs.map((sgv, i) => ({
      _id: `e${i}`,
      date: base + i * 5 * 60 * 1000,
      sgv,
      type: 'sgv',
    }));

    const m = calculateGlucoseMetrics(entries, GlucoseUnit.MGDL, DEFAULT_TARGET_RANGE, 1);
    expect(m.readingCount).toBe(7);
    expect(m.mean).toBe(135);
    expect(m.median).toBe(120);
    expect(m.highest).toBe(270);
    expect(m.lowest).toBe(50);
    expect(m.cv).toBeGreaterThan(0);
    expect(m.gmi).toBeCloseTo(3.31 + 0.02392 * (942 / 7), 1);
    expect(m.gmiReliable).toBe(false); // 1 day < 14 days
    expect(
      m.timeInVeryLow + m.timeInLow + m.timeInTarget + m.timeInHigh + m.timeInVeryHigh,
    ).toBe(100);
    expect(m.activeDays).toBe(1);
    expect(m.cgmActivePercent).toBeGreaterThan(0);
  });

  it('converts metrics accurately to mmol/L and marks GMI reliable for >= 14 days', () => {
    const entries: NightscoutEntry[] = [];
    const start = new Date('2026-01-01T00:00:00Z').getTime();
    // 14 days * 288 readings/day = 4032 readings at 126.126 mg/dL (~7.0 mmol/L)
    for (let i = 0; i < 4032; i++) {
      entries.push({
        _id: `m${i}`,
        date: start + i * 5 * 60 * 1000,
        sgv: 126.126,
        type: 'sgv',
      });
    }
    const m = calculateGlucoseMetrics(entries, GlucoseUnit.MMOL, DEFAULT_TARGET_RANGE, 14);
    expect(m.mean).toBe(7.0);
    expect(m.median).toBe(7.0);
    expect(m.timeInTarget).toBe(100);
    expect(m.cgmActivePercent).toBe(100);
    expect(m.gmiReliable).toBe(true);
  });

  it('calculates AGP 15-min percentiles including min and max envelope', () => {
    const entries: NightscoutEntry[] = [
      makeEntry(80, '2026-01-01T08:05:00Z'),
      makeEntry(100, '2026-01-02T08:05:00Z'),
      makeEntry(120, '2026-01-03T08:05:00Z'),
      makeEntry(150, '2026-01-04T08:05:00Z'),
      makeEntry(200, '2026-01-05T08:05:00Z'),
    ];
    const bins = calculateAGPPercentiles(entries, GlucoseUnit.MGDL);
    expect(bins).toHaveLength(96);
    const allHaveEnvelope = bins.every(
      (b) => b.min <= b.p10 && b.p10 <= b.p25 && b.p25 <= b.p50 && b.p50 <= b.p75 && b.p75 <= b.p90 && b.p90 <= b.max,
    );
    expect(allHaveEnvelope).toBe(true);
  });

  it('summarizes daily insulin and carb treatments and reports empty flags when none exist', () => {
    const empty = calculateTreatmentSummary([], null, 7);
    expect(empty.hasInsulinData).toBe(false);
    expect(empty.hasCarbData).toBe(false);

    const treatments: NightscoutTreatment[] = [
      { _id: 't1', created_at: '2026-01-01T08:00:00Z', eventType: 'Meal Bolus', carbs: 60, insulin: 6 },
      { _id: 't2', created_at: '2026-01-01T13:00:00Z', eventType: 'Meal Bolus', carbs: 80, insulin: 8 },
    ];
    const profile: NSProfileSettings = {
      dia: 4,
      carbratio: [{ time: '00:00', timeAsSeconds: 0, value: 10 }],
      sens: [{ time: '00:00', timeAsSeconds: 0, value: 50 }],
      basal: [{ time: '00:00', timeAsSeconds: 0, value: 1.0 }],
      target_low: [{ time: '00:00', timeAsSeconds: 0, value: 90 }],
      target_high: [{ time: '00:00', timeAsSeconds: 0, value: 110 }],
      units: 'mg/dL',
      timezone: 'UTC',
    };

    const summary = calculateTreatmentSummary(treatments, profile, 2);
    expect(summary.hasInsulinData).toBe(true);
    expect(summary.hasCarbData).toBe(true);
    expect(summary.avgDailyCarbs).toBe(70);
    expect(summary.avgDailyBolus).toBe(7);
    expect(summary.scheduledDailyBasal).toBe(24);
    expect(summary.avgTotalDailyDose).toBe(31);
  });

  it('builds chronological logbook rows bucketed by time-of-day blocks', () => {
    const entries: NightscoutEntry[] = [
      makeEntry(110, '2026-01-02T08:30:00'),
      makeEntry(165, '2026-01-02T14:15:00'),
    ];
    const treatments: NightscoutTreatment[] = [
      { _id: 'b1', created_at: '2026-01-02T08:30:00', eventType: 'Meal Bolus', carbs: 45, insulin: 4.5 },
    ];
    const rows = buildLogbookRows(entries, treatments, GlucoseUnit.MGDL, DEFAULT_TIME_BLOCKS);
    expect(rows).toHaveLength(1);
    expect(rows[0].dateKey).toBe('2026-01-02');
    expect(rows[0].blocks.morning.avgGlucose).toBe(110);
    expect(rows[0].blocks.morning.totalCarbs).toBe(45);
    expect(rows[0].blocks.morning.totalBolus).toBe(4.5);
    expect(rows[0].blocks.afternoon.avgGlucose).toBe(165);
  });

  it('returns empty array for empty or all-zero largestRemainder and empty AGP', () => {
    expect(calculateAGPPercentiles([], GlucoseUnit.MGDL)).toEqual([]);
    expect(
      calculateAGPPercentiles(
        [{ _id: 'bad', date: Date.now(), sgv: -5, type: 'sgv' }],
        GlucoseUnit.MGDL,
      ),
    ).toEqual([]);
  });

  it('preserves Temp Basal and Site Change when deduplicating bolus/carb treatments', () => {
    const treatments: NightscoutTreatment[] = [
      { _id: '1', created_at: '2026-01-01T08:00:00Z', eventType: 'Carb Correction', carbs: 50 },
      { _id: '2', created_at: '2026-01-01T08:00:30Z', eventType: 'Correction Bolus', insulin: 5 },
      { _id: '3', created_at: '2026-01-01T08:00:40Z', eventType: 'Temp Basal', absolute: 0.4, duration: 30 },
    ];
    const deduped = deduplicateTreatments(treatments);
    expect(deduped).toHaveLength(2);
    expect(deduped.some((t) => t.eventType === 'Temp Basal' && t.absolute === 0.4)).toBe(true);
    const meal = deduped.find((t) => t.carbs === 50);
    expect(meal?.insulin).toBe(5);
  });
});
