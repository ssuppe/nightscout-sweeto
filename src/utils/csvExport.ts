import Papa from 'papaparse';
import { format } from 'date-fns';
import { GlucoseUnit, getTreatmentTimestamp } from './nightscout';
import type { NightscoutEntry, NightscoutTreatment } from './nightscout';
import { formatGlucose, isValidGlucoseEntry } from './metrics';

function sanitizeCsvText(val: string | undefined | null): string {
  if (!val) return '';
  const str = String(val);
  // Prevent Excel/Sheets spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function buildEntriesCsv(entries: NightscoutEntry[], units: GlucoseUnit): string {
  const unitCol = `Glucose (${units})`;
  const fields = ['Timestamp', 'LocalTime', unitCol, 'Glucose (mg/dL)', 'Direction', 'Device'];
  const validEntries = (entries || []).filter(isValidGlucoseEntry);

  const data = [...validEntries]
    .sort((a, b) => b.date - a.date)
    .map((e) => {
      const d = new Date(e.date);
      return [
        d.toISOString(),
        format(d, 'yyyy-MM-dd HH:mm:ss'),
        formatGlucose(e.sgv, units),
        e.sgv,
        sanitizeCsvText(e.direction),
        sanitizeCsvText(e.device),
      ];
    });

  return Papa.unparse({ fields, data });
}

export function buildTreatmentsCsv(treatments: NightscoutTreatment[]): string {
  const fields = [
    'Timestamp',
    'EventType',
    'Carbs (g)',
    'Insulin (U)',
    'Temp Basal Rate (U/hr)',
    'Temp Basal (%)',
    'Duration (min)',
    'Notes',
    'EnteredBy',
  ];

  const data = [...(treatments || [])]
    .sort((a, b) => {
      const ta = getTreatmentTimestamp(a);
      const tb = getTreatmentTimestamp(b);
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    })
    .map((t) => {
      const ts = getTreatmentTimestamp(t);
      const iso = t.created_at || (Number.isFinite(ts) ? new Date(ts).toISOString() : '');
      return [
        iso,
        sanitizeCsvText(t.eventType),
        t.carbs ?? '',
        t.insulin ?? '',
        t.absolute ?? '',
        t.percent ?? '',
        t.duration ?? '',
        sanitizeCsvText(t.notes),
        sanitizeCsvText(t.enteredBy),
      ];
    });

  return Papa.unparse({ fields, data });
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
