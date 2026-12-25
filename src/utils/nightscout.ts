import axios from 'axios';
import type { AxiosRequestConfig } from 'axios';

export interface NightscoutEntry {
  _id: string;
  date: number;
  sgv: number;
  type: string;
  units?: string;
  direction?: string;
  device?: string;
}

export interface NightscoutTreatment {
  _id: string;
  date?: number;
  created_at: string;
  eventType: string;
  notes?: string;
  carbs?: number | null;
  insulin?: number | null;
  duration?: number | null;
  absolute?: number | null;
  percent?: number | null;
  glucose?: number | null;
  glucoseType?: string;
  units?: string;
  enteredBy?: string;
}

export interface TimeValue {
  time: string;
  timeAsSeconds?: number;
  value: number;
}

export interface NSProfileSettings {
  dia: number;
  carbratio: TimeValue[];
  sens: TimeValue[];
  basal: TimeValue[];
  target_low: TimeValue[];
  target_high: TimeValue[];
  units: string;
  timezone: string;
}

export interface NightscoutProfile {
  _id: string;
  defaultProfile: string;
  startDate: string;
  store: Record<string, NSProfileSettings>;
  date: number;
  created_at: string;
}

export interface NightscoutStatus {
  status?: string;
  name?: string;
  version?: string;
  settings?: {
    units?: string;
    customTitle?: string;
    thresholds?: {
      bgHigh?: number;
      bgTargetTop?: number;
      bgTargetBottom?: number;
      bgLow?: number;
    };
  };
}

export interface NightscoutDeviceStatus {
  _id: string;
  device?: string;
  created_at: string;
  uploader?: { battery?: number };
  pump?: {
    clock?: string;
    reservoir?: number | null;
    battery?: { percent?: number; voltage?: number };
    status?: { status?: string };
  };
  loop?: { version?: string; iob?: { iob?: number }; cob?: { cob?: number } };
  openaps?: { iob?: { iob?: number }; suggested?: { COB?: number } };
}

export enum GlucoseUnit {
  MGDL = 'mg/dL',
  MMOL = 'mmol/L',
}

export enum TokenType {
  AUTO = 'auto',
  API_SECRET = 'api_secret',
  ACCESS_TOKEN = 'access_token',
  JWT = 'jwt',
}

const JWT_REGEX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const MAX_PAGINATION_PAGES = 25;

export function getTreatmentTimestamp(t: NightscoutTreatment): number {
  if (typeof t.date === 'number' && Number.isFinite(t.date)) return t.date;
  if (t.created_at) {
    const parsed = new Date(t.created_at).getTime();
    if (Number.isFinite(parsed)) return parsed;
  }
  return Number.NaN;
}

export class NightscoutClient {
  public static ENTRY_PAGE_SIZE = 50000;
  public static TREATMENT_PAGE_SIZE = 10000;

  private baseUrl: string;
  private token: string;
  private tokenType: TokenType;

