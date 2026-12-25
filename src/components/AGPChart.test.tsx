import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AGPChart } from './AGPChart';
import { GlucoseUnit } from '../utils/nightscout';
import { DEFAULT_TARGET_RANGE } from '../utils/metrics';
import type { NightscoutEntry } from '../utils/nightscout';

let lastCapturedOption: Record<string, unknown> | null = null;

vi.mock('echarts-for-react', () => ({
  default: ({ option }: { option: Record<string, unknown> }) => {
    lastCapturedOption = option;
    return <div data-testid="agp-echarts-mock" />;
  },
}));

const sampleEntries: NightscoutEntry[] = [
  { _id: '1', date: new Date('2026-01-10T00:00:00Z').getTime(), sgv: 110, type: 'sgv' },
  { _id: '2', date: new Date('2026-01-10T06:00:00Z').getTime(), sgv: 135, type: 'sgv' },
  { _id: '3', date: new Date('2026-01-10T12:00:00Z').getTime(), sgv: 160, type: 'sgv' },
  { _id: '4', date: new Date('2026-01-10T18:00:00Z').getTime(), sgv: 125, type: 'sgv' },
];

describe('AGPChart', () => {
  beforeEach(() => {
    lastCapturedOption = null;
  });

  it('renders AGP heading, units, 3-group Glooko legend, and exact Glooko ECharts styling', () => {
    render(
      <AGPChart
        entries={sampleEntries}
        units={GlucoseUnit.MMOL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    expect(screen.getByText('AGP')).toBeInTheDocument();
    expect(screen.getByText('Glucose')).toBeInTheDocument();
    expect(screen.getByText('(mmol/L)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'What is AGP?' })).toBeInTheDocument();

    // 3-group Glooko legend
    const legend = screen.getByTestId('agp-legend');
    expect(legend.querySelectorAll('[data-testid="agp-legend-group"]')).toHaveLength(3);
    expect(screen.getByText(/Target Range \(3\.9 - 10 mmol\/L\)/i)).toBeInTheDocument();
    expect(screen.getByText('Median')).toBeInTheDocument();
    expect(screen.getByText('25 - 75%')).toBeInTheDocument();
    expect(screen.getByText('10 - 90%')).toBeInTheDocument();
    expect(screen.getByText('Lowest - Highest')).toBeInTheDocument();

    // Verify ECharts option matches Glooko AGP palette and axes
    expect(lastCapturedOption).not.toBeNull();
    const yAxis = lastCapturedOption!.yAxis as { max: number; interval: number; splitLine: { lineStyle: { color: string } } };
    expect(yAxis.max).toBe(24);
    expect(yAxis.interval).toBe(6);
    expect(yAxis.splitLine.lineStyle.color).toBe('#BFC6D1');

    const series = lastCapturedOption!.series as Array<{
      name: string;
      areaStyle?: { color: string };
      lineStyle?: { color?: string; width?: number; type?: string | number[] };
      markLine?: { lineStyle: { color: string } };
      markArea?: { itemStyle: { color: string } };
    }>;

    const band1090 = series.find((s) => s.name === '10 - 90%');
    const band2575 = series.find((s) => s.name === '25 - 75%');
    const median = series.find((s) => s.name === 'Median');
    const highest = series.find((s) => s.name === 'Highest');
    const lowest = series.find((s) => s.name === 'Lowest');

    expect(band1090?.areaStyle?.color).toBe('rgba(212, 227, 255, 0.75)');
    expect(band2575?.areaStyle?.color).toBe('rgba(165, 200, 255, 0.75)');
    expect(median?.lineStyle?.color).toBe('#005FAD');
    expect(median?.lineStyle?.width).toBe(2);
    expect(median?.markLine?.lineStyle.color).toBe('#73E2BC');
    expect(median?.markArea?.itemStyle.color).toBe('rgba(7, 176, 129, 0.04)');
    expect(highest?.lineStyle?.color).toBe('#005FAD');
    expect(lowest?.lineStyle?.color).toBe('#005FAD');
  });

  it('uses mg/dL y-axis scale (0..400, interval 100) when units is mg/dL', () => {
    render(
      <AGPChart
        entries={sampleEntries}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    expect(screen.getByText('(mg/dL)')).toBeInTheDocument();
    const yAxis = lastCapturedOption!.yAxis as { max: number; interval: number };
    expect(yAxis.max).toBe(400);
    expect(yAxis.interval).toBe(100);
  });

  it('opens and closes the "What is AGP?" modal', () => {
    render(
      <AGPChart
        entries={sampleEntries}
        units={GlucoseUnit.MMOL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'What is AGP?' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/What is an Ambulatory Glucose Profile/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders empty state when there are no entries', () => {
    render(
      <AGPChart
        entries={[]}
        units={GlucoseUnit.MMOL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    expect(screen.getByText(/No glucose readings in this date range/i)).toBeInTheDocument();
    expect(screen.queryByTestId('agp-echarts-mock')).not.toBeInTheDocument();
  });

  it('renders empty state when all entries have invalid or non-positive SGV values', () => {
    const invalidEntries: NightscoutEntry[] = [
      { _id: 'inv1', date: new Date('2026-01-10T00:00:00Z').getTime(), sgv: 0, type: 'sgv' },
      { _id: 'inv2', date: new Date('2026-01-10T06:00:00Z').getTime(), sgv: -45, type: 'sgv' },
      { _id: 'inv3', date: new Date('2026-01-10T12:00:00Z').getTime(), sgv: Number.NaN, type: 'sgv' },
    ];

    render(
      <AGPChart
        entries={invalidEntries}
        units={GlucoseUnit.MMOL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    expect(screen.getByText(/No glucose readings in this date range/i)).toBeInTheDocument();
    expect(screen.queryByTestId('agp-echarts-mock')).not.toBeInTheDocument();
  });

  it('formats the 24:00 wrapped tooltip using bin 0 values and a 24:00 header', () => {
    const midnightAndLateEntries: NightscoutEntry[] = [
      { _id: 'm1', date: new Date(2026, 0, 10, 0, 0, 0).getTime(), sgv: 110, type: 'sgv' },
      { _id: 'm2', date: new Date(2026, 0, 10, 23, 45, 0).getTime(), sgv: 220, type: 'sgv' },
    ];

    render(
      <AGPChart
        entries={midnightAndLateEntries}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    const tooltip = lastCapturedOption!.tooltip as {
      formatter: (params: Array<{ dataIndex: number }>) => string;
    };

    const htmlAt24 = tooltip.formatter([{ dataIndex: 96 }]);
    expect(htmlAt24).toContain('24:00');
    expect(htmlAt24).toContain('<b>110</b> mg/dL');
    expect(htmlAt24).not.toContain('23:45');
    expect(htmlAt24).not.toContain('<b>220</b> mg/dL');

    const htmlAt0 = tooltip.formatter([{ dataIndex: 0 }]);
    expect(htmlAt0).toContain('00:00');
    expect(htmlAt0).toContain('<b>110</b> mg/dL');
  });

  it('raises yMax to the next multiple of yInterval when severe hyperglycemia exceeds default yMax', () => {
    const extremeEntries: NightscoutEntry[] = [
      { _id: 'e1', date: new Date('2026-01-10T08:00:00Z').getTime(), sgv: 460, type: 'sgv' },
    ];

    const { rerender } = render(
      <AGPChart
        entries={extremeEntries}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    let yAxis = lastCapturedOption!.yAxis as { max: number; interval: number };
    expect(yAxis.max).toBe(500);
    expect(yAxis.interval).toBe(100);

    // 460 mg/dL ≈ 25.5 mmol/L -> exceeds 24 mmol/L -> next multiple of 6 is 30
    rerender(
      <AGPChart
        entries={extremeEntries}
        units={GlucoseUnit.MMOL}
        targets={DEFAULT_TARGET_RANGE}
      />,
    );

    yAxis = lastCapturedOption!.yAxis as { max: number; interval: number };
    expect(yAxis.max).toBe(30);
    expect(yAxis.interval).toBe(6);
  });
});
