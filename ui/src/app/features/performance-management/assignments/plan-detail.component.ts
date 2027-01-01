import { DecimalPipe } from '@angular/common';
import {
  Component,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { Observable, catchError, filter, finalize, forkJoin, map, of, switchMap, tap } from 'rxjs';
import { isAppError } from '../../../core/models/common.models';
import { fullName } from '../../../core/models/employee.models';
import {
  KpiTemplate,
  RatingBand,
  ScorecardDetail,
  ScorecardItem,
  ScorecardItemUpdate,
} from '../../../core/models/kpi.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { EmployeeDataService } from '../../../core/services/data/employee-data.service';
import {
  KpiTemplateDataService,
  RatingBandDataService,
  ScorecardDataService,
} from '../../../core/services/data/kpi-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { KPI_WEIGHT_TOTAL, sumKpiWeights } from '../../../core/utilities/kpi-calculation';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import {
  EntityFormDialogData,
  FieldConfig,
  FormValues,
} from '../../../shared/components/crud/crud.models';
import { EntityFormDialogComponent } from '../../../shared/components/crud/entity-form-dialog.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService } from '../../organization/organization-lookups';
import { RatingBandScaleComponent } from '../rating-bands/rating-band-scale.component';
import { scaleBands, toneColor, toneInk } from '../rating-bands/rating-band-view';
import { templateFitsDepartment } from '../shared/assignment-rows';
import {
  achievementTone,
  historyEntries,
  howScored,
  isCapped,
  itemActual,
  itemTarget,
  labelTone,
  longDate,
  planBanner,
  pointsTotal,
  scoreNote,
  stampText,
  statusMeta,
  workflowSteps,
} from './assignment-view';

/** The plan can be finalized only when the weights add up to exactly 100%. */
export const canFinalizePlan = (items: readonly Pick<ScorecardItem, 'weight'>[]): boolean =>
  items.length > 0 && sumKpiWeights(items.map((i) => i.weight)) === KPI_WEIGHT_TOTAL;

/** A plan can still be changed (KPIs edited, added, finalized) in a Draft or Active period. */
export const periodAcceptsPlanChanges = (card: Pick<ScorecardDetail, 'periodStatus'>): boolean =>
  card.periodStatus === 'Draft' || card.periodStatus === 'Active';

/** What an item edit sends, from the form values and the item's own `rowVersion`. */
export function itemUpdateFrom(values: FormValues, item: ScorecardItem): ScorecardItemUpdate {
  const sortOrder = values['sortOrder'];
  return {
    target: Number(values['target']),
    weight: Number(values['weight']),
    startDate: String(values['startDate']),
    endDate: String(values['endDate']),
    sortOrder:
      sortOrder === null || sortOrder === undefined || sortOrder === ''
        ? undefined
        : Number(sortOrder),
    rowVersion: item.rowVersion,
  };
}

/** The item edit form. `others` is the weight of the other KPIs of the plan. */
export function itemFields(item: ScorecardItem, others: number): FieldConfig[] {
  const room = Math.max(0, sumKpiWeights([KPI_WEIGHT_TOTAL, -others]));
  return [
    {
      key: 'target',
      label: 'Target',
      type: 'number',
      required: true,
      min: 0,
      hint: item.unit ? `In ${item.unit}` : undefined,
    },
    {
      key: 'weight',
      label: 'Weight (%)',
      type: 'number',
      required: true,
      min: 0.01,
      max: KPI_WEIGHT_TOTAL,
      hint: `At most ${room}%: the other KPIs add up to ${others}%`,
      rule: (v) => {
        const weight = Number(v['weight']);
        if (v['weight'] === null || v['weight'] === '' || !Number.isFinite(weight)) return null;
        const total = sumKpiWeights([others, weight]);
        return total > KPI_WEIGHT_TOTAL
          ? `The KPI weights would add up to ${total}%; they cannot exceed 100%.`
          : null;
      },
    },
    { key: 'startDate', label: 'Start date', type: 'date', required: true },
    {
      key: 'endDate',
      label: 'End date',
      type: 'date',
      required: true,
      hint: 'Within the evaluation period',
      rule: (v) =>
        v['startDate'] && v['endDate'] && String(v['endDate']) < String(v['startDate'])
          ? 'Must be on or after the start date.'
          : null,
    },
    {
      key: 'sortOrder',
      label: 'Sort order',
      type: 'number',
      min: 0,
      max: 32767,
      hint: 'Lower numbers come first',
    },
  ];
}

