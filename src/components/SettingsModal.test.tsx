import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SettingsModal } from './SettingsModal';
import { DEFAULT_APP_SETTINGS } from '../types/settings';
import { GlucoseUnit } from '../utils/nightscout';

describe('SettingsModal', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders Glooko Data Settings sections, labels, and info callouts', () => {
    render(
      <SettingsModal
        settings={DEFAULT_APP_SETTINGS}
        onSave={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText('Data Settings')).toBeInTheDocument();
    expect(screen.getByText('Pump BG Entry Settings')).toBeInTheDocument();
    expect(screen.getByText(/Include in statistics/i)).toBeInTheDocument();
    expect(
      screen.getByText(/is a BG reading that was manually entered into the patient's insulin pump/i),
    ).toBeInTheDocument();

    expect(screen.getByText('Target BG Ranges')).toBeInTheDocument();
    expect(screen.getByLabelText(/Lower Limit/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Before Meal/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/After Meal/i)).toBeInTheDocument();

    expect(screen.getByText('Daily Time Ranges*')).toBeInTheDocument();
    expect(
      screen.getByText(/Events that occur before Morning will appear in the previous Night/i),
    ).toBeInTheDocument();
  });

  it('toggles Pump BG Entry inclusion and restores default', () => {
    render(
      <SettingsModal
        settings={DEFAULT_APP_SETTINGS}
        onSave={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const yesRadio = screen.getByLabelText('Yes') as HTMLInputElement;
    const noRadio = screen.getByLabelText('No') as HTMLInputElement;
    expect(yesRadio.checked).toBe(true);
    expect(noRadio.checked).toBe(false);

    fireEvent.click(noRadio);
    expect(noRadio.checked).toBe(true);
    expect(yesRadio.checked).toBe(false);

    const restoreButtons = screen.getAllByRole('button', { name: /Restore Default/i });
    // First Restore Default is for Pump BG Entry Settings
    fireEvent.click(restoreButtons[0]);
    expect(yesRadio.checked).toBe(true);
  });

  it('displays Target BG Ranges in selected unit and restores defaults', () => {
    const onSave = vi.fn();
    render(
      <SettingsModal
        settings={{
          ...DEFAULT_APP_SETTINGS,
          units: GlucoseUnit.MMOL,
          targets: { veryLow: 54, low: 70, high: 180, veryHigh: 250 },
        }}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );

    const lowerInput = screen.getByLabelText(/Lower Limit/i) as HTMLInputElement;
    const beforeMealInput = screen.getByLabelText(/Before Meal/i) as HTMLInputElement;
    const afterMealInput = screen.getByLabelText(/After Meal/i) as HTMLInputElement;

    expect(lowerInput.value).toBe('3.9');
    expect(beforeMealInput.value).toBe('7.2');
    expect(afterMealInput.value).toBe('10');

    // Edit After Meal Upper Limit to 9.0 mmol/L (~162 mg/dL)
    fireEvent.change(afterMealInput, { target: { value: '9.0' } });
    expect(afterMealInput.value).toBe('9.0');

    // Switch to mg/dL and verify display converts
    fireEvent.click(screen.getByRole('button', { name: 'mg/dL' }));
    expect((screen.getByLabelText(/Lower Limit/i) as HTMLInputElement).value).toBe('70');

    // Restore Default on Target BG Ranges (second Restore Default button)
    const restoreButtons = screen.getAllByRole('button', { name: /Restore Default/i });
    fireEvent.click(restoreButtons[1]);
    expect((screen.getByLabelText(/After Meal/i) as HTMLInputElement).value).toBe('180');
    expect((screen.getByLabelText(/Before Meal/i) as HTMLInputElement).value).toBe('130');
  });

  it('updates Daily Time Ranges and restores defaults', () => {
    const onSave = vi.fn();
    render(
      <SettingsModal
        settings={DEFAULT_APP_SETTINGS}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );

    const morningSelect = screen.getByLabelText(/Morning start time/i) as HTMLSelectElement;
    expect(morningSelect.value).toBe('6');

    fireEvent.change(morningSelect, { target: { value: '0' } });
    expect(morningSelect.value).toBe('0');

    const restoreButtons = screen.getAllByRole('button', { name: /Restore Default/i });
    // Third Restore Default is for Daily Time Ranges
    fireEvent.click(restoreButtons[2]);
    expect(morningSelect.value).toBe('6');
  });

  it('updates patient metadata and calls onSave with updated settings', () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(
      <SettingsModal
        settings={DEFAULT_APP_SETTINGS}
        onSave={onSave}
        onClose={onClose}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Patient Display Name/i), {
      target: { value: 'Jane Doe' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].patient.displayName).toBe('Jane Doe');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('blocks save with an alert when target thresholds violate strict ordering or positive bounds', () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(
      <SettingsModal
        settings={{ ...DEFAULT_APP_SETTINGS, units: GlucoseUnit.MGDL }}
        onSave={onSave}
        onClose={onClose}
      />,
    );

    // veryLow <= 0
    fireEvent.change(screen.getByLabelText(/Very Low/i), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    // Restore valid veryLow, set low >= high
    fireEvent.change(screen.getByLabelText(/Very Low/i), { target: { value: '54' } });
    fireEvent.change(screen.getByLabelText(/Lower Limit/i), { target: { value: '190' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();

    // Restore low, set beforeMeal > high
    fireEvent.change(screen.getByLabelText(/Lower Limit/i), { target: { value: '70' } });
    fireEvent.change(screen.getByLabelText(/Before Meal/i), { target: { value: '200' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();

    // Fix beforeMeal <= high and verify save succeeds
    fireEvent.change(screen.getByLabelText(/Before Meal/i), { target: { value: '140' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('blocks save with an alert when Daily Time Ranges are not strictly increasing', () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(
      <SettingsModal
        settings={DEFAULT_APP_SETTINGS}
        onSave={onSave}
        onClose={onClose}
      />,
    );

    // Set Morning start >= Afternoon start (12)
    fireEvent.change(screen.getByLabelText(/Morning start time/i), {
      target: { value: '12' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('preserves canonical mg/dL targets without rounding drift when saving untouched fields in mmol/L', () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    const customTargets = { veryLow: 55, low: 73, high: 178, veryHigh: 248 };

    render(
      <SettingsModal
        settings={{
          ...DEFAULT_APP_SETTINGS,
          units: GlucoseUnit.MMOL,
          targets: customTargets,
        }}
        onSave={onSave}
        onClose={onClose}
      />,
    );

    // Toggle mmol/L -> mg/dL -> mmol/L without editing any field
    fireEvent.click(screen.getByRole('button', { name: 'mg/dL' }));
    expect((screen.getByLabelText(/Very Low/i) as HTMLInputElement).value).toBe('55');
    expect((screen.getByLabelText(/Lower Limit/i) as HTMLInputElement).value).toBe('73');
    expect((screen.getByLabelText(/After Meal/i) as HTMLInputElement).value).toBe('178');
    expect((screen.getByLabelText(/Very High/i) as HTMLInputElement).value).toBe('248');

    fireEvent.click(screen.getByRole('button', { name: 'mmol/L' }));
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].targets).toEqual(customTargets);
  });
});
