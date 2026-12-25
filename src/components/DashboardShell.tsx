import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  LogOut,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { format, subDays, addDays, differenceInCalendarDays, startOfDay, endOfDay } from 'date-fns';
import { GlucoseUnit, getTreatmentTimestamp } from '../utils/nightscout';
import type {
  NightscoutClient,
  NightscoutDeviceStatus,
  NightscoutEntry,
  NightscoutProfile,
  NightscoutStatus,
  NightscoutTreatment,
} from '../utils/nightscout';
import { normalizeTreatmentGlucoseMgdl } from '../utils/metrics';
import type { AppSettings, DateRangePreset, NavTab, ReadingSource } from '../types/settings';
import { DEFAULT_APP_SETTINGS } from '../types/settings';
import { SummaryView } from './SummaryView';
import { GraphsView } from './GraphsView';
import { LogbookView } from './LogbookView';
import { HistoryView } from './HistoryView';
import { InsightsView } from './InsightsView';
import { DevicesView } from './DevicesView';
import { SettingsModal } from './SettingsModal';
import { CreateReportModal } from './CreateReportModal';
import { buildEntriesCsv, buildTreatmentsCsv, downloadCsvFile } from '../utils/csvExport';

interface DashboardShellProps {
  client: NightscoutClient;
  initialUnits: GlucoseUnit;
  onUnitsChange?: (units: GlucoseUnit) => void;
  onDisconnect: () => void;
}

const NAV_TABS: { id: NavTab; label: string }[] = [
  { id: 'summary', label: 'Summary' },
  { id: 'graphs', label: 'Graphs' },
  { id: 'logbook', label: 'Logbook' },
  { id: 'history', label: 'History' },
  { id: 'insights', label: 'Insights' },
  { id: 'devices', label: 'Devices' },
];

const PRESET_DAYS: Record<Exclude<DateRangePreset, 'custom'>, number> = {
  '1w': 7,
  '2w': 14,
  '30d': 30,
  '90d': 90,
};

