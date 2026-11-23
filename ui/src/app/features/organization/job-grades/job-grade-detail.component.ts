import { Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { catchError, map, of } from 'rxjs';
import { APP_CONFIG } from '../../../core/configuration/app-config';
import { JobGrade, Position } from '../../../core/models/organization.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import {
  JobGradeDataService,
  PositionDataService,
} from '../../../core/services/data/organization-data.services';
import { readAllPages } from '../../../shared/utilities/paged-query';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrgLookups, nameMap } from '../organization-lookups';
import { RECORD_DETAIL_IMPORTS, RecordDetailPageBase } from '../record-detail-page.base';
import { RecordDetailView, RelatedLoader } from '../record-pages.models';
import { compactAmount, gradeBandNote } from './job-grade-ladder';

/** A grade on the comparison chart: its bar as percent of the chart width. */
interface BandRow {
  grade: JobGrade;
  current: boolean;
  left: number;
  width: number;
}

/**
 * One job grade: its salary band against the neighbouring grades, the full grade ladder and the
 * positions on it.
 */
@Component({
  selector: 'app-job-grade-detail',
  imports: RECORD_DETAIL_IMPORTS,
  templateUrl: './job-grade-detail.component.html',
  styleUrls: ['../record-detail.scss', './job-grade-detail.component.scss'],
})
export class JobGradeDetailComponent extends RecordDetailPageBase<JobGrade, Position> {
  protected readonly service = inject(JobGradeDataService);
  private readonly positions = inject(PositionDataService);
  private readonly config = inject(APP_CONFIG);
  private readonly settings = inject(AppSettingsService);
  protected readonly meta = {
    label: 'Job grade',
    listRoute: '/organization/job-grades',
    icon: 'military_tech',
  };

  protected override readonly loadRelated: RelatedLoader<Position> = (id) =>
    readAllPages(
      (r) => this.positions.query(r),
      { filters: { jobGradeId: id }, sort: { active: 'title', direction: 'asc' } },
      1000,
    ).pipe(map((r) => r.items));

  /** Every grade with its salary band, most junior first (for the ladder and the pager). */
  private readonly allGrades = rxResource({
    params: () => ({ id: this.recordId(), status: this.current()?.status }),
    stream: () =>
      readAllPages(
        (r) => this.service.query(r),
        { sort: { active: 'level', direction: 'asc' } },
        200,
      ).pipe(
        map((r) => [...r.items].sort((a, b) => a.level - b.level)),
        catchError(() => of([] as JobGrade[])),
      ),
  });
  protected readonly grades = computed(() => safeValue(this.allGrades) ?? []);
  protected readonly ladder = computed(() => [...this.grades()].reverse());

  private readonly amount = computed(
    () => new Intl.NumberFormat(this.config.locale, { maximumFractionDigits: 0 }),
  );
  protected readonly currency = computed(() => this.settings.currencyCode());

  /** Position of this grade in the ladder, for "1 / 9" and the previous / next links. */
  protected readonly place = computed(() => {
    const list = this.grades();
    const index = list.findIndex((g) => g.id === this.recordId());
    return index < 0
      ? null
      : {
          index,
          total: list.length,
          previous: list[index - 1] ?? null,
          next: list[index + 1] ?? null,
        };
  });

  /** Active employees on positions of this grade; null without employees:View. */
  protected readonly employeeCount = computed(() => {
    const l = safeValue(this.lookups);
    if (!l || !this.canSeeEmployees()) return null;
    const positionIds = new Set(
      l.positions.filter((p) => p.jobGradeId === this.recordId()).map((p) => p.id),
    );
    return l.employeeRecords.filter(
      (e) =>
        positionIds.has(e.positionId) &&
        e.employmentStatus !== 'Resigned' &&
        e.employmentStatus !== 'Terminated',
    ).length;
  });

  protected readonly band = computed(() => {
    const g = this.current();
    if (!g) return null;
    const spread = Math.max(0, g.maxSalary - g.minSalary);
    return {
      midpoint: (g.minSalary + g.maxSalary) / 2,
      spread,
      spreadPercent: g.minSalary > 0 ? Math.round((spread / g.minSalary) * 100) : null,
    };
  });

  /** This grade with the grades just above and below, on one shared scale (senior first). */
  protected readonly neighbours = computed<{ rows: BandRow[]; note: string } | null>(() => {
    const g = this.current();
    const place = this.place();
    if (!g || !place) return null;
    const above = place.next;
    const below = place.previous;
    const list = [above, g, below].filter((x): x is JobGrade => x !== null);
    const low = Math.min(...list.map((x) => x.minSalary));
    const high = Math.max(...list.map((x) => x.maxSalary));
    // A little room on the left so the lowest bar does not start at the edge.
    const start = Math.max(0, low - (high - low) * 0.08);
    const scale = high - start || 1;
    return {
      rows: list.map((x) => {
        const left = ((x.minSalary - start) / scale) * 100;
        const width = Math.max(((x.maxSalary - x.minSalary) / scale) * 100, 2);
        return { grade: x, current: x.id === g.id, left, width };
      }),
      note: gradeBandNote(g, below, above, (n) => `${this.currency()} ${this.money(n)}`),
    };
  });

  /** The Positions tab: each position with its people and its share of the grade's people. */
  protected readonly positionRows = computed(() => {
    const l = safeValue(this.lookups);
    const department = nameMap(l?.departments ?? [], (d) => d.name);
    const perPosition = new Map<number, number>();
    for (const e of l?.employeeRecords ?? []) {
      if (e.employmentStatus !== 'Resigned' && e.employmentStatus !== 'Terminated') {
        perPosition.set(e.positionId, (perPosition.get(e.positionId) ?? 0) + 1);
      }
    }
    const total = this.employeeCount() ?? 0;
    return this.related()
      .map((position) => {
        const employees = perPosition.get(position.id) ?? 0;
        return {
          position,
          department: department(position.departmentId),
          employees,
          share: total > 0 ? Math.round((employees / total) * 100) : 0,
        };
      })
      .sort(
        (a, b) => b.employees - a.employees || a.position.title.localeCompare(b.position.title),
      );
  });

  protected money(value: number): string {
    return this.amount().format(value);
  }

  protected short(value: number): string {
    return compactAmount(value);
  }

  protected view(g: JobGrade, l: OrgLookups): RecordDetailView<Position> {
    const departmentName = nameMap(l.departments, (d) => d.name);
    return {
      name: g.name,
      code: g.code,
      cards: [],
      glance: [],
      statusText: {
        active: 'Positions can be placed on this grade.',
        inactive: "Inactive grades can't be picked for new positions.",
      },
      missing: g.description?.trim() ? [] : ['description'],
      related: {
        title: 'Positions',
        singular: 'position',
        icon: 'work',
        columns: [
          { key: 'code', header: 'Code', type: 'code', width: '110px', nowrap: true },
          { key: 'title', header: 'Position', subtitle: (p) => departmentName(p.departmentId) },
          {
            key: 'headcount',
            header: 'Approved',
            type: 'number',
            align: 'end',
            hideBelow: 'sm',
          },
          { key: 'status', header: 'Status', type: 'status' },
        ],
        searchText: (p) => [p.code, p.title],
        rowLabel: (p) => p.title,
        rowLink: (p) => ['/organization/positions', p.id],
        manage: { label: 'Manage positions', route: ['/organization/positions'] },
      },
    };
  }
}
