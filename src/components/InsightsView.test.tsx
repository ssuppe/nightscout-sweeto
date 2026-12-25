import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { InsightsView } from './InsightsView';
import { GlucoseUnit } from '../utils/nightscout';
import { DEFAULT_TARGET_RANGE, DEFAULT_TIME_BLOCKS } from '../utils/metrics';
import type {
  NightscoutEntry,
  NightscoutTreatment,
  NSProfileSettings,
} from '../utils/nightscout';

let lastChartOption: Record<string, unknown> | null = null;
vi.mock('echarts-for-react', () => ({
  default: ({ option }: { option: Record<string, unknown> }) => {
    lastChartOption = option;
    return <div data-testid="echarts-mock" />;
  },
}));

function makeEntry(id: string, iso: string, sgv: number): NightscoutEntry {
  return {
    _id: id,
    date: new Date(iso).getTime(),
    sgv,
    type: 'sgv',
  };
}

const sampleEntries: NightscoutEntry[] = [
  // Around Site Change 1 (2026-01-10T08:00:00)
  makeEntry('e1', '2026-01-10T02:00:00', 110),
  makeEntry('e2', '2026-01-10T06:00:00', 125),
  makeEntry('e3', '2026-01-10T09:00:00', 115),
  makeEntry('e4', '2026-01-10T12:00:00', 130),

  // Around Site Change 2 (2026-01-13T10:00:00 — 3 days 2 hrs later)
  makeEntry('e5', '2026-01-13T04:00:00', 195),
  makeEntry('e6', '2026-01-13T08:00:00', 210),
  makeEntry('e7', '2026-01-13T11:00:00', 145),
  makeEntry('e8', '2026-01-13T14:00:00', 120),

  // Around Temp Basal Decrease (2026-01-14T15:00:00)
  makeEntry('e9', '2026-01-14T14:30:00', 88),
  makeEntry('e10', '2026-01-14T15:30:00', 76),
  makeEntry('e11', '2026-01-14T17:00:00', 108),

  // Around Temp Basal Increase (2026-01-15T19:00:00)
  makeEntry('e12', '2026-01-15T18:30:00', 220),
  makeEntry('e13', '2026-01-15T19:30:00', 205),
  makeEntry('e14', '2026-01-15T21:30:00', 155),

  // Low reading in Overnight block to trigger hypo flag
  makeEntry('e15', '2026-01-16T01:00:00', 58),
  makeEntry('e16', '2026-01-16T02:00:00', 62),
];

const sampleTreatments: NightscoutTreatment[] = [
  {
    _id: 'sc1',
    created_at: '2026-01-10T08:00:00',
    eventType: 'Site Change',
  },
  {
    _id: 'sc2',
    created_at: '2026-01-13T10:00:00',
    eventType: 'Site Change',
  },
  {
    _id: 'tbd1',
    created_at: '2026-01-14T15:00:00',
    eventType: 'Temp Basal',
    percent: -50,
    duration: 60,
  },
  {
    _id: 'tbd2',
    created_at: '2026-01-14T22:30:00',
    eventType: 'Temp Basal',
    absolute: 0,
    duration: 30,
  },
  {
    _id: 'tbi1',
    created_at: '2026-01-15T19:00:00',
    eventType: 'Temp Basal',
    percent: 40,
    duration: 90,
  },
  {
    _id: 'bg1',
    created_at: '2026-01-13T07:30:00',
    eventType: 'BG Check',
    glucose: 205,
  },
];

