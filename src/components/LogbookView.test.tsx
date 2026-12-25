import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { LogbookView } from './LogbookView';
import { GlucoseUnit } from '../utils/nightscout';
import { DEFAULT_TARGET_RANGE, DEFAULT_TIME_BLOCKS } from '../utils/metrics';
import type { NightscoutEntry, NightscoutTreatment } from '../utils/nightscout';

describe('LogbookView', () => {
  it('renders chronological daily rows with time-of-day blocks, glucose values, carbs, and boluses', () => {
    const entries: NightscoutEntry[] = [
      { _id: '1', date: new Date('2026-01-12T08:30:00').getTime(), sgv: 115, type: 'sgv' },
      { _id: '2', date: new Date('2026-01-12T14:00:00').getTime(), sgv: 210, type: 'sgv' },
    ];
    const treatments: NightscoutTreatment[] = [
      { _id: 't1', created_at: '2026-01-12T08:30:00', eventType: 'Meal Bolus', carbs: 50, insulin: 5 },
    ];

    render(
      <LogbookView
        entries={entries}
        treatments={treatments}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
        timeBlocks={DEFAULT_TIME_BLOCKS}
      />,
    );

    expect(screen.getAllByText(/Morning/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Afternoon/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('115').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('210').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('50g').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('5U').length).toBeGreaterThanOrEqual(1);
  });

  it('renders Glooko 24-hour grid columns (12A through 11P) and period headers', () => {
    const entries: NightscoutEntry[] = [
      { _id: '1', date: new Date('2026-01-12T08:15:00').getTime(), sgv: 120, type: 'sgv' },
    ];

    render(
      <LogbookView
        entries={entries}
        treatments={[]}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
        timeBlocks={DEFAULT_TIME_BLOCKS}
      />,
    );

    const grid = screen.getByTestId('logbook-grid');
    expect(within(grid).getByText('12A')).toBeInTheDocument();
    expect(within(grid).getByText('6A')).toBeInTheDocument();
    expect(within(grid).getByText('12P')).toBeInTheDocument();
    expect(within(grid).getByText('6P')).toBeInTheDocument();
    expect(within(grid).getByText('11P')).toBeInTheDocument();

    const periodHeader = screen.getByTestId('logbook-period-header');
    expect(within(periodHeader).getAllByText(/Night/i).length).toBeGreaterThanOrEqual(1);
    expect(within(periodHeader).getByText(/Morning/i)).toBeInTheDocument();
    expect(within(periodHeader).getByText(/Afternoon/i)).toBeInTheDocument();
    expect(within(periodHeader).getByText(/Evening/i)).toBeInTheDocument();
  });

  it('applies Glooko glucose color coding and carb/bolus cell styling per hour', () => {
    const entries: NightscoutEntry[] = [
      { _id: 'vl', date: new Date('2026-01-12T01:00:00').getTime(), sgv: 48, type: 'sgv' },
      { _id: 'l', date: new Date('2026-01-12T03:00:00').getTime(), sgv: 65, type: 'sgv' },
      { _id: 't', date: new Date('2026-01-12T08:00:00').getTime(), sgv: 115, type: 'sgv' },
      { _id: 'h', date: new Date('2026-01-12T14:00:00').getTime(), sgv: 210, type: 'sgv' },
      { _id: 'vh', date: new Date('2026-01-12T19:00:00').getTime(), sgv: 280, type: 'sgv' },
    ];
    const treatments: NightscoutTreatment[] = [
      { _id: 't1', created_at: '2026-01-12T08:15:00', eventType: 'Meal Bolus', carbs: 45, insulin: 4.5 },
    ];

    render(
      <LogbookView
        entries={entries}
        treatments={treatments}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
        timeBlocks={DEFAULT_TIME_BLOCKS}
      />,
    );

    expect(screen.getByTestId('bg-cell-2026-01-12-1')).toHaveAttribute('data-status', 'veryLow');
    expect(screen.getByTestId('bg-cell-2026-01-12-3')).toHaveAttribute('data-status', 'low');
    expect(screen.getByTestId('bg-cell-2026-01-12-8')).toHaveAttribute('data-status', 'target');
    expect(screen.getByTestId('bg-cell-2026-01-12-14')).toHaveAttribute('data-status', 'high');
    expect(screen.getByTestId('bg-cell-2026-01-12-19')).toHaveAttribute('data-status', 'veryHigh');

    const carbCell = screen.getByTestId('carb-cell-2026-01-12-8');
    expect(carbCell).toHaveTextContent('45g');
    expect(carbCell.className).toContain('bg-[#E2E6EE]');
    expect(carbCell.className).toContain('italic');

    const bolusCell = screen.getByTestId('bolus-cell-2026-01-12-8');
    expect(bolusCell).toHaveTextContent('4.5U');
    expect(bolusCell.className).toContain('bg-[#E0B8F4]');
  });

  it('displays header summary stats, daily totals column, and period averages footer', () => {
    const entries: NightscoutEntry[] = [
      { _id: '1', date: new Date('2026-01-12T08:00:00').getTime(), sgv: 100, type: 'sgv' },
      { _id: '2', date: new Date('2026-01-12T14:00:00').getTime(), sgv: 200, type: 'sgv' },
      { _id: '3', date: new Date('2026-01-13T09:00:00').getTime(), sgv: 120, type: 'sgv' },
    ];
    const treatments: NightscoutTreatment[] = [
      { _id: 't1', created_at: '2026-01-12T08:00:00', eventType: 'Meal Bolus', carbs: 60, insulin: 6 },
      { _id: 't2', created_at: '2026-01-13T09:00:00', eventType: 'Meal Bolus', carbs: 40, insulin: 4 },
    ];

    render(
      <LogbookView
        entries={entries}
        treatments={treatments}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
        timeBlocks={DEFAULT_TIME_BLOCKS}
      />,
    );

    const headerStats = screen.getByTestId('logbook-header-stats');
    expect(within(headerStats).getByText(/140/)).toBeInTheDocument();
    expect(within(headerStats).getByText(/67%/)).toBeInTheDocument();
    expect(within(headerStats).getByText(/50g/)).toBeInTheDocument();
    expect(within(headerStats).getByText(/5U/)).toBeInTheDocument();

    const dayTotals = screen.getByTestId('daily-totals-2026-01-12');
    expect(within(dayTotals).getByText(/150/)).toBeInTheDocument();
    expect(within(dayTotals).getByText(/50%/)).toBeInTheDocument();
    expect(within(dayTotals).getByText(/60g/)).toBeInTheDocument();
    expect(within(dayTotals).getByText(/6U/)).toBeInTheDocument();

    const periodAverages = screen.getByTestId('logbook-period-averages');
    expect(within(periodAverages).getByText(/Overall/i)).toBeInTheDocument();
    expect(within(periodAverages).getByText(/Morning/i)).toBeInTheDocument();
    expect(within(periodAverages).getByText(/Afternoon/i)).toBeInTheDocument();
  });

  it('formats glucose values and legend thresholds in mmol/L when configured', () => {
    const entries: NightscoutEntry[] = [
      { _id: '1', date: new Date('2026-01-12T08:00:00').getTime(), sgv: 180.18, type: 'sgv' },
    ];

    render(
      <LogbookView
        entries={entries}
        treatments={[]}
        units={GlucoseUnit.MMOL}
        targets={DEFAULT_TARGET_RANGE}
        timeBlocks={DEFAULT_TIME_BLOCKS}
      />,
    );

    expect(screen.getByTestId('bg-cell-2026-01-12-8')).toHaveTextContent('10');
    const legend = screen.getByTestId('logbook-legend');
    expect(within(legend).getByText(/3.9–10/)).toBeInTheDocument();
  });

  it('renders logged treatment notes and temp basal indicators when present, and omits notes section when absent', () => {
    const entries: NightscoutEntry[] = [
      { _id: '1', date: new Date('2026-01-12T08:00:00').getTime(), sgv: 115, type: 'sgv' },
    ];
    const treatmentsWithNotes: NightscoutTreatment[] = [
      {
        _id: 't1',
        created_at: '2026-01-12T08:30:00',
        eventType: 'Note',
        notes: 'Pre-bolused 15 min before breakfast',
      },
      {
        _id: 't2',
        created_at: '2026-01-12T10:00:00',
        eventType: 'Temp Basal',
        duration: 60,
        absolute: 0.4,
      },
    ];

    const { rerender } = render(
      <LogbookView
        entries={entries}
        treatments={treatmentsWithNotes}
        units={GlucoseUnit.MGDL}
      />,
    );

    expect(screen.getByTestId('logbook-notes')).toBeInTheDocument();
    expect(screen.getByText(/Pre-bolused 15 min before breakfast/)).toBeInTheDocument();
    expect(screen.getByTestId('basal-bar-2026-01-12-10')).toBeInTheDocument();

    rerender(
      <LogbookView
        entries={entries}
        treatments={[]}
        units={GlucoseUnit.MGDL}
      />,
    );

    expect(screen.queryByTestId('logbook-notes')).not.toBeInTheDocument();
  });

  it('renders an empty state when there are no readings or treatments', () => {
    render(
      <LogbookView
        entries={[]}
        treatments={[]}
        units={GlucoseUnit.MGDL}
      />,
    );

    expect(screen.getByText(/No readings or treatments in this date range/i)).toBeInTheDocument();
  });

  it('skips duration: 0 temp basals and handles minute offsets and midnight wrap accurately', () => {
    const entries: NightscoutEntry[] = [
      { _id: '1', date: new Date('2026-01-12T08:00:00').getTime(), sgv: 115, type: 'sgv' },
    ];
    const treatments: NightscoutTreatment[] = [
      // Cancellation event (duration: 0) must be skipped
      {
        _id: 'tb-cancel',
        created_at: '2026-01-12T09:00:00',
        eventType: 'Temp Basal',
        duration: 0,
      },
      // Starts at 10:30 for 60 min => covers hour 10 and hour 11 (ends 11:29:59)
      {
        _id: 'tb-offset',
        created_at: '2026-01-12T10:30:00',
        eventType: 'Temp Basal',
        duration: 60,
        absolute: 0.5,
      },
      // Starts at 23:30 for 60 min => covers Jan 12 hour 23 and wraps into Jan 13 hour 0
      {
        _id: 'tb-midnight',
        created_at: '2026-01-12T23:30:00',
        eventType: 'Temp Basal',
        duration: 60,
        percent: -50,
      },
    ];

    render(
      <LogbookView
        entries={entries}
        treatments={treatments}
        units={GlucoseUnit.MGDL}
      />,
    );

    expect(screen.queryByTestId('basal-bar-2026-01-12-9')).not.toBeInTheDocument();

    expect(screen.getByTestId('basal-bar-2026-01-12-10')).toBeInTheDocument();
    expect(screen.getByTestId('basal-bar-2026-01-12-11')).toBeInTheDocument();
    expect(screen.queryByTestId('basal-bar-2026-01-12-12')).not.toBeInTheDocument();

    expect(screen.getByTestId('basal-bar-2026-01-12-23')).toBeInTheDocument();
    expect(screen.getByTestId('basal-bar-2026-01-13-0')).toBeInTheDocument();
    expect(screen.queryByTestId('basal-bar-2026-01-13-1')).not.toBeInTheDocument();
  });

  it('guards getPeriodKey when start === end so equal boundaries do not swallow all 24 hours', () => {
    const entries: NightscoutEntry[] = [
      { _id: '1', date: new Date('2026-01-12T08:00:00').getTime(), sgv: 115, type: 'sgv' },
    ];

    render(
      <LogbookView
        entries={entries}
        treatments={[]}
        units={GlucoseUnit.MGDL}
        timeBlocks={{
          morningStart: 6,
          afternoonStart: 6,
          eveningStart: 18,
          nightStart: 22,
        }}
      />,
    );

    const periodHeader = screen.getByTestId('logbook-period-header');
    expect(within(periodHeader).queryByText(/Morning/i)).not.toBeInTheDocument();
    expect(within(periodHeader).getByText(/Afternoon/i)).toBeInTheDocument();
    expect(within(periodHeader).getByText(/Evening/i)).toBeInTheDocument();
    expect(within(periodHeader).getAllByText(/Night/i).length).toBeGreaterThanOrEqual(1);
  });

  it('deduplicates treatments, ignores invalid SGVs, averages unrounded totals, and avoids duplicate fallback note keys', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const entries: NightscoutEntry[] = [
      { _id: 'inv1', date: new Date('2026-01-12T08:00:00').getTime(), sgv: 0, type: 'sgv' },
      { _id: 'inv2', date: new Date('2026-01-12T08:05:00').getTime(), sgv: -10, type: 'sgv' },
      { _id: 'ok1', date: new Date('2026-01-12T08:10:00').getTime(), sgv: 120, type: 'sgv' },
      { _id: 'ok2', date: new Date('2026-01-13T08:10:00').getTime(), sgv: 120, type: 'sgv' },
    ];

    // Day 1: 10.5g carbs & 1.05U bolus (with a duplicate within 20s that must be deduped)
    // Day 2: 10.4g carbs & 1.04U bolus
    // Unrounded avg carbs = (10.5 + 10.4) / 2 = 10.45 -> 10g (rounded daily sum would be (11+10)/2 = 10.5 -> 11g)
    // Unrounded avg bolus = (1.05 + 1.04) / 2 = 1.045 -> 1U (rounded daily sum would be (1.1+1.0)/2 = 1.05 -> 1.1U)
    const treatments: NightscoutTreatment[] = [
      { _id: 't1', created_at: '2026-01-12T08:00:00', eventType: 'Meal Bolus', carbs: 10.5, insulin: 1.05 },
      { _id: 't1-dup', created_at: '2026-01-12T08:00:20', eventType: 'Carb Correction', carbs: 10.5 },
      { _id: 't2', created_at: '2026-01-13T08:00:00', eventType: 'Meal Bolus', carbs: 10.4, insulin: 1.04 },
      // Two notes without _id at the exact same timestamp -> must not produce duplicate React keys
      { _id: '', created_at: '2026-01-12T12:00:00', eventType: 'Note', notes: 'First note' },
      { _id: '', created_at: '2026-01-12T12:00:00', eventType: 'Note', notes: 'Second note' },
    ];

    render(
      <LogbookView
        entries={entries}
        treatments={treatments}
        units={GlucoseUnit.MGDL}
      />,
    );

    // Invalid SGVs excluded => hourly average is 120, not skewed
    expect(screen.getByTestId('bg-cell-2026-01-12-8')).toHaveTextContent('120');

    // Deduplicated carbs on Jan 12 => 11g (rounded from 10.5), not 21g
    expect(screen.getByTestId('carb-cell-2026-01-12-8')).toHaveTextContent('11g');

    // Unrounded averages in header stats: 10g and 1U (not 11g and 1.1U)
    const headerStats = screen.getByTestId('logbook-header-stats');
    expect(within(headerStats).getByText('10g')).toBeInTheDocument();
    expect(within(headerStats).getByText('1U')).toBeInTheDocument();

    // Both notes rendered without React duplicate-key warning
    expect(screen.getByText('First note')).toBeInTheDocument();
    expect(screen.getByText('Second note')).toBeInTheDocument();
    const keyWarnings = errorSpy.mock.calls.filter((args) =>
      String(args[0]).includes('same key'),
    );
    expect(keyWarnings).toHaveLength(0);

    errorSpy.mockRestore();
  });
});