/**
 * Why a weight typed in the plan table cannot be saved, or null. `others` is the weight of the
 * other KPIs of the plan.
 */
export function inlineWeightError(text: string, others: number): string | null {
  const t = text.trim();
  const weight = Number(t);
  if (t === '' || !Number.isFinite(weight)) return 'Enter a weight.';
  if (!(weight > 0 && weight <= KPI_WEIGHT_TOTAL)) {
    return 'The weight must be greater than 0 and at most 100.';
  }
  if (Math.abs(weight * 100 - Math.round(weight * 100)) > 1e-6) {
    return 'Use at most 2 decimal places.';
  }
  const total = sumKpiWeights([others, weight]);
  return total > KPI_WEIGHT_TOTAL
    ? `The KPI weights would add up to ${total}%; they cannot exceed 100%.`
    : null;
}

/** The weight a KPI added from a chip gets: its default, or what is left if that is less. */
export function addedWeight(template: Pick<KpiTemplate, 'defaultWeight'>, total: number): number {
  return Math.min(template.defaultWeight, sumKpiWeights([KPI_WEIGHT_TOTAL, -total]));
}

/**
 * One scorecard's plan. The workflow steps and a banner say where it stands; the KPI table shows
 * how each KPI is scored and, once results are in, the achievement and points; the side shows the
 * overall score on the rating scale and the facts. While the scorecard is in Planning HR can
 * change weights in the table, add KPIs from chips, edit or remove a KPI, finalize the plan (only
 * at exactly 100% weight) or delete the scorecard. Every write sends the `rowVersion` of the
 * latest answer (the actions wait while a write or a reload runs); a conflict shows the server's
 * message with a Reload button.
 */
@Component({
  selector: 'app-plan-detail',
  imports: [
    AppDatePipe,
    AvatarComponent,
    DecimalPipe,
    EmptyStateComponent,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    MatTooltipModule,
    RatingBandScaleComponent,
    RouterLink,
  ],
  templateUrl: './plan-detail.component.html',
  styleUrls: ['./plan-detail.component.scss', './plan-detail-responsive.component.scss'],
})
export class PlanDetailComponent {
  /** `:id` route parameter. */
  readonly id = input.required<string>();

