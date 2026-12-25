import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { SummaryView } from './SummaryView';
import { GlucoseUnit } from '../utils/nightscout';
import { DEFAULT_TARGET_RANGE } from '../utils/metrics';
import type { NightscoutEntry, NightscoutTreatment } from '../utils/nightscout';

// Mock echarts-for-react so jsdom doesn't need canvas context
vi.mock('echarts-for-react', () => ({
  default: () => <div data-testid="agp-echarts-mock" />,
}));

const sampleEntries: NightscoutEntry[] = [
  { _id: '1', date: new Date('2026-01-10T08:00:00Z').getTime(), sgv: 120, type: 'sgv' },
  { _id: '2', date: new Date('2026-01-10T12:00:00Z').getTime(), sgv: 150, type: 'sgv' },
  { _id: '3', date: new Date('2026-01-10T18:00:00Z').getTime(), sgv: 95, type: 'sgv' },
];

describe('SummaryView', () => {
  it('renders TIR breakdown, zebra-shaded HorizontalTable clinical stats, and AGP chart, and omits empty sidebar cards', () => {
    render(
      <SummaryView
        entries={sampleEntries}
        treatments={[]}
        activeProfile={null}
        units={GlucoseUnit.MMOL}
        targets={DEFAULT_TARGET_RANGE}
        rangeDays={14}
        readingSource="cgm"
      />,
    );

    expect(screen.getByText(/Glucose \(CGM\)/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Time in Range bar')).toBeInTheDocument();
    expect(screen.getByText('Very High')).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByText('Target Range')).toBeInTheDocument();
    expect(screen.getByText('Low')).toBeInTheDocument();
    expect(screen.getByText('Very Low')).toBeInTheDocument();
    expect(screen.getByText(/% Time CGM Active/i)).toBeInTheDocument();

    // Glooko HorizontalTable with 7 clinical rows and alternating #F5F6FA shading
    const statsTable = screen.getByRole('table', { name: /glucose statistics/i });
    const rows = within(statsTable).getAllByRole('row');
    expect(rows).toHaveLength(7);

    const expectedLabels = ['GMI', 'Average', 'SD', 'CV', 'Median', 'Highest', 'Lowest'];
    rows.forEach((row, idx) => {
      expect(within(row).getByRole('rowheader')).toHaveTextContent(expectedLabels[idx]);
      if (idx % 2 === 0) {
        expect(row.className).toContain('bg-[#F5F6FA]');
      } else {
        expect(row.className).not.toContain('bg-[#F5F6FA]');
      }
    });

    expect(screen.getByTestId('agp-echarts-mock')).toBeInTheDocument();

    // Empty sidebar cards must be omitted when no data exists
    expect(screen.queryByText('Medication')).not.toBeInTheDocument();
    expect(screen.queryByText('Diet')).not.toBeInTheDocument();
    expect(screen.queryByText('Activity')).not.toBeInTheDocument();
    expect(screen.queryByText('Weight')).not.toBeInTheDocument();
    expect(screen.queryByText('Blood Pressure')).not.toBeInTheDocument();
  });

  it('renders Glucose (BG), hides % Time CGM Active in favor of Readings / day, and shows N/A for GMI when readingSource is bg', () => {
    render(
      <SummaryView
        entries={sampleEntries}
        treatments={[]}
        activeProfile={null}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
        rangeDays={10}
        readingSource="bg"
      />,
    );

    expect(screen.getByText(/Glucose \(BG\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/% Time CGM Active/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Readings \/ day/i)).toBeInTheDocument();
    expect(screen.getByText(/0\.3 \(3 total\)/i)).toBeInTheDocument();

    const statsTable = screen.getByRole('table', { name: /glucose statistics/i });
    const gmiRow = within(statsTable).getAllByRole('row')[0];
    expect(within(gmiRow).getByRole('rowheader')).toHaveTextContent('GMI');
    expect(within(gmiRow).getByRole('cell')).toHaveTextContent(/^N\/A$/);
  });

  it('guards High and Low range labels so custom target boundaries never display inverted ranges', () => {
    render(
      <SummaryView
        entries={sampleEntries}
        treatments={[]}
        activeProfile={null}
        units={GlucoseUnit.MGDL}
        targets={{ veryLow: 70, low: 70, high: 180, veryHigh: 180 }}
        rangeDays={14}
        readingSource="cgm"
      />,
    );

    expect(screen.queryByText(/181-180/)).not.toBeInTheDocument();
    expect(screen.queryByText(/70-69/)).not.toBeInTheDocument();
  });

  it('renders Medication and Diet in a unified Glooko sidebar panel separated by a divider when both exist', () => {
    const treatments: NightscoutTreatment[] = [
      { _id: 't1', created_at: '2026-01-10T08:00:00Z', eventType: 'Meal Bolus', carbs: 60, insulin: 6 },
    ];
    render(
      <SummaryView
        entries={sampleEntries}
        treatments={treatments}
        activeProfile={null}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
        rangeDays={14}
        readingSource="cgm"
      />,
    );

    const sidebar = screen.getByTestId('summary-sidebar-panel');
    expect(within(sidebar).getByText('Medication')).toBeInTheDocument();
    expect(within(sidebar).getByText('Diet')).toBeInTheDocument();
    expect(sidebar.querySelector('hr')).not.toBeNull();
  });

  it('renders only Medication without separator when only insulin data exists', () => {
    const treatments: NightscoutTreatment[] = [
      { _id: 't1', created_at: '2026-01-10T08:00:00Z', eventType: 'Correction Bolus', insulin: 3 },
    ];
    render(
      <SummaryView
        entries={sampleEntries}
        treatments={treatments}
        activeProfile={null}
        units={GlucoseUnit.MGDL}
        targets={DEFAULT_TARGET_RANGE}
        rangeDays={14}
        readingSource="cgm"
      />,
    );

    const sidebar = screen.getByTestId('summary-sidebar-panel');
    expect(within(sidebar).getByText('Medication')).toBeInTheDocument();
    expect(within(sidebar).queryByText('Diet')).not.toBeInTheDocument();
    expect(sidebar.querySelector('hr')).toBeNull();
  });
});
