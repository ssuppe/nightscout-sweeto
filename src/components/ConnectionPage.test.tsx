import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ConnectionPage } from './ConnectionPage';
import { NightscoutClient, GlucoseUnit, TokenType } from '../utils/nightscout';

describe('ConnectionPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Sweeto branding and switches between Nightscout Login and Nurse Access Code', () => {
    render(<ConnectionPage onConnect={vi.fn()} />);

    expect(screen.getByText('sweeto')).toBeInTheDocument();
    expect(screen.getByLabelText(/Nightscout URL/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Nurse Access Code/i }));
    expect(screen.getByLabelText(/Clinic \/ Nurse Access Code/i)).toBeInTheDocument();
  });

  it('validates Nightscout URL before connecting', async () => {
    const onConnect = vi.fn();
    render(<ConnectionPage onConnect={onConnect} />);

    fireEvent.change(screen.getByLabelText(/Nightscout URL/i), {
      target: { value: 'invalid-url' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Connect/i }));

    expect(await screen.findByText(/valid URL/i)).toBeInTheDocument();
    expect(onConnect).not.toHaveBeenCalled();
  });

  it('connects via Nurse Access Code proxy when valid', async () => {
    vi.spyOn(NightscoutClient.prototype, 'fetchProfile').mockResolvedValueOnce([]);
    const onConnect = vi.fn();

    render(<ConnectionPage onConnect={onConnect} />);
    fireEvent.click(screen.getByRole('tab', { name: /Nurse Access Code/i }));
    fireEvent.change(screen.getByLabelText(/Clinic \/ Nurse Access Code/i), {
      target: { value: 'clinic-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Connect/i }));

    await waitFor(() => {
      expect(onConnect).toHaveBeenCalledTimes(1);
    });
    const [, url, token, units, tokenType] = onConnect.mock.calls[0];
    expect(url).toContain('/api/nurse');
    expect(token).toBe('clinic-123');
    expect(units).toBe(GlucoseUnit.MMOL);
    expect(tokenType).toBe(TokenType.AUTO);
  });
});
