import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { DashboardShell } from './DashboardShell';
import { GlucoseUnit, NightscoutClient } from '../utils/nightscout';

vi.mock('echarts-for-react', () => ({
  default: () => <div data-testid="echarts-mock" />,
}));

function makeMockClient(): NightscoutClient {
  const client = new NightscoutClient('https://ns.example.com', 'read-tok');
  vi.spyOn(client, 'fetchEntries').mockResolvedValue([
    { _id: 'e1', date: Date.now() - 3600_000, sgv: 126, type: 'sgv' },
  ]);
  vi.spyOn(client, 'fetchTreatments').mockResolvedValue([]);
  vi.spyOn(client, 'fetchProfile').mockResolvedValue([
    {
      _id: 'p1',
      defaultProfile: 'Default',
      startDate: '2026-01-01T00:00:00Z',
      date: Date.now(),
      created_at: '2026-01-01T00:00:00Z',
      store: {},
    },
  ]);
  vi.spyOn(client, 'fetchStatus').mockResolvedValue({
    settings: { customTitle: 'Sweeto Test Patient', units: 'mmol' },
  });
  vi.spyOn(client, 'fetchDeviceStatus').mockResolvedValue([]);
  return client;
}

describe('DashboardShell', () => {
  it('renders Sweeto header, all 6 Glooko nav tabs, site title, and Summary view', async () => {
    const client = makeMockClient();
    render(
      <DashboardShell
        client={client}
        initialUnits={GlucoseUnit.MMOL}
        onDisconnect={vi.fn()}
      />,
    );

    expect(screen.getByText('sweeto')).toBeInTheDocument();
    for (const label of ['Summary', 'Graphs', 'Logbook', 'History', 'Insights', 'Devices']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }

    await waitFor(() => {
      expect(screen.getByText('Sweeto Test Patient')).toBeInTheDocument();
    });
    expect(screen.getByText(/Glucose \(CGM\)/i)).toBeInTheDocument();
  });

  it('switches units between mmol/L and mg/dL', async () => {
    const client = makeMockClient();
    render(
      <DashboardShell
        client={client}
        initialUnits={GlucoseUnit.MMOL}
        onDisconnect={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Glucose \(CGM\)/i)).toBeInTheDocument();
    });
    expect(screen.getAllByText(/7 mmol\/L/i).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: 'mg/dL' }));
    expect(screen.getAllByText(/126 mg\/dL/i).length).toBeGreaterThanOrEqual(1);
  });

  it('still renders glucose Summary gracefully when fetchTreatments fails', async () => {
    const client = makeMockClient();
    vi.spyOn(client, 'fetchTreatments').mockRejectedValueOnce(new Error('Treatments timeout'));

    render(
      <DashboardShell
        client={client}
        initialUnits={GlucoseUnit.MGDL}
        onDisconnect={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Glucose \(CGM\)/i)).toBeInTheDocument();
    });
    expect(screen.getAllByText(/126 mg\/dL/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Treatments could not be loaded/i)).toBeInTheDocument();
  });

  it('preserves Nightscout site title from status even if fetchProfile fails', async () => {
    const client = makeMockClient();
    vi.spyOn(client, 'fetchProfile').mockRejectedValueOnce(new Error('Profile forbidden'));

    render(
      <DashboardShell
        client={client}
        initialUnits={GlucoseUnit.MMOL}
        onDisconnect={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Sweeto Test Patient')).toBeInTheDocument();
    });
  });
});
