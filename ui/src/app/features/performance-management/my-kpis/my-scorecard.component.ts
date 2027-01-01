import { DecimalPipe } from '@angular/common';
import {
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import {
  Observable,
  catchError,
  defer,
  filter,
  finalize,
  from,
  of,
  switchMap,
  tap,
  throwError,
} from 'rxjs';
import { AppError, isAppError } from '../../../core/models/common.models';
import {
  EVIDENCE_ALLOWED_EXTENSIONS,
  EVIDENCE_MAX_PER_KPI,
  KpiAttachment,
  RatingBand,
  SaveResultsRequest,
  ScorecardDetail,
  ScorecardItem,
} from '../../../core/models/kpi.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import {
  RatingBandDataService,
  ScorecardDataService,
} from '../../../core/services/data/kpi-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { downloadFile } from '../../../core/utilities/file-download';
import { kpiRatingLabel } from '../../../core/utilities/kpi-calculation';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  achievementTone,
  historyEntries,
  itemActual,
  itemTarget,
  labelTone,
  shortDate,
  stampText,
  statusMeta,
} from '../assignments/assignment-view';
import { scaleBands, toneColor, toneInk } from '../rating-bands/rating-band-view';
import { LateChipComponent } from '../shared/late-chip.component';
import {
  ActualInput,
  actualInputFor,
  canWorkOnScorecard,
  employeeNote,
  evidenceProblem,
  fileSize,
  isLateSubmission,
  latestDecision,
  rowErrors,
} from '../shared/scorecard-rules';
import { injectScorecardViewer } from '../shared/scorecard-viewer';
import {
  ItemScore,
  dueText,
  inputUnit,
  itemScore,
  numberOrNull,
  plainRule,
  ratingSteps,
  scorecardBanner,
  scorecardProgress,
  todayIso,
} from './my-kpis-view';

const COMMENT_MAX = 1000;

/** The inputs of one KPI on the results form. */
export interface ResultControls {
  actual: FormControl<number | null>;
  comment: FormControl<string>;
}

/** The results form: one pair of controls per KPI (by item id) and the overall comment. */
export interface ResultsForm {
  group: FormGroup;
  items: Map<number, ResultControls>;
  comment: FormControl<string>;
}

/** The checks the browser can make before the server does (the server's word is final). */
export function actualValidators(input: ActualInput): ValidatorFn[] {
  if (input.kind === 'rating') return [Validators.min(input.min), Validators.max(input.max)];
  if (input.kind === 'decimal' && input.min !== null) return [Validators.min(input.min)];
  return [];
}

/** Builds the results form from the server's saved values. */
export function buildResultsForm(card: ScorecardDetail): ResultsForm {
  const items = new Map<number, ResultControls>();
  const controls: Record<string, AbstractControl> = {};
  for (const item of card.items) {
    const pair: ResultControls = {
      actual: new FormControl<number | null>(item.actualValue, {
        validators: actualValidators(actualInputFor(item)),
      }),
      comment: new FormControl(item.employeeComment ?? '', {
        nonNullable: true,
        validators: [Validators.maxLength(COMMENT_MAX)],
      }),
    };
    items.set(item.id, pair);
    controls[`actual${item.id}`] = pair.actual;
    controls[`comment${item.id}`] = pair.comment;
  }
  const comment = new FormControl(card.employeeComment ?? '', {
    nonNullable: true,
    validators: [Validators.maxLength(COMMENT_MAX)],
  });
  controls['employeeComment'] = comment;
  return { group: new FormGroup(controls), items, comment };
}

/** The save body: every KPI in the scorecard's order, so a server error `items[i]` is `card.items[i]`. */
export function resultsRequest(card: ScorecardDetail, form: ResultsForm): SaveResultsRequest {
  return {
    rowVersion: card.rowVersion,
    employeeComment: form.comment.value.trim() || null,
    items: card.items.map((item) => {
      const pair = form.items.get(item.id);
      return {
        id: item.id,
        actualValue: numberOrNull(pair?.actual.value),
        employeeComment: pair?.comment.value.trim() || null,
      };
    }),
  };
}

