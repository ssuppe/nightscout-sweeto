import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { GraphsView } from './GraphsView';
import { GlucoseUnit } from '../utils/nightscout';
import { DEFAULT_TARGET_RANGE } from '../utils/metrics';
import type { NightscoutEntry, NightscoutTreatment } from '../utils/nightscout';

interface MockEChartsOption {
  series?: Array<{
    name?: string;
    type?: string;
    stack?: string;
    data?: unknown[];
  }>;
  xAxis?: {
    type?: string;
    data?: unknown[];
  };
  tooltip?: {
    formatter?: (params: Array<{ dataIndex: number }>) => string;
  };
}

const capturedOptions: MockEChartsOption[] = [];

vi.mock('echarts-for-react', () => ({
  default: ({ option }: { option?: MockEChartsOption }) => {
    if (option) capturedOptions.push(option);
    return (
      <div
        data-testid="echarts-mock"
        data-series={option?.series?.map((s) => s.name).filter(Boolean).join(',') ?? ''}
      />
    );
  },
}));

beforeEach(() => {
  capturedOptions.length = 0;
});

const entries: NightscoutEntry[] = [
  // Monday, Jan 12, 2026
  { _id: '1', date: new Date('2026-01-12T08:00:00').getTime(), sgv: 120, type: 'sgv' },
  { _id: '2', date: new Date('2026-01-12T13:00:00').getTime(), sgv: 175, type: 'sgv' },
  { _id: '3', date: new Date('2026-01-12T19:00:00').getTime(), sgv: 210, type: 'sgv' },
  // Tuesday, Jan 13, 2026
  { _id: '4', date: new Date('2026-01-13T09:00:00').getTime(), sgv: 105, type: 'sgv' },
  { _id: '5', date: new Date('2026-01-13T15:00:00').getTime(), sgv: 65, type: 'sgv' },
];

const treatments: NightscoutTreatment[] = [
  {
    _id: 't1',
    created_at: '2026-01-12T08:00:00',
    eventType: 'Meal Bolus',
    carbs: 45,
    insulin: 4.5,
    notes: 'Breakfast',
  },
  {
    _id: 't2',
    created_at: '2026-01-13T12:30:00',
    eventType: 'Correction Bolus',
    insulin: 1.5,
  },
];

