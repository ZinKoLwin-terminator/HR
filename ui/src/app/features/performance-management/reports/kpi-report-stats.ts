import {
  KpiAchievementRow,
  KpiDepartmentReport,
  KpiEmployeeReport,
  KpiPeriodSummary,
  KpiRankingRow,
  KpiTargetVsActualRow,
} from '../../../core/models/kpi-insight.models';
import { fixed2, scoreText } from '../dashboard/kpi-dashboard-views';

/** One of the four tiles above a report's table. */
export interface KpiReportStat {
  label: string;
  value: string;
  hint: string;
}

/**
 * The tiles summarise what the server returned. The employee and department reports carry the
 * server's own totals; the other reports are summarised from the rows on screen, and say so when
 * the report has more rows than the page holds.
 */
const pageNote = (shown: number, total: number) => (shown < total ? ' · this page' : '');

const pct = (value: number | null) => (value === null ? '—' : `${fixed2(value)}%`);

/** Mean of `value` weighted by `weight`, over the rows that have both; null when none has. */
function weightedMean<T>(
  rows: readonly T[],
  value: (r: T) => number | null,
  weight: (r: T) => number,
): number | null {
  let sum = 0;
  let count = 0;
  for (const row of rows) {
    const v = value(row);
    const w = weight(row);
    if (v === null || w <= 0) continue;
    sum += v * w;
    count += w;
  }
  return count ? sum / count : null;
}

const list = (values: readonly string[], max = 3) => {
  const unique = [...new Set(values)];
  return unique.length > max
    ? `${unique.slice(0, max).join(', ')} +${unique.length - max}`
    : unique.join(', ');
};

export function summaryStats(rows: readonly KpiPeriodSummary[], total: number): KpiReportStat[] {
  const note = pageNote(rows.length, total);
  const scorecards = rows.reduce((s, r) => s + r.scorecards, 0);
  const finalized = rows.reduce((s, r) => s + r.finalized, 0);
  const latest = [...rows].sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  return [
    { label: 'Periods', value: String(total), hint: 'Matching the filters' },
    { label: 'Scorecards', value: String(scorecards), hint: `${finalized} finalized${note}` },
    {
      label: 'Average score',
      value: scoreText(
        weightedMean(
          rows,
          (r) => r.averageScore,
          (r) => r.finalized,
        ),
      ),
      hint: `Finalized scorecards${note}`,
    },
    {
      label: 'Latest completion',
      value: latest ? pct(latest.completionRatePct) : '—',
      hint: latest ? latest.periodName : 'No period',
    },
  ];
}

export function employeeStats(r: KpiEmployeeReport): KpiReportStat[] {
  return [
    { label: 'Employee', value: r.employeeName, hint: r.employeeCode },
    { label: 'Scorecards', value: String(r.scorecards.total), hint: 'Matching the filters' },
    { label: 'Finalized', value: String(r.finalized), hint: 'Counted in the average' },
    { label: 'Average score', value: scoreText(r.averageScore), hint: 'Finalized scorecards' },
  ];
}

export function departmentStats(r: KpiDepartmentReport): KpiReportStat[] {
  const rate = r.scorecards ? (r.finalized / r.scorecards) * 100 : null;
  return [
    { label: 'Department', value: r.departmentName, hint: r.period?.name ?? 'No period' },
    { label: 'Scorecards', value: String(r.scorecards), hint: 'In the period' },
    {
      label: 'Finalized',
      value: String(r.finalized),
      hint: rate === null ? 'No scorecards' : `${pct(rate)} of the scorecards`,
    },
    { label: 'Average score', value: scoreText(r.averageScore), hint: 'Finalized scorecards' },
  ];
}

export function rankingStats(
  rows: readonly KpiRankingRow[],
  total: number,
  firstPage: boolean,
): KpiReportStat[] {
  const note = pageNote(rows.length, total);
  const top = firstPage ? rows[0] : undefined;
  return [
    { label: 'Ranked scorecards', value: String(total), hint: 'Finalized only' },
    {
      label: 'Top score',
      value: top ? fixed2(top.overallScore) : '—',
      hint: top ? top.employeeName : 'On the first page',
    },
    {
      label: 'Average score',
      value: scoreText(
        weightedMean(
          rows,
          (r) => r.overallScore,
          () => 1,
        ),
      ),
      hint: `Of the ranked scorecards${note}`,
    },
    {
      label: 'Departments',
      value: String(new Set(rows.map((r) => r.departmentId)).size),
      hint: `Represented${note}`,
    },
  ];
}

export function achievementStats(
  rows: readonly KpiAchievementRow[],
  total: number,
): KpiReportStat[] {
  const note = pageNote(rows.length, total);
  const below = rows.filter(
    (r) => r.averageAchievementPct !== null && r.averageAchievementPct < 100,
  );
  return [
    { label: 'KPIs', value: String(total), hint: 'KPI templates' },
    {
      label: 'Assignments',
      value: String(rows.reduce((s, r) => s + r.assigned, 0)),
      hint: `${rows.reduce((s, r) => s + r.counted, 0)} counted${note}`,
    },
    {
      label: 'Average achievement',
      value: pct(
        weightedMean(
          rows,
          (r) => r.averageAchievementPct,
          (r) => r.counted,
        ),
      ),
      hint: `Finalized scorecards${note}`,
    },
    {
      label: 'Below 100% on average',
      value: String(below.length),
      hint: below.length ? list(below.map((r) => r.kpiCode)) : `None${note}`,
    },
  ];
}

export function targetStats(rows: readonly KpiTargetVsActualRow[], total: number): KpiReportStat[] {
  const note = pageNote(rows.length, total);
  const measured = rows.filter((r) => r.achievementPct !== null);
  const met = measured.filter((r) => (r.achievementPct ?? 0) >= 100);
  const below = measured.filter((r) => (r.achievementPct ?? 0) < 100);
  return [
    {
      label: 'KPI lines',
      value: String(total),
      hint: `${new Set(rows.map((r) => r.employeeId)).size} employees${note}`,
    },
    {
      label: 'Met or beat target',
      value: String(met.length),
      hint: `of ${measured.length} measured lines${note}`,
    },
    {
      label: 'Below target',
      value: String(below.length),
      hint: below.length ? list(below.map((r) => r.kpiCode)) : `None${note}`,
    },
    {
      label: 'Average achievement',
      value: pct(
        weightedMean(
          measured,
          (r) => r.achievementPct,
          () => 1,
        ),
      ),
      hint: `Unweighted${note}`,
    },
  ];
}
