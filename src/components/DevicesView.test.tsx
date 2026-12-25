import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DevicesView } from './DevicesView';
import { GlucoseUnit } from '../utils/nightscout';
import type { NightscoutDeviceStatus, NightscoutProfile } from '../utils/nightscout';

let lastBasalOption: Record<string, unknown> | null = null;
vi.mock('echarts-for-react', () => ({
  default: ({ option }: { option: Record<string, unknown> }) => {
    lastBasalOption = option;
    return <div data-testid="basal-echarts-mock" />;
  },
}));

const profiles: NightscoutProfile[] = [
  {
    _id: 'p1',
    defaultProfile: 'Default',
    startDate: '2026-01-01T00:00:00Z',
    date: Date.now(),
    created_at: '2026-01-01T00:00:00Z',
    store: {
      Default: {
        dia: 5,
        timezone: 'Europe/Berlin',
        units: 'mmol',
        basal: [
          { time: '00:00', timeAsSeconds: 0, value: 0.8 },
          { time: '06:00', timeAsSeconds: 21600, value: 1.1 },
        ],
        carbratio: [{ time: '00:00', timeAsSeconds: 0, value: 10 }],
        sens: [{ time: '00:00', timeAsSeconds: 0, value: 2.5 }],
        target_low: [{ time: '00:00', timeAsSeconds: 0, value: 5.5 }],
        target_high: [{ time: '00:00', timeAsSeconds: 0, value: 6.5 }],
      },
      Exercise: {
        dia: 4,
        timezone: 'Europe/Berlin',
        units: 'mmol',
        basal: [{ time: '00:00', timeAsSeconds: 0, value: 0.5 }],
        carbratio: [{ time: '00:00', timeAsSeconds: 0, value: 14 }],
        sens: [{ time: '00:00', timeAsSeconds: 0, value: 3.2 }],
        target_low: [{ time: '00:00', timeAsSeconds: 0, value: 6.5 }],
        target_high: [{ time: '00:00', timeAsSeconds: 0, value: 7.5 }],
      },
    },
  },
];

const deviceStatus: NightscoutDeviceStatus[] = [
  {
    _id: 'ds1',
    device: 'loop://iPhone',
    created_at: '2026-02-15T10:30:00Z',
    uploader: { battery: 82 },
    pump: {
      reservoir: 145,
      battery: { percent: 75 },
      status: { status: 'normal' },
    },
    loop: {
      version: '3.4.0',
      iob: { iob: 1.8 },
      cob: { cob: 24 },
    },
  },
  {
    _id: 'ds2',
    device: 'xDrip-DexcomG6',
    created_at: '2026-02-15T10:28:00Z',
    uploader: { battery: 64 },
  },
];