  constructor(url: string, token: string, tokenType: TokenType = TokenType.AUTO) {
    const trimmed = url.trim();
    this.validateUrl(trimmed);
    this.baseUrl = trimmed.replace(/\/+$/, '');
    this.token = token;
    this.tokenType = tokenType;
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public isNurseMode(): boolean {
    return this.baseUrl.includes('/api/nurse');
  }

  private validateUrl(url: string): void {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new Error('Invalid URL format');
    }

    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      throw new Error('Invalid protocol: must be http or https');
    }
  }

  public getAuthParams(): Record<string, string> {
    if (this.isNurseMode()) {
      return {};
    }
    const effectiveType = this.resolveTokenType();
    if (effectiveType === TokenType.API_SECRET) {
      return this.token ? { api_secret: this.token } : {};
    }
    if (effectiveType === TokenType.ACCESS_TOKEN) {
      return this.token ? { token: this.token } : {};
    }
    return {};
  }

  public async getAuthHeaders(): Promise<Record<string, string>> {
    if (this.isNurseMode()) {
      return { 'X-Nurse-Access-Code': this.token };
    }
    const effectiveType = this.resolveTokenType();
    if (effectiveType === TokenType.JWT && this.token) {
      return { Authorization: `Bearer ${this.token}` };
    }
    return {};
  }

  private resolveTokenType(): TokenType {
    if (this.tokenType !== TokenType.AUTO) {
      return this.tokenType;
    }
    if (!this.token) return TokenType.API_SECRET;
    if (JWT_REGEX.test(this.token)) return TokenType.JWT;
    if (this.token.includes('-')) return TokenType.ACCESS_TOKEN;
    return TokenType.API_SECRET;
  }

  private async fetch<T>(
    endpoint: string,
    params: Record<string, string | number> = {},
  ): Promise<T> {
    const headers = await this.getAuthHeaders();
    const authParams = this.getAuthParams();
    const config: AxiosRequestConfig = {
      headers,
      params: { ...params, ...authParams },
      timeout: 30000,
    };

    try {
      const response = await axios.get<T>(`${this.baseUrl}${endpoint}`, config);
      return response.data;
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        if (error.response?.status === 401) {
          throw new Error('Nightscout authentication failed');
        }
        if (error.response?.status === 403) {
          throw new Error('Nightscout access forbidden — check token permissions (readable role required)');
        }
        if (error.code === 'ECONNABORTED') {
          throw new Error('Request timed out while contacting Nightscout. Please try again.');
        }
        if (error.code === 'ERR_NETWORK' || !error.response) {
          throw new Error(
            'Network error: Please verify your Nightscout URL and ensure CORS is enabled (CORS_ALLOW_ORIGIN=*).',
          );
        }
      }
      const msg = error instanceof Error ? error.message : 'Network error';
      throw new Error(msg);
    }
  }

  public async fetchEntries(from: Date, to: Date): Promise<NightscoutEntry[]> {
    const fromTime = from.getTime();
    const toTime = to.getTime();
    if (!Number.isFinite(fromTime) || !Number.isFinite(toTime) || fromTime > toTime) {
      return [];
    }
    const allEntries: NightscoutEntry[] = [];
    const pageSize = NightscoutClient.ENTRY_PAGE_SIZE;
    let currentToTime = toTime;

    for (let page = 0; page < MAX_PAGINATION_PAGES && currentToTime >= fromTime; page++) {
      const entries = await this.fetch<NightscoutEntry[]>('/api/v1/entries/sgv.json', {
        'find[date][$gte]': fromTime,
        'find[date][$lte]': currentToTime,
        count: pageSize,
      });

      if (!Array.isArray(entries) || entries.length === 0) break;
      allEntries.push(...entries);
      if (entries.length < pageSize) break;

      let minTime = Infinity;
      for (const e of entries) {
        if (typeof e.date === 'number' && Number.isFinite(e.date) && e.date < minTime) {
          minTime = e.date;
        }
      }
      if (!Number.isFinite(minTime)) break;
      // Preserve same-millisecond boundary records (dedup removes overlaps) while guaranteeing backward progress
      currentToTime = minTime < currentToTime ? minTime : currentToTime - 1;
    }

    const uniqueEntries = Array.from(
      new Map(
        allEntries
          .filter((e) => typeof e.date === 'number' && Number.isFinite(e.date))
          .map((e) => [e._id || String(e.date), e]),
      ).values(),
    );
    return uniqueEntries.filter((entry) => entry.date >= fromTime && entry.date <= toTime);
  }

  public async fetchTreatments(from: Date, to: Date): Promise<NightscoutTreatment[]> {
    const fromTime = from.getTime();
    const toTime = to.getTime();
    if (!Number.isFinite(fromTime) || !Number.isFinite(toTime) || fromTime > toTime) {
      return [];
    }
    const allTreatments: NightscoutTreatment[] = [];
    const pageSize = NightscoutClient.TREATMENT_PAGE_SIZE;
    let currentToTime = toTime;

    for (let page = 0; page < MAX_PAGINATION_PAGES && currentToTime >= fromTime; page++) {
      const treatments = await this.fetch<NightscoutTreatment[]>('/api/v1/treatments.json', {
        'find[created_at][$gte]': from.toISOString(),
        'find[created_at][$lte]': new Date(currentToTime).toISOString(),
        count: pageSize,
      });

      if (!Array.isArray(treatments) || treatments.length === 0) break;
      allTreatments.push(...treatments);
      if (treatments.length < pageSize) break;

      let minTime = Infinity;
      for (const t of treatments) {
        const ts = getTreatmentTimestamp(t);
        if (Number.isFinite(ts) && ts < minTime) {
          minTime = ts;
        }
      }
      if (!Number.isFinite(minTime)) break;
      currentToTime = minTime < currentToTime ? minTime : currentToTime - 1;
    }

    const uniqueTreatments = Array.from(
      new Map(
        allTreatments
          .filter((t) => Number.isFinite(getTreatmentTimestamp(t)))
          .map((t, idx) => [
            t._id || `${getTreatmentTimestamp(t)}-${t.eventType || ''}-${idx}`,
            t,
          ]),
      ).values(),
    );

    return uniqueTreatments.filter((treatment) => {
      const ts = getTreatmentTimestamp(treatment);
      return Number.isFinite(ts) && ts >= fromTime && ts <= toTime;
    });
  }

  public async fetchProfile(): Promise<NightscoutProfile[]> {
    return this.fetch<NightscoutProfile[]>('/api/v1/profile');
  }

  public async fetchStatus(): Promise<NightscoutStatus | null> {
    try {
      return await this.fetch<NightscoutStatus>('/api/v1/status.json');
    } catch {
      return null;
    }
  }

  public async fetchDeviceStatus(count = 20): Promise<NightscoutDeviceStatus[]> {
    try {
      const data = await this.fetch<NightscoutDeviceStatus[]>('/api/v1/devicestatus.json', {
        count,
      });
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }
}