/** The message under an input. */
export function controlError(control: AbstractControl): string {
  const errors = control.errors ?? {};
  if (errors['server']) return String(errors['server']);
  if (errors['min']) return `Must be at least ${errors['min'].min}.`;
  if (errors['max']) return `Must be at most ${errors['max'].max}.`;
  if (errors['maxlength']) return `At most ${errors['maxlength'].requiredLength} characters.`;
  return '';
}

/** What the saved values look like: the form is rebuilt only when they change on the server. */
function savedValues(card: ScorecardDetail | null): string {
  if (!card) return '';
  return JSON.stringify([
    card.id,
    card.status,
    card.employeeComment,
    card.items.map((i) => [i.id, i.actualValue, i.employeeComment]),
  ]);
}

/**
 * The employee's working page for one scorecard. A summary strip (points so far against what the
 * entered KPIs could earn, results entered, due date, reviewer), a banner that says what to do
 * next, then one card per KPI: how it is scored in plain words with its target and weight, the
 * result input that fits its measurement type (a number with its unit, rating buttons, Done / Not
 * done), and the achievement and points it earns, worked out while typing. Under each KPI one line
 * holds the comment and the evidence files. Only the scorecard's own employee works on it, while it
 * is Draft or Returned and the period is Active (or Completed, for a Returned scorecard); otherwise
 * the page is read-only and says why. Submit for review waits until every KPI has a result.
 *
 * Every official figure is the server's; a figure worked out here is marked Preview. Every write
 * sends the row version of the latest answer (evidence answers carry the scorecard's new one) and
 * the buttons wait while a write or a reload runs.
 */
@Component({
  selector: 'app-my-scorecard',
  imports: [
    AppDatePipe,
    DecimalPipe,
    EmptyStateComponent,
    MatButtonModule,
    MatButtonToggleModule,
    MatIconModule,
    MatProgressBarModule,
    MatTooltipModule,
    ReactiveFormsModule,
    RouterLink,
    LateChipComponent,
  ],
  templateUrl: './my-scorecard.component.html',
  styleUrls: [
    './my-scorecard.component.scss',
    './my-scorecard-print.component.scss',
    './my-scorecard-history.component.scss',
  ],
})
export class MyScorecardComponent {
  /** `:id` route parameter. */
  readonly id = input.required<string>();

