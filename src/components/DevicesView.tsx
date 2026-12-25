import React, { useMemo, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { format } from 'date-fns';
import { Activity, Battery, Clock, Cpu, Droplets, Radio } from 'lucide-react';
import { GlucoseUnit } from '../utils/nightscout';
import type {
  NightscoutDeviceStatus,
  NightscoutProfile,
  NSProfileSettings,
} from '../utils/nightscout';
import {
  calculateScheduledDailyBasal,
  getTimeAsSeconds,
  MGDL_PER_MMOL,
  roundTo,
} from '../utils/metrics';

export interface DevicesViewProps {
  profiles: NightscoutProfile[];
  deviceStatus: NightscoutDeviceStatus[];
  units: GlucoseUnit;
}

type DetailTab = 'pump' | 'settings';

function normalizeProfileUnit(raw?: string): GlucoseUnit | null {
  const normalized = (raw || '').toLowerCase().trim();
  if (normalized.includes('mmol')) return GlucoseUnit.MMOL;
  if (normalized.includes('mg')) return GlucoseUnit.MGDL;
  return null;
}

function convertProfileGlucoseValue(
  value: number,
  profileUnit: GlucoseUnit | null,
  targetUnit: GlucoseUnit,
): number {
  if (!Number.isFinite(value)) return value;
  if (!profileUnit || profileUnit === targetUnit) {
    return targetUnit === GlucoseUnit.MMOL ? roundTo(value, 1) : roundTo(value, 0);
  }
  if (profileUnit === GlucoseUnit.MMOL && targetUnit === GlucoseUnit.MGDL) {
    return roundTo(value * MGDL_PER_MMOL, 0);
  }
  return roundTo(value / MGDL_PER_MMOL, 1);
}

function formatSyncTimestamp(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return format(d, 'MMM d, yyyy h:mm a');
}

function formatSegmentEnd(seconds: number): string {
  if (seconds >= 86400) return '24:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export const DevicesView: React.FC<DevicesViewProps> = ({
  profiles,
  deviceStatus,
  units,
}) => {
  const latestProfile = profiles[0] || null;
  const profileNames = useMemo(
    () => (latestProfile?.store ? Object.keys(latestProfile.store) : []),
    [latestProfile],
  );
  const [selectedName, setSelectedName] = useState<string>('');
  const [activeTab, setActiveTab] = useState<DetailTab>('pump');
  const [selectedDeviceKey, setSelectedDeviceKey] = useState<string>('pump-primary');

  const effectiveName =
    selectedName && latestProfile?.store?.[selectedName]
      ? selectedName
      : latestProfile?.defaultProfile || profileNames[0] || '';

  const active: NSProfileSettings | null =
    (effectiveName && latestProfile?.store?.[effectiveName]) || null;

  const profileUnit = normalizeProfileUnit(active?.units);
  const displayUnits = units;
  const diaDisplay =
    typeof active?.dia === 'number' && Number.isFinite(active.dia) ? `${active.dia} hrs` : '—';

  const totalDailyBasal = useMemo(() => calculateScheduledDailyBasal(active), [active]);

  const sortedBasal = useMemo(() => {
    if (!active?.basal?.length) return [];
    return [...active.basal].sort((a, b) => getTimeAsSeconds(a) - getTimeAsSeconds(b));
  }, [active]);

  const sortedCarbratio = useMemo(
    () =>
      [...(active?.carbratio || [])].sort(
        (a, b) => getTimeAsSeconds(a) - getTimeAsSeconds(b),
      ),
    [active],
  );

  const sortedSens = useMemo(
    () =>
      [...(active?.sens || [])].sort(
        (a, b) => getTimeAsSeconds(a) - getTimeAsSeconds(b),
      ),
    [active],
  );

  const sortedTargetLow = useMemo(
    () =>
      [...(active?.target_low || [])].sort(
        (a, b) => getTimeAsSeconds(a) - getTimeAsSeconds(b),
      ),
    [active],
  );

  const sortedTargetHigh = useMemo(
    () =>
      [...(active?.target_high || [])].sort(
        (a, b) => getTimeAsSeconds(a) - getTimeAsSeconds(b),
      ),
    [active],
  );

  const basalOption = useMemo(() => {
    if (!sortedBasal.length) return null;
    const data: [number, number][] = [];
    const firstSec = getTimeAsSeconds(sortedBasal[0]);
    if (firstSec > 0) {
      data.push([0, sortedBasal[sortedBasal.length - 1].value]);
    }
    for (const b of sortedBasal) {
      data.push([getTimeAsSeconds(b) / 3600, b.value]);
    }
    data.push([24, sortedBasal[sortedBasal.length - 1].value]);

    return {
      animation: false,
      tooltip: {
        trigger: 'axis',
        formatter: (params: Array<{ value: [number, number] }>) => {
          const p = params[0];
          if (!p) return '';
          const hrs = Math.floor(p.value[0]);
          const mins = Math.round((p.value[0] - hrs) * 60);
          return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')} — <b>${p.value[1]} U/hr</b>`;
        },
      },
      grid: { top: 14, right: 16, bottom: 26, left: 48 },
      xAxis: {
        type: 'value',
        min: 0,
        max: 24,
        interval: 6,
        axisLine: { lineStyle: { color: '#D8DEE6' } },
        axisLabel: {
          color: '#64707D',
          fontSize: 11,
          formatter: (v: number) =>
            v === 0 || v === 24 ? '12 AM' : v === 6 ? '6 AM' : v === 12 ? '12 PM' : '6 PM',
        },
        splitLine: { lineStyle: { color: '#EDF0F5' } },
      },
      yAxis: {
        type: 'value',
        min: 0,
        axisLabel: { color: '#64707D', fontSize: 11, formatter: '{value} U/h' },
        splitLine: { lineStyle: { color: '#EDF0F5' } },
      },
      series: [
        {
          name: 'Basal Rate',
          type: 'line',
          step: 'end',
          symbol: 'none',
          lineStyle: { color: '#3C90F1', width: 2 },
          areaStyle: { color: 'rgba(60, 144, 241, 0.14)' },
          data,
        },
      ],
    };
  }, [sortedBasal]);

  const uniqueDevices = useMemo(() => {
    const sorted = [...deviceStatus].sort((a, b) => {
      const ta = new Date(a.created_at).getTime();
      const tb = new Date(b.created_at).getTime();
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });
    const map = new Map<string, NightscoutDeviceStatus>();
    for (const ds of sorted) {
      const key = ds.device || ds._id || 'Unknown Device';
      if (!map.has(key)) map.set(key, ds);
    }
    return Array.from(map.values());
  }, [deviceStatus]);

  const primaryPumpDevice = useMemo(
    () => uniqueDevices.find((d) => Boolean(d.pump || d.loop || d.openaps)) || null,
    [uniqueDevices],
  );

  const otherDevices = useMemo(
    () =>
      primaryPumpDevice
        ? uniqueDevices.filter((d) => d !== primaryPumpDevice)
        : uniqueDevices,
    [uniqueDevices, primaryPumpDevice],
  );

  const showPumpCard = Boolean(active || primaryPumpDevice);

  const effectiveDeviceKey =
    !showPumpCard && selectedDeviceKey === 'pump-primary' && otherDevices.length > 0
      ? otherDevices[0].device || otherDevices[0]._id
      : selectedDeviceKey;

  const selectedOtherDevice = useMemo(
    () => otherDevices.find((d) => (d.device || d._id) === effectiveDeviceKey) || null,
    [otherDevices, effectiveDeviceKey],
  );

  const isViewingPump =
    showPumpCard && (effectiveDeviceKey === 'pump-primary' || !selectedOtherDevice);
  const pumpIob = primaryPumpDevice?.loop?.iob?.iob ?? primaryPumpDevice?.openaps?.iob?.iob;
  const pumpCob = primaryPumpDevice?.loop?.cob?.cob ?? primaryPumpDevice?.openaps?.suggested?.COB;

  const hasAnyData = Boolean(active) || uniqueDevices.length > 0;

  if (!hasAnyData) {
    return (
      <div className="bg-white rounded-[6px] border border-[#E2E6EC] p-8 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#F5F6FA] text-[#64707D]">
          <Cpu className="w-6 h-6" />
        </div>
        <h2 className="text-base font-bold text-[#161C22]">No Devices Connected</h2>
        <p className="mt-1 text-sm text-[#64707D]">
          No Nightscout profile configuration found.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      {/* Left Sidebar (Glooko DevicesPresenter_sidebar: max-width 300px) */}
      <aside className="w-full lg:w-[300px] lg:shrink-0 space-y-4">
        {/* Primary Insulin Pump / Therapy Profile Card */}
        {showPumpCard && (
          <section className="bg-white rounded-[6px] border border-[#E2E6EC] p-4">
            <h2 className="text-[16px] font-semibold leading-[21px] text-[#161C22] mb-2.5">
              Insulin Pump
            </h2>
            <button
              type="button"
              onClick={() => setSelectedDeviceKey('pump-primary')}
              className={`w-full text-left grid grid-cols-[52px_1fr] gap-3.5 items-start rounded-[8px] p-3.5 transition-colors cursor-pointer ${
                isViewingPump
                  ? 'border-2 border-[#3C90F1] bg-[#FAFBFD]'
                  : 'border border-[#E2E6EC] bg-white hover:border-[#3C90F1]'
              }`}
            >
              <div className="w-[52px] h-[52px] rounded bg-[#EEF5FE] flex items-center justify-center text-[#3C90F1]">
                <Activity className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[#161C22] truncate">
                  {primaryPumpDevice?.device || 'Nightscout Pump'}
                </div>
                <div className="text-[12px] text-[#64707D] mt-0.5 truncate">
                  {active ? `Profile: ${effectiveName}` : 'No active profile'}
                </div>
                <div className="text-[11px] text-[#64707D] mt-1.5 flex items-center gap-1">
                  <Clock className="w-3 h-3 shrink-0" />
                  <span className="truncate">
                    Last sync:{' '}
                    {formatSyncTimestamp(
                      primaryPumpDevice?.created_at ||
                        latestProfile?.created_at ||
                        latestProfile?.startDate,
                    )}
                  </span>
                </div>
                {(typeof primaryPumpDevice?.pump?.reservoir === 'number' ||
                  typeof primaryPumpDevice?.uploader?.battery === 'number') && (
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                    {typeof primaryPumpDevice?.pump?.reservoir === 'number' && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#F5F6FA] px-1.5 py-0.5 text-[#161C22] tabular-nums">
                        <Droplets className="w-3 h-3 text-[#3C90F1]" />
                        {primaryPumpDevice.pump.reservoir} U
                      </span>
                    )}
                    {typeof primaryPumpDevice?.uploader?.battery === 'number' && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#F5F6FA] px-1.5 py-0.5 text-[#161C22] tabular-nums">
                        <Battery className="w-3 h-3 text-[#58C496]" />
                        {primaryPumpDevice.uploader.battery}%
                      </span>
                    )}
                  </div>
                )}
              </div>
            </button>
          </section>
        )}

        {/* Connected Uploaders / CGM Devices */}
        {otherDevices.length > 0 && (
          <section className="bg-white rounded-[6px] border border-[#E2E6EC] p-4">
            <h2 className="text-[16px] font-semibold leading-[21px] text-[#161C22] mb-2.5">
              Connected Devices
            </h2>
            <div className="space-y-2">
              {otherDevices.map((d, idx) => {
                const key = d.device || d._id;
                const isSelected = !isViewingPump && effectiveDeviceKey === key;
                return (
                  <button
                    key={d._id || d.device || idx}
                    type="button"
                    onClick={() => setSelectedDeviceKey(key)}
                    className={`w-full text-left grid grid-cols-[52px_1fr] gap-3.5 items-start rounded-[8px] p-3.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-2 border-[#3C90F1] bg-[#FAFBFD]'
                        : 'border border-[#E2E6EC] bg-white hover:border-[#3C90F1]'
                    }`}
                  >
                    <div className="w-[52px] h-[52px] rounded bg-[#F5F6FA] flex items-center justify-center text-[#64707D]">
                      <Radio className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-[#161C22] truncate">
                        {d.device || 'Nightscout Uploader'}
                      </div>
                      <div className="text-[11px] text-[#64707D] mt-1 flex items-center gap-1">
                        <Clock className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          Last sync: {formatSyncTimestamp(d.created_at)}
                        </span>
                      </div>
                      {typeof d.uploader?.battery === 'number' && (
                        <div className="mt-1.5 text-[11px] text-[#64707D] tabular-nums">
                          Battery: <span className="font-semibold text-[#161C22]">{d.uploader.battery}%</span>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </aside>

      {/* Right Main Detail Pane (Glooko DevicesPresenter_main) */}
      <div className="flex-1 min-w-0 w-full bg-white rounded-[6px] border border-[#E2E6EC] p-6">
        {isViewingPump ? (
          <>
            {/* Glooko Device Header */}
            <div className="border-b border-[#E2E6EC] pb-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded bg-[#EEF5FE] flex items-center justify-center text-[#3C90F1] shrink-0">
                    <Activity className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-[12px] text-[#64707D] m-0">sweeto · Nightscout</p>
                    <h3 className="text-[18px] font-bold text-[#161C22] leading-tight">
                      {primaryPumpDevice?.device || 'Nightscout Pump Profile'}
                    </h3>
                  </div>
                </div>
                {active && (
                  <div className="text-xs text-[#64707D] flex items-center gap-2">
                    <span className="inline-flex items-center rounded-full bg-[#E8F7F0] px-2.5 py-0.5 text-[11px] font-semibold text-[#026E4F]">
                      Active
                    </span>
                    <span className="font-medium text-[#161C22]">{active.timezone || 'UTC'}</span>
                  </div>
                )}
              </div>

              {/* Glooko Data Selector Row: Segmented Toggle + Profile Dropdown */}
              <div className="pt-5 flex flex-wrap items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="Pump configuration sections"
                  className="inline-flex rounded-[4px] border border-[#BFC6D1] overflow-hidden"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'pump'}
                    onClick={() => setActiveTab('pump')}
                    className={`px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'pump'
                        ? 'bg-[#3C90F1] text-white'
                        : 'bg-white text-[#161C22] hover:bg-[#F5F6FA]'
                    }`}
                  >
                    Pump Profiles
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'settings'}
                    onClick={() => setActiveTab('settings')}
                    className={`px-4 py-1.5 text-xs font-semibold border-l border-[#BFC6D1] transition-colors cursor-pointer ${
                      activeTab === 'settings'
                        ? 'bg-[#3C90F1] text-white'
                        : 'bg-white text-[#161C22] hover:bg-[#F5F6FA]'
                    }`}
                  >
                    Device Settings
                  </button>
                </div>

                {active && (
                  <div className="flex items-center gap-2 text-xs text-[#64707D]">
                    <span className="font-medium">Profile:</span>
                    {profileNames.length > 1 ? (
                      <select
                        aria-label="Select Nightscout profile"
                        value={effectiveName}
                        onChange={(e) => setSelectedName(e.target.value)}
                        className="rounded border border-[#BFC6D1] bg-white px-3 py-1.5 text-xs font-semibold text-[#161C22] cursor-pointer"
                      >
                        {profileNames.map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="font-semibold text-[#161C22]">{effectiveName}</span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Main Body */}
            <div className="pt-6">
              {!active ? (
                <div className="py-8 text-center text-sm text-[#64707D]">
                  No Nightscout profile configuration found.
                </div>
              ) : activeTab === 'pump' ? (
                <div>
                  {/* Basal Rate Schedule (Glooko 50/50 ProfileSegment split) */}
                  <section className="pb-6 mb-6 border-b border-[#E2E6EE]">
                    <div className="flex items-baseline gap-2 mb-4">
                      <h4 className="text-[16px] font-semibold text-[#161C22]">
                        Basal Rate Schedule
                      </h4>
                      <span className="text-xs font-semibold text-[#026E4F]">
                        {effectiveName} (Active)
                      </span>
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
                      {/* Left 50%: Basal Rate Rows + Total Daily Basal */}
                      <div className="text-[13px]">
                        <div className="flex justify-between pb-2 mb-2 border-b border-[#E2E6EE] text-[11px] font-semibold uppercase tracking-wide text-[#64707D]">
                          <span>Time Segment</span>
                          <span>Basal Rate</span>
                        </div>
                        <div className="space-y-1.5">
                          {sortedBasal.map((b, idx) => {
                            const nextSec =
                              idx + 1 < sortedBasal.length
                                ? getTimeAsSeconds(sortedBasal[idx + 1])
                                : 86400;
                            return (
                              <div
                                key={`${b.time}-${idx}`}
                                className="flex justify-between items-center py-0.5 tabular-nums"
                              >
                                <span className="font-semibold text-[#161C22]">
                                  {b.time}
                                  <span className="font-normal text-[#64707D] ml-2 text-xs">
                                    – {formatSegmentEnd(nextSec)}
                                  </span>
                                </span>
                                <span className="text-[#161C22] font-medium">
                                  {b.value} U/hr
                                </span>
                              </div>
                            );
                          })}
                        </div>
                        <div className="flex justify-between items-center border-t border-[#E2E6EC] pt-2.5 mt-3 font-bold text-[#161C22] tabular-nums">
                          <span>Total Daily Basal</span>
                          <span>{totalDailyBasal} U/day</span>
                        </div>
                      </div>

                      {/* Right 50%: Basal Step Chart */}
                      <div>
                        {basalOption && (
                          <ReactECharts
                            option={basalOption}
                            style={{ height: '210px', width: '100%' }}
                          />
                        )}
                      </div>
                    </div>
                  </section>

                  {/* Active Insulin Time & Key Profile Metadata Strip */}
                  <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 pb-6 mb-6 border-b border-[#E2E6EE]">
                    <div className="rounded border border-[#EDF0F5] bg-[#FAFBFD] p-3">
                      <div className="text-[11px] font-semibold text-[#64707D] uppercase">
                        Active Insulin Time
                      </div>
                      <div className="text-sm font-bold text-[#161C22] mt-1 tabular-nums">
                        {diaDisplay}
                      </div>
                    </div>
                    <div className="rounded border border-[#EDF0F5] bg-[#FAFBFD] p-3">
                      <div className="text-[11px] font-semibold text-[#64707D] uppercase">
                        Basal Segments
                      </div>
                      <div className="text-sm font-bold text-[#161C22] mt-1 tabular-nums">
                        {sortedBasal.length}
                      </div>
                    </div>
                    <div className="rounded border border-[#EDF0F5] bg-[#FAFBFD] p-3">
                      <div className="text-[11px] font-semibold text-[#64707D] uppercase">
                        Profile Units
                      </div>
                      <div className="text-sm font-bold text-[#161C22] mt-1">
                        {displayUnits}
                      </div>
                    </div>
                    <div className="rounded border border-[#EDF0F5] bg-[#FAFBFD] p-3">
                      <div className="text-[11px] font-semibold text-[#64707D] uppercase">
                        Updated
                      </div>
                      <div className="text-xs font-semibold text-[#161C22] mt-1 truncate">
                        {formatSyncTimestamp(
                          latestProfile?.startDate || latestProfile?.created_at,
                        )}
                      </div>
                    </div>
                  </section>

                  {/* I:C Ratio, Correction Factor (ISF), and BG Targets Tables */}
                  <section className="grid grid-cols-1 md:grid-cols-3 gap-6 text-[13px]">
                    {/* I:C Ratio */}
                    <div>
                      <h4 className="text-[15px] font-semibold text-[#161C22] pb-2 mb-2 border-b border-[#E2E6EE]">
                        I:C Ratio
                      </h4>
                      <div className="divide-y divide-[#EDF0F5]">
                        {sortedCarbratio.map((c, idx) => (
                          <div
                            key={`${c.time}-${idx}`}
                            className="flex justify-between py-2 tabular-nums"
                          >
                            <span className="font-semibold text-[#161C22]">{c.time}</span>
                            <span className="text-[#161C22]">1 U : {c.value} g</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Correction Factor (ISF) */}
                    <div>
                      <h4 className="text-[15px] font-semibold text-[#161C22] pb-2 mb-2 border-b border-[#E2E6EE]">
                        Correction Factor (ISF)
                      </h4>
                      <div className="divide-y divide-[#EDF0F5]">
                        {sortedSens.map((s, idx) => (
                          <div
                            key={`${s.time}-${idx}`}
                            className="flex justify-between py-2 tabular-nums"
                          >
                            <span className="font-semibold text-[#161C22]">{s.time}</span>
                            <span className="text-[#161C22]">
                              {convertProfileGlucoseValue(s.value, profileUnit, displayUnits)}{' '}
                              {displayUnits}/U
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* BG Targets */}
                    <div>
                      <h4 className="text-[15px] font-semibold text-[#161C22] pb-2 mb-2 border-b border-[#E2E6EE]">
                        BG Targets ({displayUnits})
                      </h4>
                      <div className="divide-y divide-[#EDF0F5]">
                        {sortedTargetLow.map((tl, idx) => {
                          const th = sortedTargetHigh[idx];
                          const lowVal = convertProfileGlucoseValue(
                            tl.value,
                            profileUnit,
                            displayUnits,
                          );
                          const highVal = convertProfileGlucoseValue(
                            th?.value ?? tl.value,
                            profileUnit,
                            displayUnits,
                          );
                          return (
                            <div
                              key={`${tl.time}-${idx}`}
                              className="flex justify-between py-2 tabular-nums"
                            >
                              <span className="font-semibold text-[#161C22]">{tl.time}</span>
                              <span className="text-[#161C22]">
                                {lowVal} – {highVal}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </section>
                </div>
              ) : (
                /* Device Settings Tab (Glooko DeviceSettings_container key-value sections) */
                <div className="text-[14px]">
                  <section className="pb-5 mb-5 border-b border-[#E2E6EC]">
                    <h4 className="text-[16px] font-semibold leading-[18px] text-[#161C22] pb-4">
                      General Settings
                    </h4>
                    <div className="space-y-2.5 text-[13px]">
                      <div className="flex justify-between">
                        <span className="font-semibold text-[#161C22]">Active Profile</span>
                        <span className="text-[#161C22]">{effectiveName}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-semibold text-[#161C22]">
                          Active Insulin Time (DIA)
                        </span>
                        <span className="text-[#161C22] tabular-nums">{diaDisplay}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-semibold text-[#161C22]">Total Daily Basal</span>
                        <span className="text-[#161C22] tabular-nums">
                          {totalDailyBasal} U/day
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-semibold text-[#161C22]">Glucose Units</span>
                        <span className="text-[#161C22]">{displayUnits}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-semibold text-[#161C22]">Timezone</span>
                        <span className="text-[#161C22]">{active.timezone || 'UTC'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-semibold text-[#161C22]">Profile Updated</span>
                        <span className="text-[#161C22]">
                          {formatSyncTimestamp(
                            latestProfile?.startDate || latestProfile?.created_at,
                          )}
                        </span>
                      </div>
                    </div>
                  </section>

                  {primaryPumpDevice && (
                    <section>
                      <h4 className="text-[16px] font-semibold leading-[18px] text-[#161C22] pb-4">
                        Pump & Loop Status
                      </h4>
                      <div className="space-y-2.5 text-[13px]">
                        <div className="flex justify-between">
                          <span className="font-semibold text-[#161C22]">Device</span>
                          <span className="text-[#161C22]">
                            {primaryPumpDevice.device || 'Nightscout Pump'}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-semibold text-[#161C22]">Last Sync</span>
                          <span className="text-[#161C22]">
                            {formatSyncTimestamp(primaryPumpDevice.created_at)}
                          </span>
                        </div>
                        {primaryPumpDevice.pump?.status?.status && (
                          <div className="flex justify-between">
                            <span className="font-semibold text-[#161C22]">Pump Status</span>
                            <span className="text-[#161C22] capitalize">
                              {primaryPumpDevice.pump.status.status}
                            </span>
                          </div>
                        )}
                        {typeof primaryPumpDevice.pump?.reservoir === 'number' && (
                          <div className="flex justify-between">
                            <span className="font-semibold text-[#161C22]">Pump Reservoir</span>
                            <span className="text-[#161C22] tabular-nums">
                              {primaryPumpDevice.pump.reservoir} U
                            </span>
                          </div>
                        )}
                        {typeof primaryPumpDevice.pump?.battery?.percent === 'number' && (
                          <div className="flex justify-between">
                            <span className="font-semibold text-[#161C22]">Pump Battery</span>
                            <span className="text-[#161C22] tabular-nums">
                              {primaryPumpDevice.pump.battery.percent}%
                            </span>
                          </div>
                        )}
                        {typeof primaryPumpDevice.uploader?.battery === 'number' && (
                          <div className="flex justify-between">
                            <span className="font-semibold text-[#161C22]">Uploader Battery</span>
                            <span className="text-[#161C22] tabular-nums">
                              {primaryPumpDevice.uploader.battery}%
                            </span>
                          </div>
                        )}
                        {primaryPumpDevice.loop?.version && (
                          <div className="flex justify-between">
                            <span className="font-semibold text-[#161C22]">Loop Version</span>
                            <span className="text-[#161C22] tabular-nums">
                              {primaryPumpDevice.loop.version}
                            </span>
                          </div>
                        )}
                        {typeof pumpIob === 'number' && (
                          <div className="flex justify-between">
                            <span className="font-semibold text-[#161C22]">
                              Insulin on Board (IOB)
                            </span>
                            <span className="text-[#161C22] tabular-nums">{pumpIob} U</span>
                          </div>
                        )}
                        {typeof pumpCob === 'number' && (
                          <div className="flex justify-between">
                            <span className="font-semibold text-[#161C22]">
                              Carbs on Board (COB)
                            </span>
                            <span className="text-[#161C22] tabular-nums">{pumpCob} g</span>
                          </div>
                        )}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          </>
        ) : (
          /* Secondary Connected Device Detail View */
          selectedOtherDevice && (
            <div>
              <div className="border-b border-[#E2E6EC] pb-5">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded bg-[#F5F6FA] flex items-center justify-center text-[#64707D] shrink-0">
                    <Radio className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-[12px] text-[#64707D] m-0">Nightscout Connected Device</p>
                    <h3 className="text-[18px] font-bold text-[#161C22] leading-tight">
                      {selectedOtherDevice.device || 'Nightscout Uploader'}
                    </h3>
                  </div>
                </div>
                <div className="pt-5">
                  <span className="text-[18px] font-bold text-[#161C22]">Device Settings</span>
                </div>
              </div>

              <div className="pt-6 space-y-2.5 text-[13px]">
                <div className="flex justify-between">
                  <span className="font-semibold text-[#161C22]">Device Name</span>
                  <span className="text-[#161C22]">
                    {selectedOtherDevice.device || 'Nightscout Uploader'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-[#161C22]">Last Sync</span>
                  <span className="text-[#161C22]">
                    {formatSyncTimestamp(selectedOtherDevice.created_at)}
                  </span>
                </div>
                {typeof selectedOtherDevice.uploader?.battery === 'number' && (
                  <div className="flex justify-between">
                    <span className="font-semibold text-[#161C22]">Uploader Battery</span>
                    <span className="text-[#161C22] tabular-nums">
                      {selectedOtherDevice.uploader.battery}%
                    </span>
                  </div>
                )}
                {typeof selectedOtherDevice.pump?.reservoir === 'number' && (
                  <div className="flex justify-between">
                    <span className="font-semibold text-[#161C22]">Pump Reservoir</span>
                    <span className="text-[#161C22] tabular-nums">
                      {selectedOtherDevice.pump.reservoir} U
                    </span>
                  </div>
                )}
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
};
