import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CreateReportModal } from './CreateReportModal';
import { GlucoseUnit } from '../utils/nightscout';

const mockSave = vi.fn();
const mockText = vi.fn();
const mockAddPage = vi.fn();
const mockSplitTextToSize = vi.fn((text: string) => text.split('\n'));

vi.mock('jspdf', () => {
  return {
    jsPDF: vi.fn().mockImplementation(() => ({
      internal: { pageSize: { getWidth: () => 595 } },
      setFillColor: vi.fn(),
      rect: vi.fn(),
      setTextColor: vi.fn(),
      setFont: vi.fn(),
      setFontSize: vi.fn(),
      text: mockText,
      splitTextToSize: mockSplitTextToSize,
      setDrawColor: vi.fn(),
      line: vi.fn(),
      addPage: mockAddPage,
      save: mockSave,
    })),
  };
});

describe('CreateReportModal', () => {
  beforeEach(() => {
    mockSave.mockReset();
    mockText.mockReset();
    mockAddPage.mockReset();
    mockSplitTextToSize.mockReset();
    mockSplitTextToSize.mockImplementation((text: string) => text.split('\n'));
  });

  const baseProps = {
    patientName: 'Test Patient',
    startDate: new Date('2026-01-01T00:00:00Z'),
    endDate: new Date('2026-01-14T23:59:59Z'),
    rangeDays: 14,
    entries: [],
    treatments: [],
    activeProfile: null,
    units: GlucoseUnit.MMOL,
    onClose: vi.fn(),
  };

  it('renders Glooko Time Frame pills, Report Type checkboxes, Print Options, and Comment box', () => {
    render(<CreateReportModal {...baseProps} />);

    expect(screen.getByText('Create Report for Print')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 Week' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2 Weeks' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '30 Days' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '90 Days' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Custom' })).toBeInTheDocument();

    expect(screen.getByLabelText(/Statistics and Graphs/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Logbook/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Daily Trends/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Daily Overlay/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Daily Overview/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Insights/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Device Settings/i)).toBeInTheDocument();

    expect(screen.getByLabelText('Black and White')).toBeInTheDocument();
    expect(screen.getByLabelText('Color')).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(/Comments will appear in the Statistics and Graphs section/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Estimated report length:/i)).toBeInTheDocument();
  });

  it('disables Daily Overlay for >14 day time frames and updates estimated page count', () => {
    render(
      <CreateReportModal
        {...baseProps}
        startDate={new Date('2026-01-01T00:00:00Z')}
        endDate={new Date('2026-01-30T23:59:59Z')}
        rangeDays={30}
      />,
    );

    const overlayCheckbox = screen.getByLabelText(/Daily Overlay/i) as HTMLInputElement;
    // At 30 Days, Daily Overlay is disabled
    expect(overlayCheckbox.disabled).toBe(true);
    expect(screen.getByText(/Not Available in this time range/i)).toBeInTheDocument();
    expect(screen.getByText(/30 pages/i)).toBeInTheDocument();

    // Switch to 2 Weeks (14 days) -> Daily Overlay becomes enabled
    fireEvent.click(screen.getByRole('button', { name: '2 Weeks' }));
    expect(overlayCheckbox.disabled).toBe(false);

    // Switch to Custom and verify date pickers appear
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    expect(screen.getByLabelText(/Report start date/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Report end date/i)).toBeInTheDocument();
  });

  it('defaults non-preset rangeDays to custom and disables presets larger than loaded rangeDays', () => {
    render(
      <CreateReportModal
        {...baseProps}
        startDate={new Date('2026-01-01T00:00:00')}
        endDate={new Date('2026-01-10T23:59:59')}
        rangeDays={10}
      />,
    );

    // 10 days is not an exact preset -> defaults to Custom with date inputs visible
    expect(screen.getByLabelText(/Report start date/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Report end date/i)).toBeInTheDocument();

    // 1 Week (7d) is enabled; 2 Weeks (14d), 30 Days, 90 Days are disabled
    expect(screen.getByRole('button', { name: '1 Week' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '2 Weeks' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '30 Days' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '90 Days' })).toBeDisabled();
    expect(screen.getByText(/widen the dashboard/i)).toBeInTheDocument();
  });

  it('shows inline validation error and blocks Create when custom start date is after end date', () => {
    const onClose = vi.fn();
    render(
      <CreateReportModal
        {...baseProps}
        startDate={new Date('2026-01-01T00:00:00')}
        endDate={new Date('2026-01-14T23:59:59')}
        rangeDays={14}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    fireEvent.change(screen.getByLabelText(/Report start date/i), {
      target: { value: '2026-01-12' },
    });
    fireEvent.change(screen.getByLabelText(/Report end date/i), {
      target: { value: '2026-01-05' },
    });

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Create$/i })).toBeDisabled();
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('updates interactive info description panel when hovering or focusing report types', () => {
    render(<CreateReportModal {...baseProps} />);

    // Default info description is Statistics and Graphs
    expect(
      screen.getByText(/quick way to view how often/i),
    ).toBeInTheDocument();

    // Hover over Insights row
    fireEvent.mouseEnter(screen.getByLabelText(/Insights/i).closest('div')!);
    expect(
      screen.getByText(/effect of set\/site changes and temporary basal activities/i),
    ).toBeInTheDocument();

    // Hover over Daily Trends row
    fireEvent.mouseEnter(screen.getByLabelText(/Daily Trends/i).closest('div')!);
    expect(
      screen.getByText(/aggregate median glucose values/i),
    ).toBeInTheDocument();
  });

  it('switches Print Options radio and generates PDF with comment on Create', () => {
    const onClose = vi.fn();
    render(<CreateReportModal {...baseProps} onClose={onClose} />);

    const bwRadio = screen.getByLabelText('Black and White') as HTMLInputElement;
    fireEvent.click(bwRadio);
    expect(bwRadio.checked).toBe(true);

    fireEvent.change(
      screen.getByPlaceholderText(/Comments will appear in the Statistics and Graphs section/i),
      { target: { value: 'Review overnight basal rates' } },
    );

    fireEvent.click(screen.getByRole('button', { name: /^Create$/i }));
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(mockSplitTextToSize).toHaveBeenCalledWith(
      expect.stringContaining('Review overnight basal rates'),
      expect.any(Number),
    );
    expect(mockText).toHaveBeenCalledWith(
      expect.stringContaining('Review overnight basal rates'),
      expect.any(Number),
      expect.any(Number),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('uses readingSource prop in Statistics header and renders Daily Overlay, Daily Overview, and Insights PDF sections', () => {
    const start = new Date('2026-01-01T00:00:00');
    const end = new Date('2026-01-07T23:59:59.999');
    const entries = [
      { _id: '1', sgv: 110, date: new Date('2026-01-02T08:00:00').getTime(), type: 'sgv' },
      { _id: '2', sgv: 195, date: new Date('2026-01-03T14:00:00').getTime(), type: 'sgv' },
      { _id: '3', sgv: 120, date: new Date('2026-01-07T23:59:59.500').getTime(), type: 'sgv' },
    ];
    const treatments = [
      {
        _id: 't1',
        eventType: 'Meal Bolus',
        date: new Date('2026-01-02T08:00:00').getTime(),
        created_at: '2026-01-02T08:00:00.000Z',
        carbs: 45,
        insulin: 4.5,
      },
    ];

    render(
      <CreateReportModal
        {...baseProps}
        startDate={start}
        endDate={end}
        rangeDays={7}
        entries={entries}
        treatments={treatments}
        readingSource="bg"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Create$/i }));

    const renderedTexts = mockText.mock.calls.map((c) => String(c[0]));
    expect(renderedTexts.some((t) => t.includes('Statistics and Graphs (BG)'))).toBe(true);
    expect(renderedTexts.some((t) => t.includes('Daily Overlay'))).toBe(true);
    expect(renderedTexts.some((t) => t.includes('Daily Overview'))).toBe(true);
    expect(renderedTexts.some((t) => t.includes('Insights'))).toBe(true);
  });

  it('does not truncate Logbook rows at 30 days and paginates all days', () => {
    const start = new Date('2026-01-01T00:00:00');
    const end = new Date('2026-02-05T23:59:59.999');
    const entries = Array.from({ length: 35 }, (_, idx) => {
      const d = new Date(start.getTime() + idx * 24 * 60 * 60 * 1000 + 10 * 3600 * 1000);
      return { _id: `e-${idx}`, sgv: 120, date: d.getTime(), type: 'sgv' };
    });

    render(
      <CreateReportModal
        {...baseProps}
        startDate={start}
        endDate={end}
        rangeDays={36}
        entries={entries}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Create$/i }));

    // Logbook includes oldest day (Jan 1) even though there are 35 days (rows sorted newest-first)
    const renderedTexts = mockText.mock.calls.map((c) => String(c[0]));
    expect(renderedTexts.some((t) => t.includes('Jan 1'))).toBe(true);
    expect(mockAddPage).toHaveBeenCalled();
  });

  it('advances y past multi-line comments using splitTextToSize without overlapping statistics', () => {
    mockSplitTextToSize.mockImplementation(() => ['Comment: Line 1', 'Line 2', 'Line 3', 'Line 4']);

    render(<CreateReportModal {...baseProps} />);
    fireEvent.change(
      screen.getByPlaceholderText(/Comments will appear in the Statistics and Graphs section/i),
      { target: { value: 'Line 1\nLine 2\nLine 3\nLine 4' } },
    );
    fireEvent.click(screen.getByRole('button', { name: /^Create$/i }));

    const line4Call = mockText.mock.calls.find((c) => String(c[0]) === 'Line 4');
    const veryHighCall = mockText.mock.calls.find((c) => String(c[0]).startsWith('Very High:'));
    expect(line4Call).toBeDefined();
    expect(veryHighCall).toBeDefined();
    expect(Number(veryHighCall![2])).toBeGreaterThan(Number(line4Call![2]));
  });

  it('catches PDF generation errors and shows an inline alert without closing', () => {
    mockSave.mockImplementation(() => {
      throw new Error('Disk full');
    });
    const onClose = vi.fn();

    render(<CreateReportModal {...baseProps} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /^Create$/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/Disk full|failed/i);
    expect(onClose).not.toHaveBeenCalled();
  });
});
