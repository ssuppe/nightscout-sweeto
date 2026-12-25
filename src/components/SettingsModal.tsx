import React, { useState } from 'react';
import { Info, X } from 'lucide-react';
import { GlucoseUnit } from '../utils/nightscout';
import {
  DEFAULT_TARGET_RANGE,
  DEFAULT_TIME_BLOCKS,
  MGDL_PER_MMOL,
  formatGlucose,
} from '../utils/metrics';
import type { AppSettings } from '../types/settings';

const PUMP_BG_STORAGE_KEY = 'sweeto_pump_bg_include_in_stats';
const BEFORE_MEAL_MAX_STORAGE_KEY = 'sweeto_before_meal_max_mgdl';
const DEFAULT_BEFORE_MEAL_MAX_MGDL = 130;

export interface SettingsModalProps {
  settings: AppSettings;
  onSave: (next: AppSettings) => void;
  onClose: () => void;
}

function readStoredPumpBg(): boolean {
  try {
    const raw = window.localStorage.getItem(PUMP_BG_STORAGE_KEY);
    if (raw === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return true;
}

function readStoredBeforeMealMgdl(): number {
  try {
    const raw = window.localStorage.getItem(BEFORE_MEAL_MAX_STORAGE_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_BEFORE_MEAL_MAX_MGDL;
}

function formatForInput(mgdl: number, units: GlucoseUnit): string {
  return String(formatGlucose(mgdl, units));
}

function parseStrictInputToMgdl(raw: string, units: GlucoseUnit): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return null;
  return units === GlucoseUnit.MMOL ? Math.round(num * MGDL_PER_MMOL) : Math.round(num);
}

type TargetField = 'veryLow' | 'low' | 'beforeMeal' | 'high' | 'veryHigh';

const CLEAN_DIRTY_TARGETS: Record<TargetField, boolean> = {
  veryLow: false,
  low: false,
  beforeMeal: false,
  high: false,
  veryHigh: false,
};

function formatHourLabel(h: number): string {
  if (h === 0) return '12:00 AM';
  if (h < 12) return `${h}:00 AM`;
  if (h === 12) return '12:00 PM';
  return `${h - 12}:00 PM`;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<AppSettings>(() => ({
    ...settings,
    targets: { ...settings.targets },
    timeBlocks: { ...settings.timeBlocks },
    patient: { ...settings.patient },
  }));

  const [includePumpBg, setIncludePumpBg] = useState<boolean>(readStoredPumpBg);
  const [beforeMealMgdl, setBeforeMealMgdl] = useState<number>(readStoredBeforeMealMgdl);

  const [lowerStr, setLowerStr] = useState<string>(() =>
    formatForInput(settings.targets.low, settings.units),
  );
  const [beforeMealStr, setBeforeMealStr] = useState<string>(() =>
    formatForInput(readStoredBeforeMealMgdl(), settings.units),
  );
  const [afterMealStr, setAfterMealStr] = useState<string>(() =>
    formatForInput(settings.targets.high, settings.units),
  );
  const [veryLowStr, setVeryLowStr] = useState<string>(() =>
    formatForInput(settings.targets.veryLow, settings.units),
  );
  const [veryHighStr, setVeryHighStr] = useState<string>(() =>
    formatForInput(settings.targets.veryHigh, settings.units),
  );
  const [dirtyTargets, setDirtyTargets] = useState<Record<TargetField, boolean>>(
    CLEAN_DIRTY_TARGETS,
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleUnitChange = (nextUnit: GlucoseUnit) => {
    if (nextUnit === draft.units) return;
    const currentLow = dirtyTargets.low
      ? (parseStrictInputToMgdl(lowerStr, draft.units) ?? draft.targets.low)
      : draft.targets.low;
    const currentBefore = dirtyTargets.beforeMeal
      ? (parseStrictInputToMgdl(beforeMealStr, draft.units) ?? beforeMealMgdl)
      : beforeMealMgdl;
    const currentAfter = dirtyTargets.high
      ? (parseStrictInputToMgdl(afterMealStr, draft.units) ?? draft.targets.high)
      : draft.targets.high;
    const currentVeryLow = dirtyTargets.veryLow
      ? (parseStrictInputToMgdl(veryLowStr, draft.units) ?? draft.targets.veryLow)
      : draft.targets.veryLow;
    const currentVeryHigh = dirtyTargets.veryHigh
      ? (parseStrictInputToMgdl(veryHighStr, draft.units) ?? draft.targets.veryHigh)
      : draft.targets.veryHigh;

    setDraft((prev) => ({
      ...prev,
      units: nextUnit,
      targets: {
        veryLow: currentVeryLow,
        low: currentLow,
        high: currentAfter,
        veryHigh: currentVeryHigh,
      },
    }));
    setBeforeMealMgdl(currentBefore);
    setLowerStr(formatForInput(currentLow, nextUnit));
    setBeforeMealStr(formatForInput(currentBefore, nextUnit));
    setAfterMealStr(formatForInput(currentAfter, nextUnit));
    setVeryLowStr(formatForInput(currentVeryLow, nextUnit));
    setVeryHighStr(formatForInput(currentVeryHigh, nextUnit));
    setDirtyTargets(CLEAN_DIRTY_TARGETS);
    setValidationError(null);
  };

  const handleRestorePumpBg = () => {
    setIncludePumpBg(true);
  };

  const handleRestoreTargets = () => {
    setDraft((prev) => ({
      ...prev,
      targets: { ...DEFAULT_TARGET_RANGE },
    }));
    setBeforeMealMgdl(DEFAULT_BEFORE_MEAL_MAX_MGDL);
    setLowerStr(formatForInput(DEFAULT_TARGET_RANGE.low, draft.units));
    setBeforeMealStr(formatForInput(DEFAULT_BEFORE_MEAL_MAX_MGDL, draft.units));
    setAfterMealStr(formatForInput(DEFAULT_TARGET_RANGE.high, draft.units));
    setVeryLowStr(formatForInput(DEFAULT_TARGET_RANGE.veryLow, draft.units));
    setVeryHighStr(formatForInput(DEFAULT_TARGET_RANGE.veryHigh, draft.units));
    setDirtyTargets(CLEAN_DIRTY_TARGETS);
    setValidationError(null);
  };

  const handleRestoreTimeRanges = () => {
    setDraft((prev) => ({
      ...prev,
      timeBlocks: { ...DEFAULT_TIME_BLOCKS },
    }));
    setValidationError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const parsedVeryLow = dirtyTargets.veryLow
      ? parseStrictInputToMgdl(veryLowStr, draft.units)
      : draft.targets.veryLow;
    const parsedLow = dirtyTargets.low
      ? parseStrictInputToMgdl(lowerStr, draft.units)
      : draft.targets.low;
    const parsedBeforeMeal = dirtyTargets.beforeMeal
      ? parseStrictInputToMgdl(beforeMealStr, draft.units)
      : beforeMealMgdl;
    const parsedHigh = dirtyTargets.high
      ? parseStrictInputToMgdl(afterMealStr, draft.units)
      : draft.targets.high;
    const parsedVeryHigh = dirtyTargets.veryHigh
      ? parseStrictInputToMgdl(veryHighStr, draft.units)
      : draft.targets.veryHigh;

    if (
      parsedVeryLow === null ||
      parsedLow === null ||
      parsedBeforeMeal === null ||
      parsedHigh === null ||
      parsedVeryHigh === null ||
      parsedVeryLow <= 0
    ) {
      setValidationError('All target glucose limits must be positive numbers.');
      return;
    }

    if (
      !(
        parsedVeryLow < parsedLow &&
        parsedLow < parsedHigh &&
        parsedHigh < parsedVeryHigh
      )
    ) {
      setValidationError(
        'Target glucose thresholds must be strictly increasing: Very Low < Lower Limit < After Meal Upper Limit < Very High.',
      );
      return;
    }

    if (!(parsedLow < parsedBeforeMeal && parsedBeforeMeal <= parsedHigh)) {
      setValidationError(
        'Before Meal Upper Limit must be greater than Lower Limit and less than or equal to After Meal Upper Limit.',
      );
      return;
    }

    const { morningStart, afternoonStart, eveningStart, nightStart } = draft.timeBlocks;
    if (
      !(
        morningStart < afternoonStart &&
        afternoonStart < eveningStart &&
        eveningStart < nightStart
      )
    ) {
      setValidationError(
        'Daily Time Ranges must be strictly increasing from Morning through Night.',
      );
      return;
    }

    setValidationError(null);

    const nextTargets = {
      veryLow: parsedVeryLow,
      low: parsedLow,
      high: parsedHigh,
      veryHigh: parsedVeryHigh,
    };

    try {
      window.localStorage.setItem(PUMP_BG_STORAGE_KEY, String(includePumpBg));
      window.localStorage.setItem(BEFORE_MEAL_MAX_STORAGE_KEY, String(parsedBeforeMeal));
    } catch {
      // ignore storage errors
    }

    onSave({
      ...draft,
      targets: nextTargets,
    });
    onClose();
  };

  const unitLabel = draft.units === GlucoseUnit.MMOL ? 'mmol/L' : 'mg/dL';
  const inputStep = draft.units === GlucoseUnit.MMOL ? '0.1' : '1';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="bg-white rounded-md border border-[#E2E6EC] max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Glooko-style header */}
        <div className="bg-[#F2F2F2] px-6 py-3.5 border-b border-[#E0E0E0] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <h2 id="settings-modal-title" className="text-lg font-normal text-[#474747]">
              Data Settings
            </h2>
            <span className="text-[11px] font-bold tracking-wide lowercase text-[#3C90F1] bg-white border border-[#DCE6F5] rounded px-1.5 py-0.5">
              sweeto
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="text-[#64707D] hover:text-[#161C22] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-6 space-y-6 text-sm text-[#343434]">
          {/* Section 1: Pump BG Entry Settings */}
          <section className="space-y-3">
            <div className="flex items-center justify-between pb-1.5 border-b border-[#E4E7EC]">
              <h3 className="text-sm font-bold text-[#343434]">Pump BG Entry Settings</h3>
              <button
                type="button"
                onClick={handleRestorePumpBg}
                className="text-xs text-[#3C90F1] hover:underline cursor-pointer"
              >
                Restore Default
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-6">
              <span className="text-xs font-bold text-[#47525E]">Include in statistics</span>
              <div className="flex items-center gap-5">
                <label className="inline-flex items-center gap-1.5 text-xs text-[#343434] cursor-pointer">
                  <input
                    type="radio"
                    name="pump-bg-include"
                    value="enabled"
                    checked={includePumpBg}
                    onChange={() => setIncludePumpBg(true)}
                    className="accent-[#3C90F1]"
                  />
                  Yes
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-[#343434] cursor-pointer">
                  <input
                    type="radio"
                    name="pump-bg-include"
                    value="disabled"
                    checked={!includePumpBg}
                    onChange={() => setIncludePumpBg(false)}
                    className="accent-[#3C90F1]"
                  />
                  No
                </label>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded border border-[#E2E6EC] bg-[#F5F7FA] px-3.5 py-2.5 text-xs text-[#47525E]">
              <Info className="h-4 w-4 text-[#3C90F1] shrink-0 mt-0.5" />
              <p>
                A <strong className="font-bold text-[#161C22]">Pump BG Entry</strong> is a BG
                reading that was manually entered into the patient&apos;s insulin pump.
              </p>
            </div>
          </section>

          {/* Section 2: Target BG Ranges */}
          <section className="space-y-3">
            <div className="flex items-center justify-between pb-1.5 border-b border-[#E4E7EC]">
              <div className="flex items-center gap-3">
                <h3 className="text-sm font-bold text-[#343434]">Target BG Ranges</h3>
                <div className="inline-flex rounded border border-[#BFC6D1] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => handleUnitChange(GlucoseUnit.MMOL)}
                    className={`px-2.5 py-0.5 text-[11px] font-bold cursor-pointer ${
                      draft.units === GlucoseUnit.MMOL
                        ? 'bg-[#3C90F1] text-white'
                        : 'bg-white text-[#64707D]'
                    }`}
                  >
                    mmol/L
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUnitChange(GlucoseUnit.MGDL)}
                    className={`px-2.5 py-0.5 text-[11px] font-bold cursor-pointer border-l border-[#BFC6D1] ${
                      draft.units === GlucoseUnit.MGDL
                        ? 'bg-[#3C90F1] text-white'
                        : 'bg-white text-[#64707D]'
                    }`}
                  >
                    mg/dL
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRestoreTargets}
                className="text-xs text-[#3C90F1] hover:underline cursor-pointer"
              >
                Restore Default
              </button>
            </div>

            {/* Glooko 3-column Target BG Ranges */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
              <div className="flex flex-col justify-end">
                <label
                  htmlFor="normal_glucose_min"
                  className="block text-xs font-bold text-[#47525E] mb-1.5"
                >
                  Lower Limit
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="normal_glucose_min"
                    type="number"
                    step={inputStep}
                    value={lowerStr}
                    onChange={(e) => {
                      setLowerStr(e.target.value);
                      setDirtyTargets((prev) => ({ ...prev, low: true }));
                      setValidationError(null);
                    }}
                    className="w-24 rounded border border-[#BFC6D1] px-2.5 py-1.5 text-sm tabular-nums focus:border-[#3C90F1] focus:outline-none"
                  />
                  <span className="text-xs text-[#64707D]">{unitLabel}</span>
                </div>
              </div>

              <div className="flex flex-col justify-end">
                <label
                  htmlFor="before_meal_normal_glucose_max"
                  className="block text-xs font-bold text-[#47525E] mb-1.5 leading-tight"
                >
                  Before Meal
                  <br />
                  Upper Limit
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="before_meal_normal_glucose_max"
                    type="number"
                    step={inputStep}
                    value={beforeMealStr}
                    onChange={(e) => {
                      setBeforeMealStr(e.target.value);
                      setDirtyTargets((prev) => ({ ...prev, beforeMeal: true }));
                      setValidationError(null);
                    }}
                    className="w-24 rounded border border-[#BFC6D1] px-2.5 py-1.5 text-sm tabular-nums focus:border-[#3C90F1] focus:outline-none"
                  />
                  <span className="text-xs text-[#64707D]">{unitLabel}</span>
                </div>
              </div>

              <div className="flex flex-col justify-end">
                <label
                  htmlFor="after_meal_normal_glucose_max"
                  className="block text-xs font-bold text-[#47525E] mb-1.5 leading-tight"
                >
                  After Meal
                  <br />
                  Upper Limit
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="after_meal_normal_glucose_max"
                    type="number"
                    step={inputStep}
                    value={afterMealStr}
                    onChange={(e) => {
                      setAfterMealStr(e.target.value);
                      setDirtyTargets((prev) => ({ ...prev, high: true }));
                      setValidationError(null);
                    }}
                    className="w-24 rounded border border-[#BFC6D1] px-2.5 py-1.5 text-sm tabular-nums focus:border-[#3C90F1] focus:outline-none"
                  />
                  <span className="text-xs text-[#64707D]">{unitLabel}</span>
                </div>
              </div>
            </div>

            {/* 5-Zone CGM thresholds */}
            <div className="grid grid-cols-2 gap-4 pt-2 border-t border-dashed border-[#EDF0F5]">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="very_low_glucose_limit"
                  className="text-xs text-[#64707D] whitespace-nowrap"
                >
                  Very Low (&lt;)
                </label>
                <input
                  id="very_low_glucose_limit"
                  type="number"
                  step={inputStep}
                  value={veryLowStr}
                  onChange={(e) => {
                    setVeryLowStr(e.target.value);
                    setDirtyTargets((prev) => ({ ...prev, veryLow: true }));
                    setValidationError(null);
                  }}
                  className="w-20 rounded border border-[#BFC6D1] px-2 py-1 text-xs tabular-nums focus:border-[#3C90F1] focus:outline-none"
                />
                <span className="text-[11px] text-[#64707D]">{unitLabel}</span>
              </div>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="very_high_glucose_limit"
                  className="text-xs text-[#64707D] whitespace-nowrap"
                >
                  Very High (&gt;)
                </label>
                <input
                  id="very_high_glucose_limit"
                  type="number"
                  step={inputStep}
                  value={veryHighStr}
                  onChange={(e) => {
                    setVeryHighStr(e.target.value);
                    setDirtyTargets((prev) => ({ ...prev, veryHigh: true }));
                    setValidationError(null);
                  }}
                  className="w-20 rounded border border-[#BFC6D1] px-2 py-1 text-xs tabular-nums focus:border-[#3C90F1] focus:outline-none"
                />
                <span className="text-[11px] text-[#64707D]">{unitLabel}</span>
              </div>
            </div>
          </section>

          {/* Section 3: Daily Time Ranges* */}
          <section className="space-y-3">
            <div className="flex items-center justify-between pb-1.5 border-b border-[#E4E7EC]">
              <h3 className="text-sm font-bold text-[#343434]">Daily Time Ranges*</h3>
              <button
                type="button"
                onClick={handleRestoreTimeRanges}
                className="text-xs text-[#3C90F1] hover:underline cursor-pointer"
              >
                Restore Default
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end pt-1">
              {(
                [
                  { key: 'morningStart', label: 'Morning' },
                  { key: 'afternoonStart', label: 'Afternoon' },
                  { key: 'eveningStart', label: 'Evening' },
                  { key: 'nightStart', label: 'Night' },
                ] as const
              ).map(({ key, label }) => (
                <div key={key} className="space-y-1.5">
                  <select
                    aria-label={`${label} start time`}
                    value={draft.timeBlocks[key]}
                    onChange={(e) => {
                      setDraft({
                        ...draft,
                        timeBlocks: {
                          ...draft.timeBlocks,
                          [key]: Number(e.target.value),
                        },
                      });
                      setValidationError(null);
                    }}
                    className="w-full rounded border border-[#BFC6D1] bg-white px-2 py-1.5 text-xs focus:border-[#3C90F1] focus:outline-none"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {formatHourLabel(h)}
                      </option>
                    ))}
                  </select>
                  <div className="rounded bg-[#F5F7FA] border border-[#E2E6EC] py-1.5 text-center text-xs font-bold text-[#47525E]">
                    {label}
                  </div>
                </div>
              ))}
              <div className="hidden sm:block space-y-1.5">
                <div className="h-[30px]" aria-hidden="true" />
                <div className="rounded bg-[#F5F7FA]/60 border border-dashed border-[#D5DCE4] py-1.5 text-center text-xs text-[#8A94A0]">
                  Morning
                </div>
              </div>
            </div>

            <p className="text-xs text-[#64707D] leading-relaxed">
              *Events that occur before Morning will appear in the previous Night. To confine
              events strictly to calendar days, set Morning to start at midnight.
            </p>
          </section>

          {/* Section 4: Local Patient / Report Header Metadata */}
          <section className="space-y-3">
            <div className="pb-1.5 border-b border-[#E4E7EC]">
              <h3 className="text-sm font-bold text-[#343434]">
                Patient / Report Header (Local Only)
              </h3>
            </div>
            <div>
              <label
                htmlFor="patient-name"
                className="block text-xs font-bold text-[#47525E] mb-1"
              >
                Patient Display Name
              </label>
              <input
                id="patient-name"
                type="text"
                value={draft.patient.displayName}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    patient: { ...draft.patient, displayName: e.target.value },
                  })
                }
                placeholder="Defaults to Nightscout site title"
                className="w-full rounded border border-[#BFC6D1] px-3 py-1.5 text-sm focus:border-[#3C90F1] focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="patient-dob"
                  className="block text-xs font-bold text-[#47525E] mb-1"
                >
                  DOB
                </label>
                <input
                  id="patient-dob"
                  type="text"
                  value={draft.patient.dob}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      patient: { ...draft.patient, dob: e.target.value },
                    })
                  }
                  placeholder="MM/DD/YYYY"
                  className="w-full rounded border border-[#BFC6D1] px-3 py-1.5 text-sm focus:border-[#3C90F1] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="patient-diabetes"
                  className="block text-xs font-bold text-[#47525E] mb-1"
                >
                  Diabetes Type
                </label>
                <input
                  id="patient-diabetes"
                  type="text"
                  value={draft.patient.diabetesType}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      patient: { ...draft.patient, diabetesType: e.target.value },
                    })
                  }
                  placeholder="e.g. Type 1"
                  className="w-full rounded border border-[#BFC6D1] px-3 py-1.5 text-sm focus:border-[#3C90F1] focus:outline-none"
                />
              </div>
            </div>
          </section>

          {validationError && (
            <div
              role="alert"
              className="rounded border border-[#F0716F] bg-[#FFF5F5] px-3.5 py-2.5 text-xs font-semibold text-[#B8293D]"
            >
              {validationError}
            </div>
          )}

          <div className="pt-4 border-t border-[#E4E7EC] flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded bg-[#EAEAEA] hover:bg-[#DCDCDC] text-xs font-bold text-[#545454] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-6 py-2 rounded bg-[#3C90F1] hover:bg-[#2B7AD8] text-white text-xs font-bold cursor-pointer"
            >
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