  private readonly scorecards = inject(ScorecardDataService);
  private readonly employees = inject(EmployeeDataService);
  private readonly templatesApi = inject(KpiTemplateDataService);
  private readonly bandsApi = inject(RatingBandDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly printer = inject(PrintService);
  private readonly injector = inject(Injector);

  /** UX only (the server enforces): add needs Create, edit/remove/finalize Edit, delete Delete. */
  protected readonly canCreate = computed(() => this.permissions.can('kpi-setup:Create'));
  protected readonly canEdit = computed(() => this.permissions.can('kpi-setup:Edit'));
  protected readonly canDelete = computed(() => this.permissions.can('kpi-setup:Delete'));

  /** Set when a write answers 409 (a stale `rowVersion` or a status that moved on). */
  protected readonly conflict = signal('');
  /** A write is running: the actions wait, so the next write uses the version it answers with. */
  private readonly writing = signal(false);

  protected readonly detail = rxResource({
    params: () => Number(this.id()),
    stream: ({ params }) => this.scorecards.getById(params),
  });
  protected readonly card = computed<ScorecardDetail | null>(() => safeValue(this.detail) ?? null);
  protected readonly busy = computed(() => this.writing() || this.detail.isLoading());
  protected readonly notFound = computed(() => {
    const error = this.detail.error();
    const cause = error instanceof Error ? error.cause : error;
    return isAppError(cause) && cause.code === 'NotFound';
  });
  protected readonly loadError = computed(() =>
    this.detail.error() ? errorMessage(this.detail.error()) : '',
  );

  /** The plan can be changed only while the scorecard is in Planning. */
  protected readonly editable = computed(() => this.card()?.status === 'Planning');
  /** ... and, for everything but deleting it, while the period is Draft or Active. */
  protected readonly planOpen = computed(() => {
    const card = this.card();
    return !!card && periodAcceptsPlanChanges(card);
  });
  /** Weights, targets and KPIs can be changed here. */
  protected readonly changeable = computed(
    () => this.editable() && this.planOpen() && this.canEdit(),
  );
  protected readonly total = computed(() =>
    sumKpiWeights(this.card()?.items.map((i) => i.weight) ?? []),
  );
  protected readonly finalizable = computed(() => canFinalizePlan(this.card()?.items ?? []));
  /** Results columns carry something once the plan is past Planning. */
  protected readonly points = computed(() => pointsTotal(this.card()?.items ?? []));

  /**
   * The employee's current manager: who will review the scorecard once the plan is finalized.
   * Undefined while unknown (no employee access); null when the employee has no manager.
   */
  private readonly manager = rxResource({
    // Only roles that can read employees ask (others would get a 403): the name stays unknown.
    params: () =>
      this.editable() && this.permissions.can('employees:View')
        ? this.card()?.employeeId
        : undefined,
    stream: ({ params }) =>
      this.employees.getById(params).pipe(
        switchMap((employee) =>
          employee.managerId === null
            ? of<string | null>(null)
            : this.employees.getById(employee.managerId).pipe(map((m) => fullName(m))),
        ),
        catchError(() => of<string | null | undefined>(undefined)),
      ),
  });
  protected readonly managerName = computed(() => safeValue(this.manager) ?? null);
  /** The reviewer, or (in Planning) who it will be. */
  protected readonly reviewer = computed(
    () => this.card()?.reviewerName ?? (this.editable() ? this.managerName() : null),
  );

  /** The templates to add from, while KPIs can be added. */
  private readonly templates = rxResource({
    params: () => (this.changeable() && this.canCreate() ? true : undefined),
    stream: () =>
      forkJoin({
        templates: this.templatesApi.getAll(),
        departments: this.lookupService.organization().pipe(map((o) => o.departments)),
      }).pipe(catchError(() => of(null))),
  });
  /** Active templates that fit the employee's department and are not on the plan yet. */
  protected readonly addable = computed(() => {
    const card = this.card();
    const l = safeValue(this.templates);
    if (!card || !l) return [];
    const names = new Map(l.departments.map((d) => [d.id, d.name]));
    const held = new Set(card.items.map((i) => i.templateId));
    return l.templates.filter(
      (t) =>
        t.status === 'Active' &&
        !held.has(t.id) &&
        templateFitsDepartment(t, card.departmentName, names),
    );
  });
  protected readonly room = computed(() => sumKpiWeights([KPI_WEIGHT_TOTAL, -this.total()]));

  /** The rating bands, for the score's colour and the scale (none when they cannot be read). */
  private readonly bands = rxResource({
    stream: () => this.bandsApi.getAll().pipe(catchError(() => of([] as RatingBand[]))),
  });
  protected readonly scale = computed(() => scaleBands(safeValue(this.bands) ?? []));

  protected readonly steps = computed(() => {
    const card = this.card();
    return card ? workflowSteps(card, this.reviewer()) : [];
  });
  protected readonly banner = computed(() => {
    const card = this.card();
    return card ? planBanner(card, this.total(), this.planOpen(), this.reviewer()) : null;
  });
  protected readonly history = computed(() => historyEntries(this.card()?.history ?? []));
  protected readonly note = computed(() => {
    const card = this.card();
    return card ? scoreNote(card) : '';
  });

  protected readonly meta = statusMeta;
  protected readonly how = howScored;
  protected readonly target = itemTarget;
  protected readonly actual = itemActual;
  protected readonly capped = isCapped;
  protected readonly tone = achievementTone;
  protected readonly long = longDate;
  protected readonly stamp = stampText;

  protected bandStyle(label: string | null): Record<string, string> | null {
    const tone = labelTone(label, safeValue(this.bands) ?? []);
    return tone ? { 'background-color': toneColor(tone), color: toneInk(tone) } : null;
  }

  protected addedWeightOf(t: KpiTemplate): number {
    return addedWeight(t, this.total());
  }

  protected reload(): void {
    this.conflict.set('');
    this.detail.reload();
  }

  /** True while the print sheet is shown (between Print and the end of the browser dialog). */
  protected readonly printing = signal(false);
  protected readonly printedOn = new Date();

  /** Lays out the designed print sheet, then opens the browser's print dialog. */
  constructor() {
    this.printer.afterPrint$.pipe(takeUntilDestroyed()).subscribe(() => this.printing.set(false));
  }

  protected print(): void {
    this.printing.set(true);
    afterNextRender(() => this.printer.print(), { injector: this.injector });
  }

  /** Runs one write; the actions stay disabled until it answers. */
  private write<T>(call: Observable<T>): Observable<T> {
    this.writing.set(true);
    return call.pipe(finalize(() => this.writing.set(false)));
  }

  /** A conflict shows the server's message and offers Reload; anything else is a toast. */
  private fail(error: unknown): void {
    if (isAppError(error) && error.code === 'Conflict') {
      this.conflict.set(error.message);
    } else {
      this.toast.error(error);
    }
  }

  /** After a write: say so and read the plan again (new totals and row versions). */
  private done(message: string): void {
    this.conflict.set('');
    this.toast.success(message);
    this.detail.reload();
  }

  /** Saves a weight typed in the table (on change: Enter or leaving the field). */
  protected saveWeight(card: ScorecardDetail, item: ScorecardItem, input: HTMLInputElement): void {
    const text = input.value;
    if (Number(text) === item.weight) return;
    const others = sumKpiWeights(card.items.filter((i) => i.id !== item.id).map((i) => i.weight));
    const problem = inlineWeightError(text, others);
    if (problem) {
      this.toast.error(problem);
      input.value = String(item.weight);
      return;
    }
    const weight = Number(text);
    this.write(
      this.scorecards.updateItem(item.id, {
        target: item.target,
        weight,
        startDate: item.startDate,
        endDate: item.endDate,
        rowVersion: item.rowVersion,
      }),
    ).subscribe({
      next: () => this.done(`${item.kpiName} weight set to ${weight}%.`),
      error: (e: unknown) => {
        input.value = String(item.weight);
        this.fail(e);
      },
    });
  }

  /** Adds one KPI from its chip, at its default weight (or what is left). */
  protected addKpi(card: ScorecardDetail, template: KpiTemplate): void {
    const weight = addedWeight(template, this.total());
    if (weight <= 0) return;
    this.write(
      this.scorecards.assign({
        employeeId: card.employeeId,
        periodId: card.periodId,
        items: [{ templateId: template.id, weight }],
      }),
    ).subscribe({
      next: (result) => {
        this.conflict.set('');
        this.toast.success(`${template.name} added at ${weight}%.`);
        // The answer is the whole scorecard with its new row version.
        this.detail.set(result.scorecard);
      },
      error: (e: unknown) => this.fail(e),
    });
  }

  protected editItem(card: ScorecardDetail, item: ScorecardItem): void {
    const others = sumKpiWeights(card.items.filter((i) => i.id !== item.id).map((i) => i.weight));
    const data: EntityFormDialogData<ScorecardItem> = {
      title: `Edit ${item.kpiCode} · ${item.kpiName}`,
      notice: `${item.direction} · ${item.scoringMethod}. The scoring rule was copied from the template and cannot be changed here.`,
      fields: itemFields(item, others),
      value: { ...item } as unknown as FormValues,
      id: item.id,
      submitLabel: 'Save changes',
      save: (values) =>
        this.write(this.scorecards.updateItem(item.id, itemUpdateFrom(values, item))).pipe(
          tap({
            error: (e: unknown) => {
              if (isAppError(e) && e.code === 'Conflict') this.conflict.set(e.message);
            },
          }),
        ),
    };
    this.dialog
      .open<EntityFormDialogComponent, EntityFormDialogData<ScorecardItem>, ScorecardItem>(
        EntityFormDialogComponent,
        { data, width: '560px', maxWidth: '96vw', disableClose: true, autoFocus: 'first-tabbable' },
      )
      .afterClosed()
      .pipe(filter((saved): saved is ScorecardItem => !!saved))
      .subscribe(() => this.done(`${item.kpiCode} updated.`));
  }

  protected removeItem(item: ScorecardItem): void {
    this.confirm
      .confirm({
        title: 'Remove this KPI?',
        message: `${item.kpiCode} · ${item.kpiName} will be removed from the plan. The template stays available.`,
        confirmText: 'Remove',
        destructive: true,
      })
      .pipe(
        filter(Boolean),
        switchMap(() => this.write(this.scorecards.deleteItem(item.id, item.rowVersion))),
      )
      .subscribe({
        next: () => this.done(`${item.kpiCode} removed from the plan.`),
        error: (e: unknown) => this.fail(e),
      });
  }

  /** The sentence of the finalize confirmation that names the reviewer. */
  protected reviewerSentence(): string {
    const reviewer = safeValue(this.manager);
    if (reviewer) {
      return `The reviewer will be ${reviewer}, the employee's current manager.`;
    }
    return reviewer === null
      ? 'No manager is recorded for this employee, so there will be no reviewer: only HR can review it.'
      : "The reviewer will be the employee's current manager.";
  }

  protected finalize(card: ScorecardDetail): void {
    this.confirm
      .confirm({
        title: 'Finalize this plan?',
        message: `${this.reviewerSentence()} ${card.employeeCode} · ${card.employeeName} can then enter results for ${card.periodName}, and the KPIs, targets and weights can no longer be changed.`,
        confirmText: 'Finalize plan',
      })
      .pipe(
        filter(Boolean),
        switchMap(() => this.write(this.scorecards.finalizePlan(card.id, card.rowVersion))),
      )
      .subscribe({
        next: (saved) => {
          this.conflict.set('');
          this.toast.success(
            `Plan finalized for ${card.employeeCode}. The scorecard is now in Draft.`,
          );
          this.detail.set(saved);
        },
        error: (e: unknown) => this.fail(e),
      });
  }

  protected deleteCard(card: ScorecardDetail): void {
    this.confirm
      .confirm({
        title: 'Delete this scorecard?',
        message: `The scorecard of ${card.employeeCode} for ${card.periodName} and its ${card.itemCount} KPI${card.itemCount === 1 ? '' : 's'} will be permanently removed. This cannot be undone.`,
        confirmText: 'Delete scorecard',
        destructive: true,
      })
      .pipe(
        filter(Boolean),
        switchMap(() => this.write(this.scorecards.deleteScorecard(card.id, card.rowVersion))),
      )
      .subscribe({
        next: () => {
          this.toast.success(`Scorecard of ${card.employeeCode} deleted.`);
          void this.router.navigate(['/performance/assignments']);
        },
        error: (e: unknown) => this.fail(e),
      });
  }
}
