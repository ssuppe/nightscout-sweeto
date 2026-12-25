import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import { NightscoutClient, TokenType } from './nightscout';

vi.mock('axios');
const mockedAxios = vi.mocked(axios, true);

describe('NightscoutClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('validates URL format and strips trailing slash', () => {
    expect(() => new NightscoutClient('not-a-url', 'tok')).toThrow('Invalid URL format');
    expect(() => new NightscoutClient('ftp://example.com', 'tok')).toThrow('Invalid protocol');
    const client = new NightscoutClient('https://ns.example.com/', 'my-token');
    expect(client.getBaseUrl()).toBe('https://ns.example.com');
  });

  it('resolves auth params and headers for AUTO, API_SECRET, ACCESS_TOKEN, JWT, and Nurse Mode', async () => {
    const secretClient = new NightscoutClient('https://ns.example.com', 'mysecret123');
    expect(secretClient.getAuthParams()).toEqual({ api_secret: 'mysecret123' });
    expect(await secretClient.getAuthHeaders()).toEqual({});

    const accessClient = new NightscoutClient('https://ns.example.com', 'read-abcdef1234');
    expect(accessClient.getAuthParams()).toEqual({ token: 'read-abcdef1234' });

    const explicitSecret = new NightscoutClient(
      'https://ns.example.com',
      'hyphen-secret',
      TokenType.API_SECRET,
    );
    expect(explicitSecret.getAuthParams()).toEqual({ api_secret: 'hyphen-secret' });

    const jwtClient = new NightscoutClient('https://ns.example.com', 'header.payload.sig');
    expect(jwtClient.getAuthParams()).toEqual({});
    expect(await jwtClient.getAuthHeaders()).toEqual({
      Authorization: 'Bearer header.payload.sig',
    });

    const nurseClient = new NightscoutClient('https://sweeto.example.com/api/nurse', 'clinic42');
    expect(nurseClient.getAuthParams()).toEqual({});
    expect(await nurseClient.getAuthHeaders()).toEqual({
      'X-Nurse-Access-Code': 'clinic42',
    });
  });

  it('fetches and deduplicates entries within date range', async () => {
    const from = new Date('2026-01-01T00:00:00Z');
    const to = new Date('2026-01-02T00:00:00Z');
    mockedAxios.get.mockResolvedValueOnce({
      data: [
        { _id: '1', date: from.getTime() + 1000, sgv: 120, type: 'sgv' },
        { _id: '1', date: from.getTime() + 1000, sgv: 120, type: 'sgv' },
        { _id: '2', date: from.getTime() - 5000, sgv: 95, type: 'sgv' },
      ],
    });

    const client = new NightscoutClient('https://ns.example.com', 'read-tok');
    const entries = await client.fetchEntries(from, to);

    expect(entries).toHaveLength(1);
    expect(entries[0].sgv).toBe(120);
  });

  it('fetches status, profile, and device status', async () => {
    mockedAxios.get
      .mockResolvedValueOnce({ data: { settings: { customTitle: 'Clark NS', units: 'mmol' } } })
      .mockResolvedValueOnce({ data: [{ _id: 'p1', defaultProfile: 'Default', store: {} }] })
      .mockResolvedValueOnce({ data: [{ _id: 'd1', device: 'loop://iPhone', created_at: '2026-01-01T12:00:00Z' }] });

    const client = new NightscoutClient('https://ns.example.com', 'read-tok');
    const status = await client.fetchStatus();
    const profiles = await client.fetchProfile();
    const devices = await client.fetchDeviceStatus();

    expect(status?.settings?.customTitle).toBe('Clark NS');
    expect(profiles).toHaveLength(1);
    expect(devices).toHaveLength(1);
    expect(devices[0].device).toBe('loop://iPhone');
  });

  it('throws clear error on 401 authentication failure, 403 forbidden, and ECONNABORTED timeout', async () => {
    mockedAxios.isAxiosError.mockReturnValue(true);
    mockedAxios.get
      .mockRejectedValueOnce({ isAxiosError: true, response: { status: 401 } })
      .mockRejectedValueOnce({ isAxiosError: true, response: { status: 403 } })
      .mockRejectedValueOnce({ isAxiosError: true, code: 'ECONNABORTED' });

    const client = new NightscoutClient('https://ns.example.com', 'bad-tok');
    await expect(client.fetchProfile()).rejects.toThrow('Nightscout authentication failed');
    await expect(client.fetchProfile()).rejects.toThrow(/forbidden/i);
    await expect(client.fetchProfile()).rejects.toThrow(/timed out/i);
  });

  it('paginates fetchEntries across multiple pages without dropping same-millisecond boundary records', async () => {
    const origPageSize = NightscoutClient.ENTRY_PAGE_SIZE;
    NightscoutClient.ENTRY_PAGE_SIZE = 2;
    try {
      const from = new Date(1_700_000_000_000);
      const to = new Date(1_700_000_200_000);
      const boundaryTs = 1_700_000_100_000;

      mockedAxios.get
        .mockResolvedValueOnce({
          data: [
            { _id: 'e1', date: 1_700_000_150_000, sgv: 120, type: 'sgv' },
            { _id: 'e2', date: boundaryTs, sgv: 130, type: 'sgv' },
          ],
        })
        .mockResolvedValueOnce({
          data: [
            { _id: 'e2', date: boundaryTs, sgv: 130, type: 'sgv' },
            { _id: 'e3', date: boundaryTs, sgv: 135, type: 'sgv' },
            { _id: 'e4', date: 1_700_000_050_000, sgv: 110, type: 'sgv' },
          ].slice(0, 1), // < pageSize to terminate cleanly while verifying $lte === boundaryTs
        });

      const client = new NightscoutClient('https://ns.example.com', 'read-tok');
      const entries = await client.fetchEntries(from, to);

      expect(mockedAxios.get).toHaveBeenCalledTimes(2);
      expect(mockedAxios.get).toHaveBeenNthCalledWith(
        2,
        'https://ns.example.com/api/v1/entries/sgv.json',
        expect.objectContaining({
          params: expect.objectContaining({
            'find[date][$gte]': from.getTime(),
            'find[date][$lte]': boundaryTs,
          }),
        }),
      );
      expect(entries).toHaveLength(2);
    } finally {
      NightscoutClient.ENTRY_PAGE_SIZE = origPageSize;
    }
  });

  it('paginates fetchTreatments across multiple pages using exact oldest timestamp boundary', async () => {
    const origPageSize = NightscoutClient.TREATMENT_PAGE_SIZE;
    NightscoutClient.TREATMENT_PAGE_SIZE = 2;
    try {
      const from = new Date('2026-01-01T00:00:00.000Z');
      const to = new Date('2026-01-05T00:00:00.000Z');
      const boundaryIso = '2026-01-03T12:00:00.000Z';

      mockedAxios.get
        .mockResolvedValueOnce({
          data: [
            { _id: 't1', created_at: '2026-01-04T12:00:00.000Z', eventType: 'Meal Bolus', insulin: 4 },
            { _id: 't2', created_at: boundaryIso, eventType: 'Meal Bolus', insulin: 5 },
          ],
        })
        .mockResolvedValueOnce({
          data: [
            { _id: 't3', created_at: '2026-01-02T12:00:00.000Z', eventType: 'Meal Bolus', insulin: 3 },
          ],
        });

      const client = new NightscoutClient('https://ns.example.com', 'read-tok');
      const treatments = await client.fetchTreatments(from, to);

      expect(mockedAxios.get).toHaveBeenCalledTimes(2);
      expect(mockedAxios.get).toHaveBeenNthCalledWith(
        2,
        'https://ns.example.com/api/v1/treatments.json',
        expect.objectContaining({
          params: expect.objectContaining({
            'find[created_at][$gte]': from.toISOString(),
            'find[created_at][$lte]': boundaryIso,
          }),
        }),
      );
      expect(treatments).toHaveLength(3);
    } finally {
      NightscoutClient.TREATMENT_PAGE_SIZE = origPageSize;
    }
  });
});
