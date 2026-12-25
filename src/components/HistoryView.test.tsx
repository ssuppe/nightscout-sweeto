import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { HistoryView } from './HistoryView';
import { GlucoseUnit } from '../utils/nightscout';
import type { NightscoutTreatment } from '../utils/nightscout';

const treatments: NightscoutTreatment[] = [
  {
    _id: '1',
    created_at: '2026-01-12T08:00:00Z',
    eventType: 'Meal Bolus',
    carbs: 55,
    insulin: 5.5,
    notes: 'Oatmeal breakfast',
    enteredBy: 'Loop',
  },
  {
    _id: '2',
    created_at: '2026-01-12T10:30:00Z',
    eventType: 'Site Change',
    notes: 'Left abdomen',
    enteredBy: 'Nightscout',
  },
  {
    _id: '3',
    created_at: '2026-01-11T14:15:00Z',
    eventType: 'Temp Basal',
    absolute: 0.8,
    duration: 60,
    enteredBy: 'AAPS',
  },
  {
    _id: '4',
    created_at: '2026-01-11T16:00:00Z',
    eventType: 'BG Check',
    glucose: 124,
    notes: 'Fingerstick check before run',
  },
  {
    _id: '5',
    created_at: '2026-01-11T17:00:00Z',
    eventType: 'Note',
    notes:
      'This is a very long clinical note describing post-exercise glucose trends, hydration intake, snack adjustments, and basal rate observations over the course of the evening.',
  },
];

