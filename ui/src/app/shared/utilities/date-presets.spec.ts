import { CUSTOM_RANGE_LABEL, periodOptions, presetRange } from './date-presets';

describe('date presets', () => {
  // Wednesday 16 December 2026
  const today = '2026-12-16';

  it('gives no dates for all and one day for today', () => {
    expect(presetRange('all', today)).toEqual({ from: null, to: null });
    expect(presetRange('today', today)).toEqual({ from: today, to: today });
  });

  it('counts the last N days back from today, today included', () => {
    expect(presetRange('7d', today)).toEqual({ from: '2026-12-10', to: today });
    expect(presetRange('14d', today)).toEqual({ from: '2026-12-03', to: today });
    expect(presetRange('30d', today)).toEqual({ from: '2026-11-17', to: today });
  });

  it('runs a week from Monday to Sunday', () => {
    expect(presetRange('thisWeek', today)).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(presetRange('thisWeek', '2026-12-20')).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(presetRange('thisWeek', '2026-12-14')).toEqual({ from: '2026-12-14', to: '2026-12-20' });
  });

  it('covers whole months, across the year end', () => {
    expect(presetRange('thisMonth', today)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(presetRange('lastMonth', today)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(presetRange('nextMonth', today)).toEqual({ from: '2027-01-01', to: '2027-01-31' });
    expect(presetRange('lastMonth', '2027-03-31')).toEqual({
      from: '2027-02-01',
      to: '2027-02-28',
    });
  });

  it('lists the presets with "Custom range" last', () => {
    expect(periodOptions(['today', '7d'])).toEqual([
      { key: 'today', label: 'Today' },
      { key: '7d', label: 'Last 7 days' },
      { key: 'custom', label: CUSTOM_RANGE_LABEL },
    ]);
  });
});
