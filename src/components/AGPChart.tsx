import React, { useMemo, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { X } from 'lucide-react';
import { GlucoseUnit } from '../utils/nightscout';
import type { NightscoutEntry } from '../utils/nightscout';
import {
  calculateAGPPercentiles,
  DEFAULT_TARGET_RANGE,
  formatGlucose,
} from '../utils/metrics';
import type { TargetRangeConfig } from '../utils/metrics';

export interface AGPChartProps {
  entries: NightscoutEntry[];
  units: GlucoseUnit;
  targets?: TargetRangeConfig;
  height?: number;
}

export const AGPChart: React.FC<AGPChartProps> = ({
  entries,
  units,
  targets = DEFAULT_TARGET_RANGE,
  height = 260,
}) => {
  const [showInfo, setShowInfo] = useState(false);

  const bins = useMemo(() => calculateAGPPercentiles(entries, units), [entries, units]);

  const targetLow = formatGlucose(targets.low, units);
  const targetHigh = formatGlucose(targets.high, units);
  const defaultYMax = units === GlucoseUnit.MMOL ? 24 : 400;
  const yInterval = units === GlucoseUnit.MMOL ? 6 : 100;
  const maxBinValue = bins.reduce((acc, b) => Math.max(acc, b.max), 0);
  const yMax =
    maxBinValue > defaultYMax
      ? Math.ceil(maxBinValue / yInterval) * yInterval
      : defaultYMax;

  const option = useMemo(() => {
    const labels = bins.map((b) => b.timeLabel);
    // Append 24:00 point equal to 00:00 for smooth 12 AM -> 12 AM wrap
    const wrapLabels = [...labels, '24:00'];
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

    return {
      animation: false,
      grid: { top: 10, right: 16, bottom: 28, left: 38 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#FFFFFF',
        borderColor: '#E2E6EC',
        borderWidth: 1,
        textStyle: { color: '#161C22', fontSize: 12, fontFamily: 'Lato, Helvetica, Arial, sans-serif' },
        formatter: (params: Array<{ dataIndex: number }>) => {
          if (!params || !params.length || bins.length === 0) return '';
          const rawIdx = params[0].dataIndex;
          const idx = rawIdx % bins.length;
          const b = bins[idx];
          if (!b) return '';
          const timeLabel = rawIdx === bins.length ? '24:00' : b.timeLabel;
          return `
            <div style="font-weight:700;margin-bottom:4px">${timeLabel}</div>
            <div>Highest: <b>${b.max}</b> ${units}</div>
            <div>90th: <b>${b.p90}</b> ${units}</div>
            <div>75th: <b>${b.p75}</b> ${units}</div>
            <div style="color:#005FAD">Median: <b>${b.p50}</b> ${units}</div>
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
        axisLine: { lineStyle: { color: '#BFC6D1', width: 1 } },
        axisTick: { show: false },
        axisLabel: {
          color: 'rgba(22, 28, 34, 0.75)',
          fontSize: 12,
          fontFamily: 'Lato, Helvetica, Arial, sans-serif',
          margin: 10,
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
          lineStyle: { color: '#BFC6D1', width: 1, type: 'solid' },
        },
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: yMax,
        interval: yInterval,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: 'rgba(22, 28, 34, 0.75)',
          fontSize: 12,
          fontFamily: 'Lato, Helvetica, Arial, sans-serif',
        },
        splitLine: { lineStyle: { color: '#BFC6D1', width: 1 } },
      },
      series: [
        // 10-90% outer blue band (Glooko rgba(212, 227, 255, 0.75))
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
          lineStyle: { color: '#D4E3FF', width: 1 },
          areaStyle: { color: 'rgba(212, 227, 255, 0.75)' },
          symbol: 'none',
          smooth: 0.25,
        },
        // 25-75% inner blue band (Glooko rgba(165, 200, 255, 0.75))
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
          lineStyle: { color: '#A5C8FF', width: 1 },
          areaStyle: { color: 'rgba(165, 200, 255, 0.75)' },
          symbol: 'none',
          smooth: 0.25,
        },
        // Dashed Lowest & Highest envelope (Glooko #005FAD, stroke-dasharray 4,3)
        {
          name: 'Highest',
          type: 'line',
          data: max,
          lineStyle: { color: '#005FAD', width: 1, type: [4, 3] },
          symbol: 'none',
          smooth: 0.25,
        },
        {
          name: 'Lowest',
          type: 'line',
          data: min,
          lineStyle: { color: '#005FAD', width: 1, type: [4, 3] },
          symbol: 'none',
          smooth: 0.25,
        },
        // Median curve (#005FAD, 2px) + Glooko green Target Range lines (#73E2BC) & band
        {
          name: 'Median',
          type: 'line',
          data: p50,
          lineStyle: { color: '#005FAD', width: 2 },
          symbol: 'none',
          smooth: 0.25,
          markLine: {
            silent: true,
            symbol: 'none',
            label: { show: false },
            lineStyle: { color: '#73E2BC', width: 1, type: 'solid' },
            data: [{ yAxis: targetLow }, { yAxis: targetHigh }],
          },
          markArea: {
            silent: true,
            itemStyle: { color: 'rgba(7, 176, 129, 0.04)' },
            data: [[{ yAxis: targetLow }, { yAxis: targetHigh }]],
          },
        },
      ],
    };
  }, [bins, targetHigh, targetLow, units, yInterval, yMax]);

  return (
    <div>
      <header className="mb-5">
        <h3 className="text-[18px] leading-[22px] font-bold text-[#161C22]">AGP</h3>
      </header>

      <div className="flex items-baseline pb-4">
        <span className="text-[14px] leading-[16px] font-medium text-[#161C22] pr-[3px]">
          Glucose
        </span>
        <span className="text-[14px] text-[#161C22]/75">({units})</span>
        <button
          type="button"
          onClick={() => setShowInfo(true)}
          className="ml-auto text-[12px] font-normal text-[#3C90F1] hover:underline cursor-pointer"
        >
          What is AGP?
        </button>
      </div>

      {bins.length === 0 ? (
        <div className="h-[250px] flex items-center justify-center text-sm text-[#161C22]/75 border border-dashed border-[#E2E6EC] rounded">
          No glucose readings in this date range.
        </div>
      ) : (
        <ReactECharts option={option} style={{ height: `${height}px`, width: '100%' }} />
      )}

      {/* Glooko 3-Group AGP Legend */}
      <div
        data-testid="agp-legend"
        className="mt-2 pt-1 pl-6 flex flex-wrap items-start gap-x-5 gap-y-2 text-[12px] text-[#161C22]"
      >
        {/* Group 1: Target Range + Median */}
        <div data-testid="agp-legend-group" className="flex flex-col">
          <div className="flex items-center py-1">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <rect width="12" height="12" fill="#07B081" fillOpacity="0.04" />
              <rect width="12" height="1.5" fill="#73E2BC" />
              <rect y="10.5" width="12" height="1.5" fill="#73E2BC" />
            </svg>
            <span className="px-2">
              Target Range ({targetLow} - {targetHigh} {units})
            </span>
          </div>
          <div className="flex items-center py-1">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <rect x="1" y="5" width="10" height="1.5" fill="#005FAD" />
            </svg>
            <span className="px-2">Median</span>
          </div>
        </div>

        {/* Group 2: 25 - 75% + 10 - 90% */}
        <div data-testid="agp-legend-group" className="flex flex-col">
          <div className="flex items-center py-1">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <rect width="12" height="12" fill="#A5C8FF" />
            </svg>
            <span className="px-2">25 - 75%</span>
          </div>
          <div className="flex items-center py-1">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <rect width="12" height="12" fill="#D4E3FF" />
            </svg>
            <span className="px-2">10 - 90%</span>
          </div>
        </div>

        {/* Group 3: Lowest - Highest */}
        <div data-testid="agp-legend-group" className="flex flex-col">
          <div className="flex items-center py-1">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <rect x="1" y="5.25" width="2.67" height="1.5" fill="#005FAD" />
              <rect x="4.67" y="5.25" width="2.67" height="1.5" fill="#005FAD" />
              <rect x="8.33" y="5.25" width="2.67" height="1.5" fill="#005FAD" />
            </svg>
            <span className="px-2">Lowest - Highest</span>
          </div>
        </div>
      </div>

      {showInfo && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => setShowInfo(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="agp-modal-title"
            className="bg-white rounded-[4px] border border-[#E2E6EC] max-w-md w-full p-6 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h4 id="agp-modal-title" className="text-base font-bold text-[#161C22]">
                What is an Ambulatory Glucose Profile (AGP)?
              </h4>
              <button
                type="button"
                onClick={() => setShowInfo(false)}
                aria-label="Close"
                className="text-[#161C22]/60 hover:text-[#161C22] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-sm text-[#161C22]/75 leading-relaxed">
              The AGP collapses multiple days of CGM readings into a single representative 24-hour
              day. The dark blue line is the <strong>Median (50th percentile)</strong>, the darker
              shaded band shows the middle <strong>50% of values (25–75%)</strong>, the lighter band
              shows <strong>10–90%</strong>, and the dashed lines mark the{' '}
              <strong>Lowest and Highest</strong> readings at each time of day.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