describe('GraphsView', () => {
  it('renders all 4 Glooko Graphs sub-tabs and switches between them', () => {
    render(
      <GraphsView
        entries={entries}
        treatments={treatments}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Overlay' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Week View' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Calendar' })).toBeInTheDocument();

    expect(screen.getByText(/Hourly Time in Range/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Overlay' }));
    expect(screen.getByRole('tab', { name: 'Overlay' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/Days of Week/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Week View' }));
    expect(screen.getByRole('tab', { name: 'Week View' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByText(/45g/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/4\.5U/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('tab', { name: 'Calendar' }));
    expect(screen.getByRole('tab', { name: 'Calendar' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Mon')).toBeInTheDocument();
    expect(screen.getByText('Sun')).toBeInTheDocument();
  });

  it('renders Overview controls (Percentiles, Average), TIR summary, and collapsible Graphs Legend', () => {
    render(
      <GraphsView
        entries={entries}
        treatments={treatments}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    const percentilesCheckbox = screen.getByLabelText(/Percentiles/i);
    const averageCheckbox = screen.getByLabelText(/Average/i);
    expect(percentilesCheckbox).toBeChecked();
    expect(averageCheckbox).toBeChecked();

    fireEvent.click(percentilesCheckbox);
    expect(percentilesCheckbox).not.toBeChecked();

    // Collapsible Glooko GraphsLegend
    expect(screen.getByText(/Legend/i)).toBeInTheDocument();
    const toggleBtn = screen.getByRole('button', { name: /Show Less/i });
    fireEvent.click(toggleBtn);
    expect(screen.getByRole('button', { name: /Show All/i })).toBeInTheDocument();
  });

  it('supports Overlay graph type selector, Connect Days/Average options, and multi-weekday toggling', () => {
    render(
      <GraphsView
        entries={entries}
        treatments={treatments}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Overlay' }));

    // Graph type segmented buttons
    const overlayTypeBtn = screen.getByRole('button', { name: 'Overlay' });
    const scatterTypeBtn = screen.getByRole('button', { name: 'Scatter' });
    const agpTypeBtn = screen.getByRole('button', { name: 'AGP' });
    expect(overlayTypeBtn).toBeInTheDocument();
    expect(scatterTypeBtn).toBeInTheDocument();
    expect(agpTypeBtn).toBeInTheDocument();

    // Options checkboxes
    const connectDays = screen.getByLabelText(/Connect Days/i);
    const showAvg = screen.getByLabelText(/Average/i);
    expect(connectDays).toBeChecked();
    expect(showAvg).toBeChecked();

    // Days of Week selector shows 2 of 2 days initially
    expect(screen.getByText(/2 of 2 days/i)).toBeInTheDocument();

    // Toggle Monday off -> 1 of 2 days
    const monBtn = screen.getByRole('button', { name: /Mon/i });
    fireEvent.click(monBtn);
    expect(screen.getByText(/1 of 2 days/i)).toBeInTheDocument();

    // Switch to Scatter
    fireEvent.click(scatterTypeBtn);
    expect(screen.getAllByTestId('echarts-mock').length).toBeGreaterThan(0);

    // Quick-select All restores 2 of 2 days
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByText(/2 of 2 days/i)).toBeInTheDocument();
  });

  it('renders Week View with carbs & bolus series overlays and allows navigating from Calendar to a single day', () => {
    render(
      <GraphsView
        entries={entries}
        treatments={treatments}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    // Go to Calendar and click Monday Jan 12 cell
    fireEvent.click(screen.getByRole('tab', { name: 'Calendar' }));
    const jan12Cell = screen.getByRole('button', { name: /Jan 12/i });
    fireEvent.click(jan12Cell);

    // Should switch to Week View focused on Jan 12
    expect(screen.getByRole('tab', { name: 'Week View' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/Monday, Jan 12, 2026/i)).toBeInTheDocument();
    expect(screen.queryByText(/Tuesday, Jan 13, 2026/i)).not.toBeInTheDocument();

    // Chart includes Carbs and Bolus series
    const chart = screen.getByTestId('echarts-mock');
    expect(chart.getAttribute('data-series')).toContain('Carbs');
    expect(chart.getAttribute('data-series')).toContain('Bolus');

    // Reset filter shows all days again
    fireEvent.click(screen.getByRole('button', { name: /Show All Days/i }));
    expect(screen.getByText(/Tuesday, Jan 13, 2026/i)).toBeInTheDocument();
  });

  it('handles empty data and mmol/L units cleanly', () => {
    render(
      <GraphsView
        entries={[]}
        treatments={[]}
        units={GlucoseUnit.MMOL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    expect(screen.getAllByText(/3\.9 - 10 mmol\/L/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('tab', { name: 'Overlay' }));
    expect(screen.getByText(/No glucose readings in this range/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Week View' }));
    expect(screen.getByText(/No daily glucose curves in this range/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Calendar' }));
    expect(screen.getByText(/No calendar data in this range/i)).toBeInTheDocument();
  });

  it('uses stacked 10-90% and 25-75% bands, wraps 24:00 to bins[0], and fixes tooltip off-by-one at 24:00 in AGP modes', () => {
    const agpEntries: NightscoutEntry[] = [
      { _id: 'm1', date: new Date('2026-01-12T00:05:00').getTime(), sgv: 100, type: 'sgv' },
      { _id: 'm2', date: new Date('2026-01-13T00:05:00').getTime(), sgv: 140, type: 'sgv' },
      { _id: 'l1', date: new Date('2026-01-12T23:50:00').getTime(), sgv: 250, type: 'sgv' },
      { _id: 'l2', date: new Date('2026-01-13T23:50:00').getTime(), sgv: 270, type: 'sgv' },
    ];

    render(
      <GraphsView
        entries={agpEntries}
        treatments={[]}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    // Overview AGP tooltip at index 96 (24:00) must wrap to bins[0] (00:00, median 120), not bins[95] (23:45, median 260)
    const overviewAgp = capturedOptions[0];
    expect(overviewAgp?.tooltip?.formatter).toBeTypeOf('function');
    const overviewTipAt24 = overviewAgp!.tooltip!.formatter!([{ dataIndex: 96 }]);
    expect(overviewTipAt24).toContain('120');
    expect(overviewTipAt24).not.toContain('260');

    // Switch to Overlay -> AGP mode
    capturedOptions.length = 0;
    fireEvent.click(screen.getByRole('tab', { name: 'Overlay' }));
    capturedOptions.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'AGP' }));

    const overlayAgp = capturedOptions[capturedOptions.length - 1];
    const series = overlayAgp?.series ?? [];
    const names = series.map((s) => s.name);

    expect(names).toContain('p10-base');
    expect(names).toContain('10 - 90%');
    expect(names).toContain('p25-base');
    expect(names).toContain('25 - 75%');
    expect(names).toContain('Median');
    expect(names).not.toContain('75th');

    const p10Base = series.find((s) => s.name === 'p10-base');
    const band1090 = series.find((s) => s.name === '10 - 90%');
    const p25Base = series.find((s) => s.name === 'p25-base');
    const band2575 = series.find((s) => s.name === '25 - 75%');
    const median = series.find((s) => s.name === 'Median');

    expect(p10Base?.stack).toBe('band1090');
    expect(band1090?.stack).toBe('band1090');
    expect(p25Base?.stack).toBe('band2575');
    expect(band2575?.stack).toBe('band2575');

    // Wrapped to 97 points (00:00..24:00) where index 96 equals index 0
    expect(overlayAgp?.xAxis?.data?.length).toBe(97);
    expect(overlayAgp?.xAxis?.data?.[96]).toBe('24:00');
    expect(median?.data?.length).toBe(97);
    expect(median?.data?.[96]).toBe(median?.data?.[0]);

    // Overlay AGP tooltip at index 96 wraps to bins[0] (median 120), not bins[95] (260)
    expect(overlayAgp?.tooltip?.formatter).toBeTypeOf('function');
    const overlayTipAt24 = overlayAgp!.tooltip!.formatter!([{ dataIndex: 96 }]);
    expect(overlayTipAt24).toContain('120');
    expect(overlayTipAt24).not.toContain('260');
  });

  it('computes Overlay Average, Scatter, and AGP across all filtered days while capping only individual lines at 14', () => {
    // 20 days: 14 most recent days (Jan 7..20) at sgv=100, 6 older days (Jan 1..6) at sgv=300
    const twentyDayEntries: NightscoutEntry[] = Array.from({ length: 20 }, (_, i) => {
      const dayNum = i + 1;
      const sgv = dayNum <= 6 ? 300 : 100;
      return {
        _id: `d-${dayNum}`,
        date: new Date(2026, 0, dayNum, 8, 15, 0).getTime(),
        sgv,
        type: 'sgv',
      };
    });

    render(
      <GraphsView
        entries={twentyDayEntries}
        treatments={[]}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    capturedOptions.length = 0;
    fireEvent.click(screen.getByRole('tab', { name: 'Overlay' }));

    // Clear label when >14 individual days are capped
    expect(screen.getByText(/14 of 20/i)).toBeInTheDocument();

    const overlayOpt = capturedOptions[capturedOptions.length - 1];
    const overlaySeries = overlayOpt?.series ?? [];
    const individualLines = overlaySeries.filter((s) => s.name !== 'Average');
    expect(individualLines.length).toBe(14);

    // Average must reflect all 20 days: (14*100 + 6*300) / 20 = 160
    const avgSeries = overlaySeries.find((s) => s.name === 'Average');
    expect(avgSeries?.data).toContainEqual([8 * 60 + 15, 160]);

    // Scatter must include all 20 points
    capturedOptions.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Scatter' }));
    const scatterOpt = capturedOptions[capturedOptions.length - 1];
    const readingsSeries = scatterOpt?.series?.find((s) => s.name === 'Readings');
    expect(readingsSeries?.data?.length).toBe(20);

    // AGP must include all 20 days (so p90 > 100 because 6 of 20 days are 300)
    capturedOptions.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'AGP' }));
    const agpOpt = capturedOptions[capturedOptions.length - 1];
    const band1090 = agpOpt?.series?.find((s) => s.name === '10 - 90%');
    // At 08:15 (bin 33), p10=100, p90=300 => diff=200 > 0
    expect((band1090?.data?.[33] as number) ?? 0).toBeGreaterThan(0);
  });

  it('guards Overview AGP and Hourly TIR on invalid SGVs and falls back when focusedDayKey becomes stale', () => {
    const invalidEntries: NightscoutEntry[] = [
      { _id: 'inv1', date: new Date('2026-01-12T08:00:00').getTime(), sgv: 0, type: 'sgv' },
      { _id: 'inv2', date: new Date('2026-01-12T09:00:00').getTime(), sgv: -15, type: 'sgv' },
      { _id: 'inv3', date: new Date('2026-01-12T10:00:00').getTime(), sgv: Number.NaN, type: 'sgv' },
    ];

    const { rerender } = render(
      <GraphsView
        entries={invalidEntries}
        treatments={[]}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    // Neither Overview AGP nor Hourly TIR should render an ECharts canvas when no valid SGVs exist
    expect(screen.queryAllByTestId('echarts-mock')).toHaveLength(0);
    expect(screen.getAllByText(/No glucose readings in this date range/i).length).toBeGreaterThanOrEqual(1);

    // Stale focusedDayKey fallback: select Jan 12 from Calendar, then update entries to only Jan 13
    rerender(
      <GraphsView
        entries={entries}
        treatments={treatments}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Calendar' }));
    fireEvent.click(screen.getByRole('button', { name: /Jan 12/i }));
    expect(screen.getByText(/Monday, Jan 12, 2026/i)).toBeInTheDocument();

    const onlyJan13 = entries.filter((e) => e._id === '4' || e._id === '5');
    rerender(
      <GraphsView
        entries={onlyJan13}
        treatments={[]}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    // Should fall back to showing Jan 13 instead of empty state
    expect(screen.getByText(/Tuesday, Jan 13, 2026/i)).toBeInTheDocument();
    expect(screen.queryByText(/No daily glucose curves in this range/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Showing single day selected from Calendar/i)).not.toBeInTheDocument();
  });

  it('paginates Week View to 7 days per page with Previous/Next controls', () => {
    const tenDayEntries: NightscoutEntry[] = Array.from({ length: 10 }, (_, i) => ({
      _id: `w-${i}`,
      date: new Date(2026, 0, i + 1, 9, 0, 0).getTime(),
      sgv: 110 + i,
      type: 'sgv',
    }));

    render(
      <GraphsView
        entries={tenDayEntries}
        treatments={[]}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Week View' }));

    // Page 1: 7 charts
    expect(screen.getAllByTestId('echarts-mock')).toHaveLength(7);
    expect(screen.getByText(/Page 1 of 2/i)).toBeInTheDocument();

    const prevBtn = screen.getByRole('button', { name: /Previous/i });
    const nextBtn = screen.getByRole('button', { name: /Next/i });
    expect(prevBtn).toBeDisabled();
    expect(nextBtn).toBeEnabled();

    // Page 2: remaining 3 charts
    fireEvent.click(nextBtn);
    expect(screen.getAllByTestId('echarts-mock')).toHaveLength(3);
    expect(screen.getByText(/Page 2 of 2/i)).toBeInTheDocument();
    expect(prevBtn).toBeEnabled();
    expect(nextBtn).toBeDisabled();
  });
});