function getInitials(name: string): string {
  const parts = name
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'NS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export const DashboardShell: React.FC<DashboardShellProps> = ({
  client,
  initialUnits,
  onUnitsChange,
  onDisconnect,
}) => {
  const [activeTab, setActiveTab] = useState<NavTab>('summary');
  const [preset, setPreset] = useState<DateRangePreset>('2w');
  const [todayEnd] = useState<Date>(() => endOfDay(new Date()));
  const [endDate, setEndDate] = useState<Date>(() => todayEnd);
  const [startDate, setStartDate] = useState<Date>(() => startOfDay(subDays(todayEnd, 13)));
  const [readingSource, setReadingSource] = useState<ReadingSource>('cgm');

  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_APP_SETTINGS,
    units: initialUnits,
  }));

  const [entries, setEntries] = useState<NightscoutEntry[]>([]);
  const [treatments, setTreatments] = useState<NightscoutTreatment[]>([]);
  const [profiles, setProfiles] = useState<NightscoutProfile[]>([]);
  const [status, setStatus] = useState<NightscoutStatus | null>(null);
  const [deviceStatus, setDeviceStatus] = useState<NightscoutDeviceStatus[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [treatmentsWarning, setTreatmentsWarning] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const rangeDays = useMemo(
    () => Math.max(1, differenceInCalendarDays(endDate, startDate) + 1),
    [startDate, endDate],
  );

  const triggerRefresh = useCallback(() => {
    setLoading(true);
    setError(null);
    setRefreshTick((t) => t + 1);
  }, []);

  const updateUnits = useCallback(
    (nextUnits: GlucoseUnit) => {
      setSettings((s) => ({ ...s, units: nextUnits }));
      onUnitsChange?.(nextUnits);
    },
    [onUnitsChange],
  );

  // Static endpoints (profile, status, deviceStatus) — only re-fetched on client change or manual refresh
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      client.fetchProfile().catch(() => []),
      client.fetchStatus(),
      client.fetchDeviceStatus(20),
    ])
      .then(([fetchedProfiles, fetchedStatus, fetchedDevices]) => {
        if (cancelled) return;
        setProfiles(Array.isArray(fetchedProfiles) ? fetchedProfiles : []);
        setStatus(fetchedStatus);
        setDeviceStatus(fetchedDevices);
      })
      .catch(() => {
        // Non-fatal; entries/treatments fetch handles main connection error state
      });
    return () => {
      cancelled = true;
    };
  }, [client, refreshTick]);

  // Date-scoped endpoints (entries primary, treatments degrades gracefully if token lacks permission or times out)
  useEffect(() => {
    let cancelled = false;
    const entriesPromise = client.fetchEntries(startDate, endDate);
    const treatmentsPromise = client
      .fetchTreatments(startDate, endDate)
      .then((data) => ({ ok: true as const, data }))
      .catch((err: unknown) => ({
        ok: false as const,
        message: err instanceof Error ? err.message : 'Unable to load treatments',
      }));

    Promise.all([entriesPromise, treatmentsPromise])
      .then(([fetchedEntries, treatmentResult]) => {
        if (cancelled) return;
        setEntries(fetchedEntries);
        setError(null);
        if ('data' in treatmentResult) {
          setTreatments(treatmentResult.data);
          setTreatmentsWarning(null);
        } else {
          setTreatments([]);
          setTreatmentsWarning(
            `Treatments could not be loaded (${treatmentResult.message}). Showing glucose data only.`,
          );
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load Nightscout data');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, startDate, endDate, refreshTick]);

  const activeProfileObj = useMemo(() => {
    if (!profiles.length) return null;
    const latest = profiles[0];
    return latest.store?.[latest.defaultProfile] || Object.values(latest.store || {})[0] || null;
  }, [profiles]);

  const activeProfileName = profiles[0]?.defaultProfile || '';

  const siteDisplayName = useMemo(() => {
    if (settings.patient.displayName.trim()) return settings.patient.displayName.trim();
    if (status?.settings?.customTitle) return status.settings.customTitle;
    if (client.isNurseMode()) return 'Nightscout Patient (Nurse Mode)';
    try {
      return new URL(client.getBaseUrl()).hostname;
    } catch {
      return 'Nightscout Patient';
    }
  }, [settings.patient.displayName, status, client]);

  const handlePresetChange = (next: DateRangePreset) => {
    setPreset(next);
    if (next !== 'custom') {
      const days = PRESET_DAYS[next];
      const nextEnd = endOfDay(new Date());
      setLoading(true);
      setError(null);
      setEndDate(nextEnd);
      setStartDate(startOfDay(subDays(nextEnd, days - 1)));
    }
  };

  const isAtToday = endDate.getTime() >= todayEnd.getTime();

  const handleShiftRange = (direction: -1 | 1) => {
    if (direction === 1 && isAtToday) return;
    const delta = rangeDays * direction;
    const nextStart = startOfDay(addDays(startDate, delta));
    const nextEnd = endOfDay(addDays(endDate, delta));
    const todayEnd = endOfDay(new Date());
    setLoading(true);
    setError(null);
    if (direction === 1 && nextEnd > todayEnd) {
      setEndDate(todayEnd);
      setStartDate(startOfDay(subDays(todayEnd, rangeDays - 1)));
    } else {
      setStartDate(nextStart);
      setEndDate(nextEnd);
    }
  };

  const presetLabel =
    preset === '1w'
      ? '1 Week'
      : preset === '2w'
        ? '2 Weeks'
        : preset === '30d'
          ? '30 Days'
          : preset === '90d'
            ? '90 Days'
            : 'Custom Range';

  // Filter entries if user switches to BG (meter) vs CGM — convert mmol/L BG treatments to mg/dL
  const siteUnits = status?.settings?.units;
  const filteredEntries = useMemo(() => {
    if (readingSource === 'cgm') return entries;
    const bgTreatments: NightscoutEntry[] = treatments
      .filter((t) => typeof t.glucose === 'number' && Number.isFinite(t.glucose) && t.glucose > 0)
      .map((t) => ({
        _id: t._id,
        date: getTreatmentTimestamp(t),
        sgv: normalizeTreatmentGlucoseMgdl(t.glucose as number, t.units, siteUnits),
        type: 'mbg',
      }))
      .filter((e) => Number.isFinite(e.date));
    return bgTreatments;
  }, [entries, treatments, readingSource, siteUnits]);

  return (
    <div className="min-h-screen bg-[#F5F6FA] text-[#161C22] flex flex-col">
      {/* 1. Top Brand Banner (72px, #3C90F1) */}
      <header className="h-[72px] bg-[#3C90F1] px-6 shrink-0">
        <div className="max-w-[1160px] h-full mx-auto flex items-center justify-between">
          <button
            type="button"
            onClick={() => setActiveTab('summary')}
            className="sweeto-wordmark text-white text-[32px] leading-none cursor-pointer select-none"
          >
            sweeto
          </button>

          {/* User Avatar & Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="flex items-center gap-1.5 text-white cursor-pointer"
              aria-label="Account menu"
            >
              <span className="w-9 h-9 rounded-full bg-white text-[#3C90F1] font-bold text-sm flex items-center justify-center shadow-xs">
                {getInitials(siteDisplayName)}
              </span>
              <ChevronDown className="h-4 w-4 text-white/90" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-white rounded-md border border-[#E2E6EC] shadow-lg py-1.5 z-40 text-sm">
                <div className="px-3.5 py-2 border-b border-[#EDF0F5]">
                  <div className="font-bold text-[#161C22] truncate">{siteDisplayName}</div>
                  <div className="text-xs text-[#64707D]">
                    {client.isNurseMode() ? 'Nurse Access Mode' : 'Direct Nightscout'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    updateUnits(
                      settings.units === GlucoseUnit.MMOL ? GlucoseUnit.MGDL : GlucoseUnit.MMOL,
                    );
                    setMenuOpen(false);
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-[#F5F6FA] text-[#161C22] cursor-pointer"
                >
                  Switch to {settings.units === GlucoseUnit.MMOL ? 'mg/dL' : 'mmol/L'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onDisconnect();
                  }}
                  className="w-full text-left px-3.5 py-2 hover:bg-[#FFF5F5] text-[#D44042] flex items-center gap-2 cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  Disconnect
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* 2. White Sub-Navigation Bar (64px) */}
      <nav
        aria-label="Primary navigation"
        className="h-[64px] bg-white border-b border-[#E4E4E4] px-6 shrink-0"
      >
        <div className="max-w-[1160px] h-full mx-auto flex items-center gap-7 overflow-x-auto">
          {NAV_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative h-full flex items-center text-[14px] whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'text-[#3C90F1] font-bold'
                    : 'text-[#64707D] hover:text-[#161C22] font-normal'
                }`}
              >
                {tab.label}
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#3C90F1]" />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1160px] w-full mx-auto px-6 py-5 space-y-4">
        {/* 3. Patient / Nightscout Profile Header Card */}
        <section className="bg-white rounded-md border border-[#E2E6EC] px-6 py-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[24px] font-bold text-[#161C22] leading-tight">
                {siteDisplayName}
              </h1>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                title="Data & Display Settings"
                className="text-[#9BA5B1] hover:text-[#3C90F1] cursor-pointer p-1"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64707D]">
              {settings.patient.dob && (
                <span>
                  <strong className="text-[#161C22]">DOB</strong> {settings.patient.dob}
                </span>
              )}
              {settings.patient.diabetesType && (
                <span>
                  <strong className="text-[#161C22]">Diabetes</strong>{' '}
                  {settings.patient.diabetesType}
                </span>
              )}
              {activeProfileName && (
                <span>
                  <strong className="text-[#161C22]">Profile</strong> {activeProfileName}
                </span>
              )}
              {deviceStatus[0]?.device && (
                <span>
                  <strong className="text-[#161C22]">Source</strong> {deviceStatus[0].device}
                </span>
              )}
            </div>
          </div>

          {/* Right Icon Action Buttons (matching Glooko header actions) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setReportOpen(true)}
              title="Create Report for Print (PDF)"
              className="w-9 h-9 rounded border border-[#E2E6EC] bg-white hover:bg-[#F5F6FA] text-[#64707D] hover:text-[#3C90F1] flex items-center justify-center cursor-pointer transition-colors"
            >
              <FileText className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const stamp = `${format(startDate, 'yyyyMMdd')}-${format(endDate, 'yyyyMMdd')}`;
                downloadCsvFile(
                  `sweeto-glucose-${stamp}.csv`,
                  buildEntriesCsv(filteredEntries, settings.units),
                );
                if (treatments.length > 0) {
                  downloadCsvFile(
                    `sweeto-treatments-${stamp}.csv`,
                    buildTreatmentsCsv(treatments),
                  );
                }
              }}
              title="Export CSV"
              className="w-9 h-9 rounded border border-[#E2E6EC] bg-white hover:bg-[#F5F6FA] text-[#64707D] hover:text-[#3C90F1] flex items-center justify-center cursor-pointer transition-colors"
            >
              <Download className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={triggerRefresh}
              title="Refresh Nightscout Data"
              className="w-9 h-9 rounded border border-[#E2E6EC] bg-white hover:bg-[#F5F6FA] text-[#64707D] hover:text-[#3C90F1] flex items-center justify-center cursor-pointer transition-colors"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onDisconnect}
              title="Disconnect"
              className="w-9 h-9 rounded border border-[#E2E6EC] bg-white hover:bg-[#FFF5F5] text-[#64707D] hover:text-[#D44042] flex items-center justify-center cursor-pointer transition-colors"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </section>

        {/* 4. Controller Bar (Time Range + Date Picker + Readings & Units Toggle) */}
        <section className="bg-white rounded-md border border-[#E2E6EC] px-5 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-medium text-[#64707D]">Time:</span>
            <select
              aria-label="Time frame preset"
              value={preset}
              onChange={(e) => handlePresetChange(e.target.value as DateRangePreset)}
              className="rounded border border-[#BFC6D1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#161C22] focus:border-[#3C90F1] focus:outline-none cursor-pointer"
            >
              <option value="1w">1 Week</option>
              <option value="2w">2 Weeks</option>
              <option value="30d">30 Days</option>
              <option value="90d">90 Days</option>
              <option value="custom">Custom Range</option>
            </select>

            <div className="flex items-center gap-1.5 rounded border border-[#BFC6D1] px-2.5 py-1 bg-white text-xs text-[#161C22]">
              <Calendar className="h-3.5 w-3.5 text-[#64707D]" />
              <input
                type="date"
                aria-label="Start date"
                value={format(startDate, 'yyyy-MM-dd')}
                max={format(endDate, 'yyyy-MM-dd')}
                onChange={(e) => {
                  if (!e.target.value) return;
                  const parsed = startOfDay(new Date(`${e.target.value}T00:00:00`));
                  if (Number.isNaN(parsed.getTime())) return;
                  setPreset('custom');
                  setLoading(true);
                  setError(null);
                  if (parsed > endDate) {
                    setStartDate(parsed);
                    setEndDate(endOfDay(parsed));
                  } else {
                    setStartDate(parsed);
                  }
                }}
                className="bg-transparent text-xs focus:outline-none cursor-pointer"
              />
              <span className="text-[#64707D]">-</span>
              <input
                type="date"
                aria-label="End date"
                value={format(endDate, 'yyyy-MM-dd')}
                min={format(startDate, 'yyyy-MM-dd')}
                max={format(todayEnd, 'yyyy-MM-dd')}
                onChange={(e) => {
                  if (!e.target.value) return;
                  const parsed = endOfDay(new Date(`${e.target.value}T00:00:00`));
                  if (Number.isNaN(parsed.getTime())) return;
                  setPreset('custom');
                  setLoading(true);
                  setError(null);
                  if (parsed < startDate) {
                    setStartDate(startOfDay(parsed));
                    setEndDate(parsed);
                  } else {
                    setEndDate(parsed);
                  }
                }}
                className="bg-transparent text-xs focus:outline-none cursor-pointer"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {/* Readings Toggle (BG | CGM) */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-[#64707D]">Readings:</span>
              <div className="inline-flex rounded border border-[#BFC6D1] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setReadingSource('bg')}
                  className={`px-3 py-1 text-xs font-bold cursor-pointer transition-colors ${
                    readingSource === 'bg'
                      ? 'bg-[#3C90F1] text-white'
                      : 'bg-white text-[#64707D] hover:text-[#161C22]'
                  }`}
                >
                  BG
                </button>
                <button
                  type="button"
                  onClick={() => setReadingSource('cgm')}
                  className={`px-3 py-1 text-xs font-bold cursor-pointer border-l border-[#BFC6D1] transition-colors ${
                    readingSource === 'cgm'
                      ? 'bg-[#3C90F1] text-white'
                      : 'bg-white text-[#64707D] hover:text-[#161C22]'
                  }`}
                >
                  CGM
                </button>
              </div>
            </div>

            {/* Units Toggle (mmol/L | mg/dL) */}
            <div className="inline-flex rounded border border-[#BFC6D1] overflow-hidden">
              <button
                type="button"
                onClick={() => updateUnits(GlucoseUnit.MMOL)}
                className={`px-2.5 py-1 text-xs font-bold cursor-pointer transition-colors ${
                  settings.units === GlucoseUnit.MMOL
                    ? 'bg-[#3C90F1] text-white'
                    : 'bg-white text-[#64707D] hover:text-[#161C22]'
                }`}
              >
                mmol/L
              </button>
              <button
                type="button"
                onClick={() => updateUnits(GlucoseUnit.MGDL)}
                className={`px-2.5 py-1 text-xs font-bold cursor-pointer border-l border-[#BFC6D1] transition-colors ${
                  settings.units === GlucoseUnit.MGDL
                    ? 'bg-[#3C90F1] text-white'
                    : 'bg-white text-[#64707D] hover:text-[#161C22]'
                }`}
              >
                mg/dL
              </button>
            </div>
          </div>
        </section>

        {/* Date Range Navigation Strip */}
        <div className="flex items-center gap-3 text-sm">
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleShiftRange(-1)}
              aria-label="Previous date range"
              className="w-7 h-7 rounded border border-[#E2E6EC] bg-white hover:bg-[#F5F6FA] text-[#64707D] flex items-center justify-center cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={isAtToday}
              onClick={() => handleShiftRange(1)}
              aria-label="Next date range"
              className="w-7 h-7 rounded border border-[#E2E6EC] bg-white hover:bg-[#F5F6FA] disabled:opacity-40 disabled:cursor-not-allowed text-[#64707D] flex items-center justify-center cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <span className="font-bold text-[#161C22]">
            {format(startDate, 'EEE, MMM do')} – {format(endDate, 'EEE, MMM do, yyyy')}
          </span>
          <span className="text-xs text-[#64707D]">{presetLabel}</span>
        </div>

        {/* Error Banner */}
        {error && (
          <div
            role="alert"
            className="bg-[#FFF5F5] border border-[#F0716F]/50 text-[#8F0F1C] rounded-md px-4 py-3 text-sm"
          >
            {error}
          </div>
        )}

        {/* Non-blocking Treatments Warning */}
        {!error && treatmentsWarning && (
          <div
            role="status"
            className="bg-[#FFFBEB] border border-[#F6C84C]/70 text-[#997100] rounded-md px-4 py-2.5 text-xs"
          >
            {treatmentsWarning}
          </div>
        )}

        {/* Active View Content */}
        {loading ? (
          <div className="bg-white rounded-md border border-[#E2E6EC] p-12 text-center text-sm text-[#64707D]">
            Loading Nightscout data…
          </div>
        ) : activeTab === 'summary' ? (
          <SummaryView
            entries={filteredEntries}
            treatments={treatments}
            activeProfile={activeProfileObj}
            units={settings.units}
            targets={settings.targets}
            rangeDays={rangeDays}
            readingSource={readingSource}
          />
        ) : activeTab === 'graphs' ? (
          <GraphsView
            entries={filteredEntries}
            treatments={treatments}
            units={settings.units}
            targets={settings.targets}
          />
        ) : activeTab === 'logbook' ? (
          <LogbookView
            entries={filteredEntries}
            treatments={treatments}
            units={settings.units}
            targets={settings.targets}
            timeBlocks={settings.timeBlocks}
          />
        ) : activeTab === 'history' ? (
          <HistoryView
            treatments={treatments}
            units={settings.units}
            siteUnits={siteUnits}
          />
        ) : activeTab === 'insights' ? (
          <InsightsView
            entries={filteredEntries}
            treatments={treatments}
            activeProfile={activeProfileObj}
            siteUnits={siteUnits}
            units={settings.units}
            targets={settings.targets}
            timeBlocks={settings.timeBlocks}
          />
        ) : (
          <DevicesView
            profiles={profiles}
            deviceStatus={deviceStatus}
            units={settings.units}
          />
        )}
      </main>

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onSave={(next) => {
            setSettings(next);
            onUnitsChange?.(next.units);
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {reportOpen && (
        <CreateReportModal
          patientName={siteDisplayName}
          dob={settings.patient.dob}
          diabetesType={settings.patient.diabetesType}
          startDate={startDate}
          endDate={endDate}
          rangeDays={rangeDays}
          entries={filteredEntries}
          treatments={treatments}
          activeProfile={activeProfileObj}
          units={settings.units}
          targets={settings.targets}
          timeBlocks={settings.timeBlocks}
          readingSource={readingSource}
          onClose={() => setReportOpen(false)}
        />
      )}
    </div>
  );
};