describe('DevicesView', () => {
  it('renders Nightscout profile schedules, DIA, and basal chart', () => {
    render(
      <DevicesView
        profiles={profiles}
        deviceStatus={[]}
        units={GlucoseUnit.MMOL}
      />,
    );

    expect(screen.getByText('Basal Rate Schedule')).toBeInTheDocument();
    expect(screen.getByText(/5 hrs/i)).toBeInTheDocument();
    expect(screen.getByText('Europe/Berlin')).toBeInTheDocument();
    expect(screen.getByTestId('basal-echarts-mock')).toBeInTheDocument();
  });

  it('renders Glooko-style Pump Profiles and Device Settings tabs with I:C Ratio, ISF, BG Targets, and Active Insulin Time', () => {
    render(
      <DevicesView
        profiles={profiles}
        deviceStatus={deviceStatus}
        units={GlucoseUnit.MMOL}
      />,
    );

    const pumpTab = screen.getByRole('tab', { name: /Pump Profiles/i });
    const settingsTab = screen.getByRole('tab', { name: /Device Settings/i });
    expect(pumpTab).toHaveAttribute('aria-selected', 'true');
    expect(settingsTab).toHaveAttribute('aria-selected', 'false');

    // Pump Profiles content
    expect(screen.getByText(/I:C Ratio/i)).toBeInTheDocument();
    expect(screen.getByText(/Correction Factor/i)).toBeInTheDocument();
    expect(screen.getByText(/BG Targets/i)).toBeInTheDocument();
    expect(screen.getByText(/Active Insulin Time/i)).toBeInTheDocument();
    expect(screen.getByText('Total Daily Basal')).toBeInTheDocument();
    expect(screen.getByText('24.6 U/day')).toBeInTheDocument();
    expect(screen.getByText('1 U : 10 g')).toBeInTheDocument();
    expect(screen.getByText('5.5 – 6.5')).toBeInTheDocument();

    // Switch to Device Settings tab
    fireEvent.click(settingsTab);
    expect(settingsTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('General Settings')).toBeInTheDocument();
    expect(screen.getByText('Pump & Loop Status')).toBeInTheDocument();
    expect(screen.getAllByText('145 U').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('82%').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('3.4.0')).toBeInTheDocument();
  });

  it('switches between multiple Nightscout profiles from the profile selector', () => {
    render(
      <DevicesView
        profiles={profiles}
        deviceStatus={deviceStatus}
        units={GlucoseUnit.MMOL}
      />,
    );

    const select = screen.getByLabelText('Select Nightscout profile');
    fireEvent.change(select, { target: { value: 'Exercise' } });

    expect(screen.getByText('12 U/day')).toBeInTheDocument();
    expect(screen.getByText(/4 hrs/i)).toBeInTheDocument();
    expect(screen.getByText('1 U : 14 g')).toBeInTheDocument();
    expect(screen.getByText('6.5 – 7.5')).toBeInTheDocument();
  });

  it('renders Glooko-style sidebar device cards and lets users inspect connected devices', () => {
    render(
      <DevicesView
        profiles={profiles}
        deviceStatus={deviceStatus}
        units={GlucoseUnit.MMOL}
      />,
    );

    expect(screen.getByText('Insulin Pump')).toBeInTheDocument();
    expect(screen.getByText('Connected Devices')).toBeInTheDocument();
    expect(screen.getByText('xDrip-DexcomG6')).toBeInTheDocument();

    // Clicking the secondary device card shows its uploader details
    fireEvent.click(screen.getByRole('button', { name: /xDrip-DexcomG6/i }));
    expect(screen.getByText('Uploader Battery')).toBeInTheDocument();
    expect(screen.getAllByText('64%').length).toBeGreaterThanOrEqual(1);
  });

  it('renders an empty state when no profiles or devices exist', () => {
    render(
      <DevicesView
        profiles={[]}
        deviceStatus={[]}
        units={GlucoseUnit.MGDL}
      />,
    );

    expect(screen.getByText(/No Nightscout profile configuration found/i)).toBeInTheDocument();
  });

  it('handles missing timeAsSeconds and wraps basal chart [0, firstStart) when first segment is after 00:00', () => {
    const missingSecProfiles: NightscoutProfile[] = [
      {
        _id: 'p-missing',
        defaultProfile: 'Default',
        startDate: '2026-01-01T00:00:00Z',
        date: Date.now(),
        created_at: '2026-01-01T00:00:00Z',
        store: {
          Default: {
            dia: undefined as unknown as number,
            timezone: 'UTC',
            units: 'mg/dl',
            basal: [
              { time: '12:00', value: 1.2 },
              { time: '06:00', value: 0.8 },
            ],
            carbratio: [{ time: '00:00', value: 10 }],
            sens: [{ time: '00:00', value: 54 }],
            target_low: [{ time: '00:00', value: 90 }],
            target_high: [{ time: '00:00', value: 126 }],
          },
        },
      },
    ];

    lastBasalOption = null;
    render(
      <DevicesView
        profiles={missingSecProfiles}
        deviceStatus={[]}
        units={GlucoseUnit.MMOL}
      />,
    );

    // DIA guarded with em-dash when missing
    expect(screen.getByText('—')).toBeInTheDocument();
    // Basal chart starts at [0, 1.2] (wrapped from last segment) -> [6, 0.8] -> [12, 1.2] -> [24, 1.2]
    const series = (lastBasalOption as { series?: Array<{ data: [number, number][] }> } | null)
      ?.series;
    expect(series?.[0]?.data).toEqual([
      [0, 1.2],
      [6, 0.8],
      [12, 1.2],
      [24, 1.2],
    ]);

    // Converts mg/dL profile values into selected mmol/L units (54 -> 3, 90 -> 5, 126 -> 7)
    expect(screen.getByText('3 mmol/L/U')).toBeInTheDocument();
    expect(screen.getByText('5 – 7')).toBeInTheDocument();
  });

  it('converts mmol/L profile sens and targets into mg/dL when user selects mg/dL', () => {
    render(
      <DevicesView
        profiles={profiles}
        deviceStatus={[]}
        units={GlucoseUnit.MGDL}
      />,
    );

    // 2.5 mmol/L -> 45 mg/dL/U; 5.5 - 6.5 mmol/L -> 99 - 117
    expect(screen.getByText('45 mg/dL/U')).toBeInTheDocument();
    expect(screen.getByText('99 – 117')).toBeInTheDocument();
  });

  it('hides phantom Insulin Pump card and selects first connected device when no profile or pump exists', () => {
    const onlyUploaders: NightscoutDeviceStatus[] = [
      {
        _id: 'u-old',
        device: 'xDrip-DexcomG6',
        created_at: '2026-02-15T09:00:00Z',
        uploader: { battery: 40 },
      },
      {
        _id: 'u-new',
        device: 'xDrip-DexcomG6',
        created_at: '2026-02-15T11:00:00Z',
        uploader: { battery: 95 },
      },
    ];

    render(
      <DevicesView
        profiles={[]}
        deviceStatus={onlyUploaders}
        units={GlucoseUnit.MGDL}
      />,
    );

    expect(screen.queryByText('Insulin Pump')).not.toBeInTheDocument();
    expect(screen.getByText('Connected Devices')).toBeInTheDocument();
    // Sorted newest-first before deduplicating -> shows 95%, not 40%
    expect(screen.getAllByText('95%').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('40%')).not.toBeInTheDocument();
    // Automatically displays the connected device detail pane
    expect(screen.getByText('Uploader Battery')).toBeInTheDocument();
  });
});