describe('InsightsView', () => {
  it('renders Glooko Insights folder tabs with Set/Site Change active by default', () => {
    render(
      <InsightsView
        entries={sampleEntries}
        treatments={sampleTreatments}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
        timeBlocks={DEFAULT_TIME_BLOCKS}
      />,
    );

    expect(screen.getByRole('tab', { name: /Set\/Site Change/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tab', { name: /Temporary Basal Decrease/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Temporary Basal Increase/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Glucose Patterns/i })).toBeInTheDocument();

    // Set/Site Change Pattern chart and legend
    expect(screen.getByText(/Set \/ Site Change Pattern/i)).toBeInTheDocument();
    expect(screen.getByTestId('echarts-mock')).toBeInTheDocument();
    expect(screen.getByText('Medians')).toBeInTheDocument();
    expect(screen.getByText('25% - 75%')).toBeInTheDocument();
    expect(screen.getByText('10% - 90%')).toBeInTheDocument();

    // 5 day buckets
    expect(screen.getByText('≤1 Day')).toBeInTheDocument();
    expect(screen.getByText('2 Days')).toBeInTheDocument();
    expect(screen.getByText('3 Days')).toBeInTheDocument();
    expect(screen.getByText('4 Days')).toBeInTheDocument();
    expect(screen.getByText('≥5 Days')).toBeInTheDocument();
  });

  it('renders Set/Site Change table rows with time since change and toggles info popovers', () => {
    render(
      <InsightsView
        entries={sampleEntries}
        treatments={sampleTreatments}
        units={GlucoseUnit.MGDL}
      />,
    );

    const table = screen.getByRole('table', { name: /Set\/Site Change/i });
    expect(within(table).getByText(/Time Since Change/i)).toBeInTheDocument();
    expect(within(table).getByText(/-12 hours/i)).toBeInTheDocument();
    expect(within(table).getByText(/\+6 hours/i)).toBeInTheDocument();
    expect(within(table).getByText(/3 days 2 hrs/i)).toBeInTheDocument();

    // Toggle pattern info popover
    const patternInfoBtn = screen.getByRole('button', { name: /Pattern info/i });
    fireEvent.click(patternInfoBtn);
    expect(screen.getByRole('button', { name: /Close pattern info/i })).toBeInTheDocument();

    // Toggle time-of-day legend popover
    const timeInfoBtn = screen.getByRole('button', { name: /Time of day legend/i });
    fireEvent.click(timeInfoBtn);
    expect(screen.getByText(/Morning:/i)).toBeInTheDocument();
    expect(screen.getByText(/Afternoon:/i)).toBeInTheDocument();
    expect(screen.getByText(/Evening:/i)).toBeInTheDocument();
    expect(screen.getByText(/Night:/i)).toBeInTheDocument();

    // Verify sorting by DATE toggles order
    const rowsBefore = within(table).getAllByRole('row');
    expect(rowsBefore[1]).toHaveTextContent(/Jan 13, 2026/);
    fireEvent.click(within(table).getByText('DATE'));
    const rowsAfter = within(table).getAllByRole('row');
    expect(rowsAfter[1]).toHaveTextContent(/Jan 10, 2026/);
  });

  it('switches between Temporary Basal Decrease and Increase tabs with proper event filtering', () => {
    render(
      <InsightsView
        entries={sampleEntries}
        treatments={sampleTreatments}
        units={GlucoseUnit.MGDL}
      />,
    );

    // Switch to Temporary Basal Decrease
    fireEvent.click(screen.getByRole('tab', { name: /Temporary Basal Decrease/i }));
    const decTable = screen.getByRole('table', { name: /Temporary Basal Decrease/i });
    expect(within(decTable).getByText('-50%')).toBeInTheDocument();
    expect(within(decTable).getByText(/suspended/i)).toBeInTheDocument();
    expect(within(decTable).getByText('1 hr')).toBeInTheDocument();
    expect(within(decTable).getByText('30 min')).toBeInTheDocument();
    expect(within(decTable).queryByText(/\+40%/)).not.toBeInTheDocument();

    // Switch to Temporary Basal Increase
    fireEvent.click(screen.getByRole('tab', { name: /Temporary Basal Increase/i }));
    const incTable = screen.getByRole('table', { name: /Temporary Basal Increase/i });
    expect(within(incTable).getByText(/\+40%/)).toBeInTheDocument();
    expect(within(incTable).getByText(/1 hr 30 min/)).toBeInTheDocument();
    expect(within(incTable).queryByText(/-50%/)).not.toBeInTheDocument();
  });

  it('renders Glucose Patterns tab with Time-of-Day cards and Day-of-Week table', () => {
    render(
      <InsightsView
        entries={sampleEntries}
        treatments={sampleTreatments}
        units={GlucoseUnit.MMOL}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: /Glucose Patterns/i }));
    expect(screen.getByText(/Time-of-Day Glucose Patterns/i)).toBeInTheDocument();
    expect(screen.getByText(/Day-of-Week Breakdown/i)).toBeInTheDocument();
    expect(screen.getByText('Monday')).toBeInTheDocument();
    expect(screen.getByText('Sunday')).toBeInTheDocument();
    expect(screen.getAllByText('mmol/L').length).toBeGreaterThan(0);
  });

  it('shows empty state on Set/Site Change tab when no site changes exist', () => {
    render(
      <InsightsView
        entries={sampleEntries}
        treatments={[]}
        units={GlucoseUnit.MGDL}
      />,
    );

    expect(screen.getByText(/No set or site changes logged/i)).toBeInTheDocument();
  });

  it('excludes temp basal cancellations (duration <= 0) unless suspend, handles percent=0 with absolute, and compares against activeProfile', () => {
    const profile: NSProfileSettings = {
      dia: 5,
      timezone: 'UTC',
      units: 'mg/dl',
      basal: [
        { time: '00:00', timeAsSeconds: 0, value: 1.0 },
        { time: '12:00', timeAsSeconds: 43200, value: 1.5 },
      ],
      carbratio: [{ time: '00:00', timeAsSeconds: 0, value: 10 }],
      sens: [{ time: '00:00', timeAsSeconds: 0, value: 50 }],
      target_low: [{ time: '00:00', timeAsSeconds: 0, value: 90 }],
      target_high: [{ time: '00:00', timeAsSeconds: 0, value: 120 }],
    };

    const basalTreatments: NightscoutTreatment[] = [
      // Cancellation (duration: 0) -> must be excluded
      {
        _id: 'cancel1',
        created_at: '2026-01-14T10:00:00',
        eventType: 'Temp Basal',
        absolute: 0.4,
        duration: 0,
      },
      // Suspend with duration 0 -> still included
      {
        _id: 'susp1',
        created_at: '2026-01-14T11:00:00',
        eventType: 'Pump Suspend',
        duration: 0,
      },
      // percent: 0 with absolute: 1.2 at 14:00 (scheduled is 1.5 -> decrease!)
      {
        _id: 'dec-abs',
        created_at: '2026-01-14T14:00:00',
        eventType: 'Temp Basal',
        percent: 0,
        absolute: 1.2,
        duration: 45,
      },
      // absolute: 1.3 at 08:00 (scheduled is 1.0 -> increase!)
      {
        _id: 'inc-abs',
        created_at: '2026-01-14T08:00:00',
        eventType: 'Temp Basal',
        absolute: 1.3,
        duration: 60,
      },
    ];

    render(
      <InsightsView
        entries={sampleEntries}
        treatments={basalTreatments}
        units={GlucoseUnit.MGDL}
        activeProfile={profile}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: /Temporary Basal Decrease/i }));
    const decTable = screen.getByRole('table', { name: /Temporary Basal Decrease/i });
    expect(within(decTable).queryByText('0.40 u/hr')).not.toBeInTheDocument();
    expect(within(decTable).getByText('0 u/hr')).toBeInTheDocument();
    expect(within(decTable).getByText('1.20 u/hr')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Temporary Basal Increase/i }));
    const incTable = screen.getByRole('table', { name: /Temporary Basal Increase/i });
    expect(within(incTable).getByText('1.30 u/hr')).toBeInTheDocument();
    expect(within(incTable).queryByText('1.20 u/hr')).not.toBeInTheDocument();
  });

  it('does not silently fall back to CGM data when BG mode is selected and no BG readings exist', () => {
    const noBgTreatments = sampleTreatments.filter((t) => t._id !== 'bg1');

    render(
      <InsightsView
        entries={sampleEntries}
        treatments={noBgTreatments}
        units={GlucoseUnit.MGDL}
      />,
    );

    // Initially CGM mode shows Pre/Post averages from CGM entries
    const table = screen.getByRole('table', { name: /Set\/Site Change/i });
    expect(within(table).getByText(/203 mg\/dL/)).toBeInTheDocument();

    // Switch to BG mode -> no BG points exist, so CGM average must disappear
    fireEvent.click(screen.getByRole('button', { name: /^BG$/ }));
    expect(within(table).queryByText(/203 mg\/dL/)).not.toBeInTheDocument();
  });

  it('handles timeBlocks.nightStart === 0 without matching daytime readings in Overnight block', () => {
    const daytimeOnlyEntries: NightscoutEntry[] = [
      makeEntry('d1', '2026-01-16T10:00:00', 110),
      makeEntry('d2', '2026-01-16T14:00:00', 120),
      makeEntry('d3', '2026-01-16T20:00:00', 130),
    ];

    render(
      <InsightsView
        entries={daytimeOnlyEntries}
        treatments={[]}
        units={GlucoseUnit.MGDL}
        timeBlocks={{
          morningStart: 6,
          afternoonStart: 12,
          eveningStart: 18,
          nightStart: 0,
        }}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: /Glucose Patterns/i }));
    const overnightCard = screen.getByText('Overnight / Night').parentElement!.parentElement!;
    expect(within(overnightCard).getByText('No data')).toBeInTheDocument();
  });

  it('expands Site Change bucket chart yAxis.max dynamically when 90th percentile exceeds default max', () => {
    const highEntries: NightscoutEntry[] = [
      makeEntry('h1', '2026-01-13T04:00:00', 380),
      makeEntry('h2', '2026-01-13T08:00:00', 410),
    ];
    const siteOnlyTreatments: NightscoutTreatment[] = [
      { _id: 's1', created_at: '2026-01-10T08:00:00', eventType: 'Site Change' },
      { _id: 's2', created_at: '2026-01-13T10:00:00', eventType: 'Site Change' },
    ];

    lastChartOption = null;
    render(
      <InsightsView
        entries={highEntries}
        treatments={siteOnlyTreatments}
        units={GlucoseUnit.MGDL}
      />,
    );

    const yAxis = (lastChartOption as { yAxis?: { max?: number } } | null)?.yAxis;
    expect(yAxis?.max).toBeGreaterThanOrEqual(410);
  });
});
