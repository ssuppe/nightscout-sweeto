import { GlucoseUnit } from '../utils/nightscout';
import type { DailyTimeBlocks, TargetRangeConfig } from '../utils/metrics';
import { DEFAULT_TARGET_RANGE, DEFAULT_TIME_BLOCKS } from '../utils/metrics';

export type NavTab = 'summary' | 'graphs' | 'logbook' | 'history' | 'insights' | 'devices';
export type DateRangePreset = '1w' | '2w' | '30d' | '90d' | 'custom';
export type ReadingSource = 'cgm' | 'bg';

export interface PatientMetadata {
  displayName: string;
  dob: string;
  diabetesType: string;
}

export interface AppSettings {
  units: GlucoseUnit;
  targets: TargetRangeConfig;
  timeBlocks: DailyTimeBlocks;
  patient: PatientMetadata;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  units: GlucoseUnit.MMOL,
  targets: { ...DEFAULT_TARGET_RANGE },
  timeBlocks: { ...DEFAULT_TIME_BLOCKS },
  patient: {
    displayName: '',
    dob: '',
    diabetesType: '',
  },
};
