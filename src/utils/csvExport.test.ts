import { describe, it, expect } from 'vitest';
import { GlucoseUnit } from './nightscout';
import { buildEntriesCsv, buildTreatmentsCsv } from './csvExport';

describe('csvExport', () => {
  it('formats glucose entries CSV in selected units', () => {
    const csv = buildEntriesCsv(
      [{ _id: '1', date: new Date('2026-01-10T08:00:00Z').getTime(), sgv: 126, type: 'sgv' }],
      GlucoseUnit.MMOL,
    );
    expect(csv).toContain('Glucose (mmol/L)');
    expect(csv).toContain('7');
    expect(csv).toContain('126');
  });

  it('formats treatments CSV with carbs, insulin, and notes', () => {
    const csv = buildTreatmentsCsv([
      {
        _id: 't1',
        created_at: '2026-01-10T08:00:00Z',
        eventType: 'Meal Bolus',
        carbs: 45,
        insulin: 4.5,
        notes: 'Breakfast',
      },
    ]);
    expect(csv).toContain('Meal Bolus');
    expect(csv).toContain('45');
    expect(csv).toContain('4.5');
    expect(csv).toContain('Breakfast');
  });

  it('neutralizes formula injection and emits headers on empty arrays', () => {
    const emptyCsv = buildEntriesCsv([], GlucoseUnit.MGDL);
    expect(emptyCsv).toContain('Timestamp,LocalTime,Glucose (mg/dL)');

    const injected = buildTreatmentsCsv([
      {
        _id: 'inj',
        created_at: '2026-01-10T08:00:00Z',
        eventType: 'Note',
        notes: '=CMD()|"calc"!A0',
      },
    ]);
    expect(injected).toContain("'=CMD()");
  });
});