  private readonly scorecards = inject(ScorecardDataService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly permissions = inject(PermissionService);
  private readonly printer = inject(PrintService);
  private readonly injector = inject(Injector);
  private readonly bandsApi = inject(RatingBandDataService);
  protected readonly viewer = injectScorecardViewer();

  /** Set when a write answers 409 (a stale `rowVersion` or a status that moved on). */
  protected readonly conflict = signal('');
  /** A refused save or submit, above the KPIs (the fields carry the details). */
  protected readonly formError = signal('');
  /** A refused evidence file, by item id. */
  protected readonly evidenceErrors = signal<Record<number, string>>({});
  private readonly writing = signal(false);
  /** When this page last saved the draft, for "Draft saved 2 Oct 2026, 14:32". */
  protected readonly savedAt = signal<string | null>(null);
  /** Bumped on every form change, so the figures worked out from the form follow the typing. */
  private readonly formTick = signal(0);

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

  /** Owner, Draft or Returned, period Active or (Returned) Completed. UX only; the server enforces. */
  protected readonly editable = computed(() => {
    const card = this.card();
    return !!card && canWorkOnScorecard(card, this.viewer());
  });
  protected readonly note = computed(() => {
    const card = this.card();
    return card ? employeeNote(card, this.viewer()) : null;
  });
  protected readonly returned = computed(() => {
    const card = this.card();
    return card?.status === 'Returned' ? latestDecision(card.history, 'Return') : null;
  });
  protected readonly rejected = computed(() => {
    const card = this.card();
    return card?.status === 'Rejected' ? latestDecision(card.history, 'Reject') : null;
  });
  /** The manager's and HR's feedback, once the review is over. */
  protected readonly feedback = computed(() => {
    const status = this.card()?.status;
    return status === 'Finalized' || status === 'Rejected';
  });

  /**
   * Rebuilt only when the saved values change on the server, so an evidence upload (which moves
   * the row version only) keeps what the employee is typing.
   */
  private readonly savedKey = computed(() => savedValues(this.card()));
  protected readonly form = computed<ResultsForm>(() => {
    this.savedKey();
    const card = untracked(() => this.card());
    return card
      ? buildResultsForm(card)
      : {
          group: new FormGroup({}),
          items: new Map(),
          comment: new FormControl('', { nonNullable: true }),
        };
  });

  /** The rating bands, when this role can read them (for the band of a complete draft). */
  private readonly bands = rxResource({
    params: () => (this.permissions.can('kpi-setup:View') ? true : undefined),
    stream: () => this.bandsApi.getAll().pipe(catchError(() => of([] as RatingBand[]))),
  });

  /** The result shown for a KPI: what is typed while it can be edited, else the saved one. */
  private valueOf(item: ScorecardItem): unknown {
    return this.editable() ? this.form().items.get(item.id)?.actual.value : item.actualValue;
  }

  /** Achievement and points per KPI (by item id), following the typing. */
  protected readonly scores = computed(() => {
    this.formTick();
    const map = new Map<number, ItemScore | null>();
    for (const item of this.card()?.items ?? []) {
      map.set(item.id, itemScore(item, this.valueOf(item)));
    }
    return map;
  });
  protected readonly progress = computed(() => {
    this.formTick();
    return scorecardProgress(this.card()?.items ?? [], (i) => this.valueOf(i));
  });
  /** Every KPI has a result: Submit for review is offered. */
  protected readonly complete = computed(() => {
    const p = this.progress();
    return p.total > 0 && p.left === 0;
  });

  /** The big figure: the server's overall score once it has one, else the points so far. */
  protected readonly headline = computed(() => {
    const card = this.card();
    const p = this.progress();
    if (card && card.overallScore !== null && !p.preview) {
      return {
        title: card.status === 'Finalized' ? 'Overall score · final' : 'Overall score · official',
        value: card.overallScore,
        possible: null as number | null,
        label: card.ratingLabel,
        preview: false,
      };
    }
    // A band only once every KPI has a result: on part of them it would mislead.
    const active = (safeValue(this.bands) ?? []).filter((b) => b.status === 'Active');
    return {
      title: p.preview ? 'Preview · points so far' : 'Points so far',
      value: p.points,
      possible: this.complete() ? null : p.possible,
      label: this.complete() ? kpiRatingLabel(p.points, active) : null,
      preview: p.preview,
    };
  });

  /**
   * The rating scale under the big figure, with a marker at it: one segment per active band, as
   * wide as the scores it labels. Without the bands (a role that cannot read them) a plain track.
   */
  protected readonly scale = computed(() => {
    const bands = scaleBands(safeValue(this.bands) ?? []);
    const value = this.headline().value;
    const last = bands.length ? bands[bands.length - 1].from : 0;
    const top = Math.max(100, last + 20, value);
    const parts: { key: string; width: number; color: string | null }[] = [];
    if (bands.length && bands[0].from > 0) {
      parts.push({ key: 'below', width: (bands[0].from / top) * 100, color: null });
    }
    for (const b of bands) {
      parts.push({
        key: String(b.band.id),
        width: (((b.to ?? top) - b.from) / top) * 100,
        color: toneColor(b.tone),
      });
    }
    if (!parts.length) parts.push({ key: 'all', width: 100, color: null });
    return { parts, marker: Math.min(100, (value / top) * 100) };
  });

  /** "just now", "2 min ago", or the time, for "Draft saved …". */
  protected readonly savedText = computed(() => {
    const at = this.savedAt();
    if (!at) return null;
    const minutes = Math.floor((this.now() - Date.parse(at)) / 60_000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} min ago`;
    return this.stamp(at);
  });
  private readonly now = signal(Date.now());

  protected readonly banner = computed(() => {
    const card = this.card();
    return card ? scorecardBanner(card, this.editable(), this.progress().left) : null;
  });
  /** Why the page is read-only, when the banner does not already say so. */
  protected readonly readOnlyNote = computed(() =>
    this.banner() || this.editable() ? null : this.note(),
  );
  protected readonly history = computed(() => historyEntries(this.card()?.history ?? []));
  protected readonly today = todayIso();
  protected readonly late = computed(() => {
    const card = this.card();
    return !!card && isLateSubmission(card.submittedOn, card.submissionDueDate);
  });

  protected readonly inputFor = actualInputFor;
  protected readonly errorOf = controlError;
  protected readonly meta = statusMeta;
  protected readonly rule = plainRule;
  protected readonly unitOf = inputUnit;
  protected readonly stepsOf = ratingSteps;
  protected readonly target = itemTarget;
  protected readonly actualText = itemActual;
  protected readonly tone = achievementTone;
  protected readonly size = fileSize;
  protected readonly stamp = stampText;
  protected readonly due = dueText;
  protected readonly short = shortDate;
  protected readonly maxFiles = EVIDENCE_MAX_PER_KPI;
  protected readonly acceptTypes = EVIDENCE_ALLOWED_EXTENSIONS.join(',');

  constructor() {
    this.printer.afterPrint$.pipe(takeUntilDestroyed()).subscribe(() => this.printing.set(false));
    effect((onCleanup) => {
      const sub = this.form().group.valueChanges.subscribe(() =>
        this.formTick.update((n) => n + 1),
      );
      onCleanup(() => sub.unsubscribe());
    });
    // Keeps "Draft saved 2 min ago" current.
    const timer = setInterval(() => this.now.set(Date.now()), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  /** True while the print sheet is shown (between Print and the end of the browser dialog). */
  protected readonly printing = signal(false);
  protected readonly printedOn = new Date();

  /** Lays out the designed print sheet, then opens the browser's print dialog. */
  protected print(): void {
    this.printing.set(true);
    afterNextRender(() => this.printer.print(), { injector: this.injector });
  }

  protected controls(item: ScorecardItem): ResultControls | undefined {
    return this.form().items.get(item.id);
  }

  protected minOf(input: ActualInput): number | null {
    return input.kind === 'boolean' ? null : input.min;
  }

  protected maxOf(input: ActualInput): number | null {
    return input.kind === 'rating' ? input.max : null;
  }

  /** The line under a result input: its error, what is missing, or whether it is saved. */
  protected hintOf(item: ScorecardItem, control: AbstractControl): { text: string; tone: string } {
    if (control.touched && control.invalid) return { text: this.errorOf(control), tone: 'error' };
    const value = numberOrNull(control.value);
    if (value === null) return { text: 'Required before you submit', tone: 'warn' };
    const kind = actualInputFor(item);
    if (kind.kind === 'rating') return { text: `A rating from 0 to ${kind.max}`, tone: '' };
    return value === item.actualValue
      ? { text: 'Saved with your draft', tone: '' }
      : { text: 'Not saved yet', tone: '' };
  }

  protected bandStyle(label: string | null): Record<string, string> | null {
    const tone = labelTone(label, safeValue(this.bands) ?? []);
    return tone ? { 'background-color': toneColor(tone), color: toneInk(tone) } : null;
  }

  /** A rating or Done / Not done button. */
  protected choose(control: FormControl<number | null>, value: number): void {
    control.setValue(value);
    control.markAsDirty();
    control.markAsTouched();
  }

  /** The file picker of a KPI's Evidence button. */
  protected picked(item: ScorecardItem, event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) this.addEvidence(item, file);
  }

  protected reload(): void {
    this.conflict.set('');
    this.formError.set('');
    this.detail.reload();
  }

  /** Runs one write; the actions stay disabled until it answers. */
  private write<T>(call: Observable<T>): Observable<T> {
    this.writing.set(true);
    return call.pipe(finalize(() => this.writing.set(false)));
  }

  private clearErrors(): void {
    this.conflict.set('');
    this.formError.set('');
  }

  /** The answer is the whole scorecard: its values, scores and new row version. */
  private accept(saved: ScorecardDetail): void {
    this.detail.set(saved);
    this.form().group.markAsPristine();
  }

  /**
   * A conflict shows the server's message with Reload; a validation error goes onto the KPI it
   * names (`items[i]` is `card.items[i]`) and lists the KPIs above; anything else is a toast.
   */
  private fail(error: unknown, card: ScorecardDetail): void {
    if (isAppError(error) && error.code === 'Conflict') {
      this.conflict.set(error.message);
      return;
    }
    if (isAppError(error) && error.code === 'Validation') {
      const form = this.form();
      const mapped = rowErrors(
        error.fieldErrors,
        card.items.map((i) => i.id),
      );
      const codes: string[] = [];
      for (const [id, fields] of mapped.items) {
        const pair = form.items.get(id);
        if (fields['actualValue']) setServerError(pair?.actual, fields['actualValue']);
        if (fields['employeeComment']) setServerError(pair?.comment, fields['employeeComment']);
        const code = card.items.find((i) => i.id === id)?.kpiCode;
        if (code) codes.push(code);
      }
      if (mapped.other['employeeComment']) {
        setServerError(form.comment, mapped.other['employeeComment']);
      }
      this.formError.set(
        codes.length ? `${error.message} Check: ${codes.join(', ')}.` : error.message,
      );
      return;
    }
    this.toast.error(error);
  }

  /** Stops before calling the server when a field is plainly wrong. */
  private formIsValid(): boolean {
    const group = this.form().group;
    if (group.valid) return true;
    group.markAllAsTouched();
    this.formError.set('Please correct the highlighted fields.');
    return false;
  }

  protected save(card: ScorecardDetail): void {
    this.clearErrors();
    if (!this.formIsValid()) return;
    this.write(this.scorecards.saveResults(card.id, resultsRequest(card, this.form()))).subscribe({
      next: (saved) => {
        this.accept(saved);
        this.savedAt.set(new Date().toISOString());
        this.toast.success('Draft saved. Nothing is submitted yet.');
      },
      error: (e: unknown) => this.fail(e, card),
    });
  }

  protected submit(card: ScorecardDetail): void {
    this.clearErrors();
    if (!this.formIsValid()) return;
    const reviewer = card.reviewerName ?? 'HR';
    this.confirm
      .confirm({
        title: 'Submit your results?',
        message: this.submitMessage(card, reviewer),
        confirmText: 'Submit',
      })
      .pipe(
        filter(Boolean),
        switchMap(() => {
          // Unsaved changes are saved first; the submit then uses that answer's row version.
          const latest = this.card() ?? card;
          const chain = this.form().group.dirty
            ? this.scorecards.saveResults(latest.id, resultsRequest(latest, this.form())).pipe(
                tap((saved) => this.accept(saved)),
                switchMap((saved) => this.scorecards.submit(saved.id, saved.rowVersion)),
              )
            : this.scorecards.submit(latest.id, latest.rowVersion);
          return this.write(chain);
        }),
      )
      .subscribe({
        next: (submitted) => {
          this.accept(submitted);
          const score =
            submitted.overallScore === null
              ? ''
              : ` Overall score ${submitted.overallScore.toFixed(2)}${submitted.ratingLabel ? ` (${submitted.ratingLabel})` : ''}.`;
          this.toast.success(`Scorecard ${submitted.status.toLowerCase()}.${score}`);
        },
        error: (e: unknown) => this.fail(e, card),
      });
  }

  /** The confirmation: what goes to the reviewer, and the estimated score. */
  private submitMessage(card: ScorecardDetail, reviewer: string): string {
    const p = this.progress();
    const files = card.items.reduce((n, i) => n + i.attachments.length, 0);
    const label = this.headline().label;
    const score = `${p.points.toFixed(2)}${label ? ` (${label})` : ''}`;
    return (
      `${p.entered} of ${p.total} results and ${files} evidence file${files === 1 ? '' : 's'} ` +
      `go to ${reviewer} for review. Estimated score: about ${score}; the server calculates ` +
      'the official one. You cannot change results after submitting, unless the scorecard is ' +
      'returned to you.' +
      (this.form().group.dirty ? ' Your unsaved changes are saved first.' : '')
    );
  }

  // ---- Evidence -------------------------------------------------------------------------------

  private setEvidenceError(itemId: number, message: string | null): void {
    this.evidenceErrors.update((all) => {
      const next = { ...all };
      if (message) next[itemId] = message;
      else delete next[itemId];
      return next;
    });
  }

  /** Applies an evidence answer: the new file list of the item and the scorecard's new row version. */
  private patch(
    rowVersion: string,
    itemId: number,
    change: (files: KpiAttachment[]) => KpiAttachment[],
  ) {
    this.detail.update((card) =>
      card
        ? {
            ...card,
            rowVersion,
            items: card.items.map((i) =>
              i.id === itemId ? { ...i, attachments: change(i.attachments) } : i,
            ),
          }
        : card,
    );
  }

  protected addEvidence(item: ScorecardItem, file: File): void {
    this.clearErrors();
    this.setEvidenceError(item.id, null);
    this.write(
      from(evidenceProblem(file, item.attachments.length)).pipe(
        switchMap((problem) =>
          problem
            ? throwError((): AppError => ({
                code: 'Validation',
                message: problem,
                fieldErrors: { file: problem },
              }))
            : // Read the row version only now: it is the latest answer's.
              defer(() =>
                this.scorecards.uploadEvidence(item.id, this.card()?.rowVersion ?? '', file),
              ),
        ),
      ),
    ).subscribe({
      next: (result) => {
        this.patch(result.scorecardRowVersion, item.id, (files) => [...files, result.attachment]);
        this.toast.success(`${result.attachment.fileName} added to ${item.kpiCode}.`);
      },
      error: (e: unknown) => {
        if (isAppError(e) && e.code === 'Validation') {
          this.setEvidenceError(item.id, e.fieldErrors?.['file'] ?? e.message);
        } else {
          const card = this.card();
          if (card) this.fail(e, card);
        }
      },
    });
  }

  protected removeEvidence(item: ScorecardItem, file: KpiAttachment): void {
    this.confirm
      .confirm({
        title: 'Remove this file?',
        message: `${file.fileName} will be removed from the evidence of ${item.kpiCode}.`,
        confirmText: 'Remove',
        destructive: true,
      })
      .pipe(
        filter(Boolean),
        switchMap(() => {
          this.clearErrors();
          this.setEvidenceError(item.id, null);
          return this.write(
            defer(() => this.scorecards.deleteEvidence(file.id, this.card()?.rowVersion ?? '')),
          );
        }),
      )
      .subscribe({
        next: (result) => {
          this.patch(result.scorecardRowVersion, item.id, (files) =>
            files.filter((f) => f.id !== file.id),
          );
          this.toast.success(`${file.fileName} removed.`);
        },
        error: (e: unknown) => {
          const card = this.card();
          if (card) this.fail(e, card);
        },
      });
  }

  /** Saves the file through the browser (never opened inline). */
  protected download(file: KpiAttachment): void {
    this.scorecards.downloadEvidence(file.id).subscribe({
      next: (result) => downloadFile(result),
      error: (e: unknown) => this.toast.error(e),
    });
  }
}

/** Puts a server message on a control, shown once touched; the next edit clears it. */
function setServerError(control: AbstractControl | undefined, message: string): void {
  if (!control) return;
  control.setErrors({ ...(control.errors ?? {}), server: message });
  control.markAsTouched();
}
