import React, { useMemo, useState } from 'react';
import { format } from 'date-fns';
import {
  Activity,
  AlertTriangle,
  Clock,
  Droplet,
  Dumbbell,
  Search,
  StickyNote,
  Syringe,
  Utensils,
  Wrench,
  X,
} from 'lucide-react';
import { GlucoseUnit } from '../utils/nightscout';
import type { NightscoutTreatment } from '../utils/nightscout';
import { formatGlucose, normalizeTreatmentGlucoseMgdl } from '../utils/metrics';

export interface HistoryViewProps {
  treatments: NightscoutTreatment[];
  units?: GlucoseUnit;
  siteUnits?: string;
}

type HistoryCategory =
  | 'bolus'
  | 'carbs'
  | 'basal'
  | 'glucose'
  | 'device'
  | 'exercise'
  | 'notes'
  | 'other';

interface CategoryConfig {
  id: HistoryCategory;
  label: string;
}

const CATEGORIES: CategoryConfig[] = [
  { id: 'bolus', label: 'Insulin / Bolus' },
  { id: 'carbs', label: 'Food / Carbs' },
  { id: 'basal', label: 'Temp Basal' },
  { id: 'glucose', label: 'BG Readings' },
  { id: 'device', label: 'Site / Sensor' },
  { id: 'exercise', label: 'Exercise' },
  { id: 'notes', label: 'Notes' },
  { id: 'other', label: 'Other' },
];

const NOTE_TRUNCATE_LENGTH = 110;
const PAGE_SIZE = 250;