describe('HistoryView', () => {
  it('groups events by day with Glooko-style day headers and displays values and metadata', () => {
    render(<HistoryView treatments={treatments} />);

    // Day headers (newest day first)
    const dayHeaders = screen.getAllByTestId('history-day-header');
    expect(dayHeaders).toHaveLength(2);
    expect(dayHeaders[0]).toHaveTextContent(/Jan 12, 2026/);
    expect(dayHeaders[1]).toHaveTextContent(/Jan 11, 2026/);

    // Event values and metadata
    expect(screen.getByText('5.5 U')).toBeInTheDocument();
    expect(screen.getByText('55 g')).toBeInTheDocument();
    expect(screen.getByText('0.8 U/hr (60 min)')).toBeInTheDocument();
    expect(screen.getByText('124 mg/dL')).toBeInTheDocument();
    expect(screen.getByText('Oatmeal breakfast')).toBeInTheDocument();
    expect(screen.getByText('Left abdomen')).toBeInTheDocument();
    expect(screen.getByText('Loop')).toBeInTheDocument();
    expect(screen.getByText('AAPS')).toBeInTheDocument();
  });

  it('filters treatments using multi-select checkboxes and Select All / Clear All in the Filters sidebar', () => {
    render(<HistoryView treatments={treatments} />);

    // Initially all events are shown and bulk toggle says "Select All"
    expect(screen.getByText('Oatmeal breakfast')).toBeInTheDocument();
    expect(screen.getByText('Left abdomen')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select All' })).toBeInTheDocument();

    // Check "Site / Sensor" filter
    const deviceCheckbox = screen.getByRole('checkbox', { name: /Site \/ Sensor/i });
    fireEvent.click(deviceCheckbox);

    expect(screen.queryByText('Oatmeal breakfast')).not.toBeInTheDocument();
    expect(screen.getByText('Left abdomen')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear All' })).toBeInTheDocument();

    // Also check "Bolus" -> union of Site / Sensor and Bolus
    const bolusCheckbox = screen.getByRole('checkbox', { name: /Insulin \/ Bolus/i });
    fireEvent.click(bolusCheckbox);
    expect(screen.getByText('Oatmeal breakfast')).toBeInTheDocument();
    expect(screen.getByText('Left abdomen')).toBeInTheDocument();
    expect(screen.queryByText('0.8 U/hr (60 min)')).not.toBeInTheDocument();

    // Click "Clear All" -> resets to showing all events
    fireEvent.click(screen.getByRole('button', { name: 'Clear All' }));
    expect(screen.getByText('0.8 U/hr (60 min)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select All' })).toBeInTheDocument();
  });

  it('filters treatments by search query and supports clearing the search', () => {
    render(<HistoryView treatments={treatments} />);

    const searchInput = screen.getByPlaceholderText(/Search events or notes/i);
    fireEvent.change(searchInput, { target: { value: 'Oatmeal' } });

    expect(screen.getByText('Oatmeal breakfast')).toBeInTheDocument();
    expect(screen.queryByText('Left abdomen')).not.toBeInTheDocument();

    // Clear search
    fireEvent.click(screen.getByRole('button', { name: /Clear search/i }));
    expect(screen.getByText('Left abdomen')).toBeInTheDocument();
  });

  it('supports expanding and collapsing long notes', () => {
    render(<HistoryView treatments={treatments} />);

    const showMoreBtn = screen.getByRole('button', { name: /Show more/i });
    expect(showMoreBtn).toBeInTheDocument();

    fireEvent.click(showMoreBtn);
    expect(screen.getByRole('button', { name: /Show less/i })).toBeInTheDocument();
  });

  it('renders an empty state when no events match', () => {
    render(<HistoryView treatments={[]} />);
    expect(screen.getByText(/No matching history events/i)).toBeInTheDocument();
  });

  it('formats treatment glucose using normalizeTreatmentGlucoseMgdl and selected units without <=35 guessing', () => {
    const glucoseTreatments: NightscoutTreatment[] = [
      {
        _id: 'g1',
        created_at: '2026-01-12T08:00:00Z',
        eventType: 'BG Check',
        glucose: 32,
        units: 'mg/dl',
      },
      {
        _id: 'g2',
        created_at: '2026-01-12T09:00:00Z',
        eventType: 'BG Check',
        glucose: 10.0,
        units: 'mmol',
      },
    ];

    const { rerender } = render(
      <HistoryView treatments={glucoseTreatments} units={GlucoseUnit.MGDL} siteUnits="mg/dl" />,
    );
    // 32 mg/dL must stay 32 mg/dL (not misclassified as mmol/L)
    expect(screen.getByText('32 mg/dL')).toBeInTheDocument();
    // 10.0 mmol/L converts to 180 mg/dL
    expect(screen.getByText('180 mg/dL')).toBeInTheDocument();

    rerender(
      <HistoryView treatments={glucoseTreatments} units={GlucoseUnit.MMOL} siteUnits="mg/dl" />,
    );
    expect(screen.getByText('1.8 mmol/L')).toBeInTheDocument();
    expect(screen.getByText('10 mmol/L')).toBeInTheDocument();
  });

  it('assigns unclassified treatments to Other so Select All does not hide them', () => {
    const withUnclassified: NightscoutTreatment[] = [
      ...treatments,
      {
        _id: 'u1',
        created_at: '2026-01-12T12:00:00Z',
        eventType: 'Custom Sync Event',
      },
    ];

    render(<HistoryView treatments={withUnclassified} />);
    expect(screen.getByText('Custom Sync Event')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Other/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Select All' }));
    expect(screen.getByText('Custom Sync Event')).toBeInTheDocument();
  });

  it('resets pagination visibleLimit to 250 when filters, query, or treatments change', () => {
    const manyTreatments: NightscoutTreatment[] = Array.from({ length: 300 }, (_, i) => ({
      _id: `t-${i}`,
      created_at: new Date(Date.UTC(2026, 0, 12, 0, 0, 0) + i * 60000).toISOString(),
      eventType: i % 2 === 0 ? 'Meal Bolus' : 'Note',
      insulin: i % 2 === 0 ? 1 : undefined,
      notes: i % 2 === 1 ? `Note ${i}` : undefined,
    }));

    const { rerender } = render(<HistoryView treatments={manyTreatments} />);
    expect(screen.getByText(/Showing 250 of 300 events/i)).toBeInTheDocument();

    // Load more -> shows all 300
    fireEvent.click(screen.getByRole('button', { name: /Load more events/i }));
    expect(screen.queryByText(/Showing 250 of 300 events/i)).not.toBeInTheDocument();

    // Change query and clear it -> should reset back to 250
    const searchInput = screen.getByPlaceholderText(/Search events or notes/i);
    fireEvent.change(searchInput, { target: { value: 'Note' } });
    fireEvent.change(searchInput, { target: { value: '' } });
    expect(screen.getByText(/Showing 250 of 300 events/i)).toBeInTheDocument();

    // Load more again, then change treatments prop -> should reset back to 250
    fireEvent.click(screen.getByRole('button', { name: /Load more events/i }));
    expect(screen.queryByText(/Showing 250 of 300 events/i)).not.toBeInTheDocument();

    rerender(<HistoryView treatments={[...manyTreatments]} />);
    expect(screen.getByText(/Showing 250 of 300 events/i)).toBeInTheDocument();
  });
});
