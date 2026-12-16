import { addDays, addMonths, dayOfWeek, endOfMonth, startOfMonth, todayIso } from './date.util';

/** An inclusive `yyyy-MM-dd` range; both null = no date filter. */
export interface DateRange {
  from: string | null;
  to: string | null;
}

/** Named ranges of the Period filters, counted from today. `all` = no date filter. */
export type DatePreset =
  'all' | 'today' | 'thisWeek' | '7d' | '14d' | '30d' | 'thisMonth' | 'lastMonth' | 'nextMonth';

/** A Period filter's value: a preset, or `custom` = dates picked on the calendar. */
export type PeriodChoice = DatePreset | 'custom';

export const DATE_PRESET_LABELS: Readonly<Record<DatePreset, string>> = {
  all: 'All dates',
  today: 'Today',
  thisWeek: 'This week',
  '7d': 'Last 7 days',
  '14d': 'Last 14 days',
  '30d': 'Last 30 days',
  thisMonth: 'This month',
  lastMonth: 'Last month',
  nextMonth: 'Next month',
};

/** Label of the option that opens the calendar. */
export const CUSTOM_RANGE_LABEL = 'Custom range';

/** The dropdown options for a list of presets, with "Custom range" last. */
export function periodOptions(
  presets: readonly DatePreset[],
): readonly { key: PeriodChoice; label: string }[] {
  return [
    ...presets.map((key) => ({ key, label: DATE_PRESET_LABELS[key] })),
    { key: 'custom' as const, label: CUSTOM_RANGE_LABEL },
  ];
}

/**
 * Inclusive bounds of a preset (`all` has none). Weeks start on Monday and run to Sunday, this
 * month runs to its last day (lists of past records cut it at today themselves), and the
 * "last N days" end today.
 */
export function presetRange(preset: DatePreset, today: string = todayIso()): DateRange {
  switch (preset) {
    case 'all':
      return { from: null, to: null };
    case 'today':
      return { from: today, to: today };
    case 'thisWeek': {
      const monday = addDays(today, -((dayOfWeek(today) + 6) % 7));
      return { from: monday, to: addDays(monday, 6) };
    }
    case '7d':
      return { from: addDays(today, -6), to: today };
    case '14d':
      return { from: addDays(today, -13), to: today };
    case '30d':
      return { from: addDays(today, -29), to: today };
    case 'thisMonth':
      return { from: startOfMonth(today), to: endOfMonth(today) };
    case 'lastMonth': {
      const start = addMonths(startOfMonth(today), -1);
      return { from: start, to: endOfMonth(start) };
    }
    case 'nextMonth': {
      const start = addMonths(startOfMonth(today), 1);
      return { from: start, to: endOfMonth(start) };
    }
  }
}