function getTimestamp(t: NightscoutTreatment): number {
  if (typeof t.date === 'number' && Number.isFinite(t.date)) return t.date;
  const parsed = new Date(t.created_at).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function classifyTreatment(t: NightscoutTreatment): HistoryCategory[] {
  const cats: HistoryCategory[] = [];
  const et = (t.eventType || '').toLowerCase();

  if ((typeof t.insulin === 'number' && t.insulin > 0) || et.includes('bolus')) {
    cats.push('bolus');
  }
  if (
    (typeof t.carbs === 'number' && t.carbs > 0) ||
    et.includes('carb') ||
    et.includes('meal') ||
    et.includes('food')
  ) {
    cats.push('carbs');
  }
  if (
    et.includes('basal') ||
    typeof t.absolute === 'number' ||
    typeof t.percent === 'number'
  ) {
    cats.push('basal');
  }
  if (
    (typeof t.glucose === 'number' && t.glucose > 0) ||
    et.includes('bg') ||
    et.includes('glucose')
  ) {
    cats.push('glucose');
  }
  if (
    et.includes('site') ||
    et.includes('sensor') ||
    et.includes('insulin change') ||
    et.includes('battery') ||
    et.includes('pod') ||
    et.includes('pump') ||
    et.includes('reservoir') ||
    et.includes('alarm') ||
    et.includes('alert') ||
    et.includes('profile')
  ) {
    cats.push('device');
  }
  if (et.includes('exercise') || et.includes('workout') || et.includes('activity')) {
    cats.push('exercise');
  }
  if ((t.notes && t.notes.trim().length > 0) || et.includes('note') || et.includes('announcement')) {
    cats.push('notes');
  }

  if (cats.length === 0) {
    cats.push('other');
  }

  return cats;
}

function getPrimaryIcon(t: NightscoutTreatment): {
  icon: React.ReactNode;
  bgClass: string;
} {
  const et = (t.eventType || '').toLowerCase();
  if (et.includes('alarm') || et.includes('alert')) {
    return {
      icon: <AlertTriangle className="h-4 w-4 text-[#D44042]" />,
      bgClass: 'bg-[#FEF2F2]',
    };
  }
  if (typeof t.insulin === 'number' && t.insulin > 0) {
    return {
      icon: <Syringe className="h-4 w-4 text-[#3C90F1]" />,
      bgClass: 'bg-[#EBF4FF]',
    };
  }
  if (typeof t.carbs === 'number' && t.carbs > 0) {
    return {
      icon: <Utensils className="h-4 w-4 text-[#E87A24]" />,
      bgClass: 'bg-[#FFF8E6]',
    };
  }
  if (et.includes('basal') || typeof t.absolute === 'number' || typeof t.percent === 'number') {
    return {
      icon: <Activity className="h-4 w-4 text-[#026E4F]" />,
      bgClass: 'bg-[#EDFDF6]',
    };
  }
  if ((typeof t.glucose === 'number' && t.glucose > 0) || et.includes('bg') || et.includes('glucose')) {
    return {
      icon: <Droplet className="h-4 w-4 text-[#3C90F1]" />,
      bgClass: 'bg-[#EBF4FF]',
    };
  }
  if (
    et.includes('site') ||
    et.includes('sensor') ||
    et.includes('insulin change') ||
    et.includes('battery') ||
    et.includes('pod') ||
    et.includes('pump') ||
    et.includes('reservoir') ||
    et.includes('profile')
  ) {
    return {
      icon: <Wrench className="h-4 w-4 text-[#6B46C1]" />,
      bgClass: 'bg-[#F3EFFE]',
    };
  }
  if (et.includes('exercise') || et.includes('workout') || et.includes('activity')) {
    return {
      icon: <Dumbbell className="h-4 w-4 text-[#026E4F]" />,
      bgClass: 'bg-[#EDFDF6]',
    };
  }
  if (t.notes && t.notes.trim().length > 0) {
    return {
      icon: <StickyNote className="h-4 w-4 text-[#997100]" />,
      bgClass: 'bg-[#FEFCE8]',
    };
  }
  return {
    icon: <Clock className="h-4 w-4 text-[#64707D]" />,
    bgClass: 'bg-[#F0F4F9]',
  };
}

interface ExpandableNoteProps {
  text: string;
}

const ExpandableNote: React.FC<ExpandableNoteProps> = ({ text }) => {
  const [expanded, setExpanded] = useState(false);
  const isLong = text.length > NOTE_TRUNCATE_LENGTH;

  if (!isLong) {
    return <p className="mt-1 text-xs text-[#64707D] leading-relaxed break-words">{text}</p>;
  }

  return (
    <p className="mt-1 text-xs text-[#64707D] leading-relaxed break-words">
      {expanded ? text : `${text.slice(0, NOTE_TRUNCATE_LENGTH).trimEnd()}…`}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="ml-1.5 font-bold text-[#3C90F1] hover:underline cursor-pointer"
      >
        {expanded ? 'Show less' : 'Show more'}
      </button>
    </p>
  );
};

export const HistoryView: React.FC<HistoryViewProps> = ({
  treatments,
  units = GlucoseUnit.MGDL,
  siteUnits,
}) => {
  const [selectedCategories, setSelectedCategories] = useState<Set<HistoryCategory>>(
    () => new Set()
  );
  const [query, setQuery] = useState('');

  const [pagination, setPagination] = useState<{
    treatments: NightscoutTreatment[];
    limit: number;
  }>(() => ({ treatments, limit: PAGE_SIZE }));

  const visibleLimit = pagination.treatments === treatments ? pagination.limit : PAGE_SIZE;

  const resetPagination = () => {
    setPagination({ treatments, limit: PAGE_SIZE });
  };

  // Pre-compute category counts across all treatments in range
  const categoryCounts = useMemo(() => {
    const counts: Record<HistoryCategory, number> = {
      bolus: 0,
      carbs: 0,
      basal: 0,
      glucose: 0,
      device: 0,
      exercise: 0,
      notes: 0,
      other: 0,
    };
    for (const t of treatments) {
      const cats = classifyTreatment(t);
      for (const c of cats) {
        counts[c] += 1;
      }
    }
    return counts;
  }, [treatments]);

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hasFilter = selectedCategories.size > 0;

    return [...treatments]
      .sort((a, b) => getTimestamp(b) - getTimestamp(a))
      .filter((t) => {
        if (hasFilter) {
          const cats = classifyTreatment(t);
          const matchesAny = cats.some((c) => selectedCategories.has(c));
          if (!matchesAny) return false;
        }
        if (!q) return true;
        return (
          (t.eventType || '').toLowerCase().includes(q) ||
          (t.notes || '').toLowerCase().includes(q) ||
          (t.enteredBy || '').toLowerCase().includes(q)
        );
      });
  }, [treatments, selectedCategories, query]);

  const visibleItems = useMemo(() => sorted.slice(0, visibleLimit), [sorted, visibleLimit]);

  // Group visible events by calendar day (newest day first)
  const dayGroups = useMemo(() => {
    const groups: { dayKey: string; dayLabel: string; items: NightscoutTreatment[] }[] = [];
    const byKey = new Map<string, { dayKey: string; dayLabel: string; items: NightscoutTreatment[] }>();

    for (const t of visibleItems) {
      const ts = getTimestamp(t);
      const dt = new Date(ts);
      const isValid = ts > 0 && !Number.isNaN(dt.getTime());
      const dayKey = isValid ? format(dt, 'yyyy-MM-dd') : 'unknown';
      const dayLabel = isValid ? format(dt, 'EEEE, MMM d, yyyy') : 'Unknown Date';

      let group = byKey.get(dayKey);
      if (!group) {
        group = { dayKey, dayLabel, items: [] };
        byKey.set(dayKey, group);
        groups.push(group);
      }
      group.items.push(t);
    }

    return groups;
  }, [visibleItems]);

  const hasCheckedOptions = selectedCategories.size > 0;

  const toggleCategory = (cat: HistoryCategory) => {
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) {
        next.delete(cat);
      } else {
        next.add(cat);
      }
      return next;
    });
    resetPagination();
  };

  const handleBulkSelect = () => {
    if (hasCheckedOptions) {
      setSelectedCategories(new Set());
    } else {
      setSelectedCategories(new Set(CATEGORIES.map((c) => c.id)));
    }
    resetPagination();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[3fr_1fr] gap-6 items-start">
      {/* Left Column (3fr): Glooko Date-Grouped History List */}
      <div className="min-w-0">
        {dayGroups.length === 0 ? (
          <div className="bg-white rounded-[5px] border border-[#E2E6EC] p-12 text-center">
            <p className="text-sm font-medium text-[#64707D]">
              No matching history events in this date range.
            </p>
            {(hasCheckedOptions || query.trim().length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategories(new Set());
                  setQuery('');
                  resetPagination();
                }}
                className="mt-3 text-xs font-bold text-[#3C90F1] hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <div className="rounded-[5px] border border-[#E2E6EC] overflow-hidden bg-white">
            {dayGroups.map((group) => (
              <section key={group.dayKey} aria-label={group.dayLabel}>
                <div
                  data-testid="history-day-header"
                  className="px-5 py-2.5 bg-[#F5F6FA] border-b border-[#E2E6EC] flex items-center justify-between"
                >
                  <h3 className="text-sm font-bold text-[#161C22]">{group.dayLabel}</h3>
                  <span className="text-xs text-[#64707D] tabular-nums">
                    {group.items.length} {group.items.length === 1 ? 'event' : 'events'}
                  </span>
                </div>

                <div className="divide-y divide-[#EDF0F5]">
                  {group.items.map((t, idx) => {
                    const ts = getTimestamp(t);
                    const dt = new Date(ts);
                    const timeStr =
                      ts > 0 && !Number.isNaN(dt.getTime()) ? format(dt, 'h:mm a') : t.created_at;
                    const { icon, bgClass } = getPrimaryIcon(t);
                    const hasBasalValue =
                      typeof t.absolute === 'number' || typeof t.percent === 'number';
                    const hasGlucose =
                      typeof t.glucose === 'number' && Number.isFinite(t.glucose) && t.glucose > 0;
                    const formattedGlucose = hasGlucose
                      ? formatGlucose(
                          normalizeTreatmentGlucoseMgdl(t.glucose as number, t.units, siteUnits),
                          units
                        )
                      : null;

                    return (
                      <div
                        key={t._id || `${t.created_at}-${t.eventType}-${idx}`}
                        className="px-5 py-4 bg-white hover:bg-[#FAFBFD] transition-colors border-b border-[#EDF0F5] last:border-b-[#E2E6EC]"
                      >
                        <div className="flex items-start gap-3">
                          {/* 32x32 Event Icon */}
                          <div
                            className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 ${bgClass}`}
                            aria-hidden="true"
                          >
                            {icon}
                          </div>

                          {/* Event Description */}
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-bold text-[#161C22]">
                              {t.eventType || 'Event'}
                            </div>

                            {/* Values Row */}
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                              {typeof t.insulin === 'number' && t.insulin > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#EBF4FF] text-[#1E5AA8] font-bold tabular-nums">
                                  {t.insulin} U
                                </span>
                              )}
                              {typeof t.carbs === 'number' && t.carbs > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#FFF8E6] text-[#997100] font-bold tabular-nums">
                                  {t.carbs} g
                                </span>
                              )}
                              {typeof t.absolute === 'number' && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#EDFDF6] text-[#026E4F] font-bold tabular-nums">
                                  {t.absolute} U/hr{t.duration ? ` (${t.duration} min)` : ''}
                                </span>
                              )}
                              {typeof t.percent === 'number' && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#EDFDF6] text-[#026E4F] font-bold tabular-nums">
                                  {t.percent > 0 ? `+${t.percent}%` : `${t.percent}%`}
                                  {t.duration ? ` (${t.duration} min)` : ''}
                                </span>
                              )}
                              {formattedGlucose !== null && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#F0F4F9] text-[#161C22] font-bold tabular-nums">
                                  {formattedGlucose} {units}
                                </span>
                              )}
                              {!hasBasalValue && typeof t.duration === 'number' && t.duration > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#F0F4F9] text-[#64707D] font-medium tabular-nums">
                                  {t.duration} min
                                </span>
                              )}
                            </div>

                            {/* Notes */}
                            {t.notes && t.notes.trim().length > 0 && (
                              <ExpandableNote text={t.notes.trim()} />
                            )}
                          </div>

                          {/* Right Metadata: Time & Source */}
                          <div className="flex flex-col items-end flex-shrink-0 text-right ml-2">
                            <span className="text-xs font-medium text-[#64707D] tabular-nums whitespace-nowrap">
                              {timeStr}
                            </span>
                            {t.enteredBy && (
                              <span className="text-[11px] text-[#9BA5B1] mt-0.5 whitespace-nowrap">
                                {t.enteredBy}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}

            {sorted.length > visibleLimit && (
              <div className="px-5 py-3 bg-[#FAFBFD] border-t border-[#E2E6EC] flex flex-wrap items-center justify-between gap-2 text-xs text-[#64707D]">
                <span>
                  Showing {visibleItems.length} of {sorted.length} events.
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPagination({
                      treatments,
                      limit: visibleLimit + PAGE_SIZE,
                    })
                  }
                  className="font-bold text-[#3C90F1] hover:underline cursor-pointer"
                >
                  Load more events
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Column (1fr): Glooko HistoryFilter Sidebar Card */}
      <aside
        aria-label="History Filters"
        className="bg-white border border-[#E2E6EC] rounded-[4px] p-6 h-fit lg:sticky lg:top-6"
      >
        <h2 className="text-sm font-bold text-[#161C22] mb-3">Filters</h2>

        {/* Search Input */}
        <div className="relative mb-4">
          <Search className="h-4 w-4 text-[#9BA5B1] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              resetPagination();
            }}
            placeholder="Search events or notes..."
            className="w-full rounded border border-[#BFC6D1] pl-8 pr-7 py-1.5 text-xs text-[#161C22] focus:border-[#3C90F1] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery('');
                resetPagination();
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9BA5B1] hover:text-[#161C22] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Category Checkboxes */}
        <div className="space-y-2.5">
          {CATEGORIES.map((c) => {
            const count = categoryCounts[c.id];
            const checked = selectedCategories.has(c.id);
            return (
              <label
                key={c.id}
                className="flex items-center justify-between gap-2 text-xs text-[#161C22] cursor-pointer select-none"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCategory(c.id)}
                    className="h-4 w-4 rounded border-[#BFC6D1] accent-[#3C90F1] cursor-pointer"
                  />
                  <span className="truncate font-medium">{c.label}</span>
                </span>
                <span className="text-[11px] text-[#9BA5B1] tabular-nums">{count}</span>
              </label>
            );
          })}
        </div>

        {/* Glooko Bulk Select Link */}
        <div className="pt-4 mt-4 border-t border-[#EDF0F5] flex items-center justify-between">
          <button
            type="button"
            onClick={handleBulkSelect}
            className="text-xs font-semibold text-[#3C90F1] hover:underline cursor-pointer"
          >
            {hasCheckedOptions ? 'Clear All' : 'Select All'}
          </button>
          <span className="text-[11px] text-[#64707D] tabular-nums">
            {sorted.length} of {treatments.length}
          </span>
        </div>
      </aside>
    </div>
  );
};
