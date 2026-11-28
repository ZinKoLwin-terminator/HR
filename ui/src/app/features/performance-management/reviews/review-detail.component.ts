import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { Observable, catchError, defer, filter, finalize, of, switchMap, tap } from 'rxjs';
import { isAppError } from '../../../core/models/common.models';
import {
  KpiAttachment,
  RatingBand,
  ReviewDecision,
  SaveReviewRequest,
  ScorecardDetail,
  ScorecardItem,
} from '../../../core/models/kpi.models';
import {
  RatingBandDataService,
  ScorecardDataService,
} from '../../../core/services/data/kpi-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { downloadFile } from '../../../core/utilities/file-download';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  achievementTone,
  firstName,
  historyEntries,
  howScored,
  isCapped,
  itemTarget,
  labelTone,
  longDate,
  stampText,
  statusMeta,
} from '../assignments/assignment-view';
import { todayIso } from '../my-kpis/my-kpis-view';
import { toneColor, toneInk } from '../rating-bands/rating-band-view';
import { LateChipComponent } from '../shared/late-chip.component';
import { ScoreScaleComponent } from '../shared/score-scale.component';
import {
  NO_REVIEW_ACTIONS,
  ReviewActions,
  isLateSubmission,
  noActionReason,
  reviewActions,
  reviewStage,
  rowErrors,
} from '../shared/scorecard-rules';
import { injectScorecardViewer } from '../shared/scorecard-viewer';
import {
  ReviewDecisionData,
  ReviewDecisionDialogComponent,
  ReviewDecisionResult,
} from './review-decision-dialog.component';
import {
  DECISION_TONE,
  DecisionKind,
  RATING_WORDS,
  decisionPoints,
  evidenceCount,
  offTarget,
  ratingWord,
  resultText,
  returnSuggestions,
  waitingDays,
  yourTurnText,
} from './review-view';

const COMMENT_MAX = 1000;

/** A rating of 1 to 5 with at most 2 decimals (the API's rule), or empty. */
export function ratingRule(control: AbstractControl<number | null>): ValidationErrors | null {
  const value = control.value;
  if (value === null || (value as unknown) === '') return null;
  if (!(value >= 1 && value <= 5)) return { rating: 'The rating must be between 1 and 5.' };
  const scaled = value * 100;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6
    ? null
    : { rating: 'Use at most 2 decimal places.' };
}

export interface ReviewControls {
  rating: FormControl<number | null>;
  comment: FormControl<string>;
}

export interface ReviewForm {
  group: FormGroup;
  items: Map<number, ReviewControls>;
  rating: FormControl<number | null>;
  comment: FormControl<string>;
}

const ratingControl = (value: number | null) =>
  new FormControl<number | null>(value, { validators: [ratingRule] });
const commentControl = (value: string | null) =>
  new FormControl(value ?? '', {
    nonNullable: true,
    validators: [Validators.maxLength(COMMENT_MAX)],
  });

export function buildReviewForm(card: ScorecardDetail): ReviewForm {
  const items = new Map<number, ReviewControls>();
  const controls: Record<string, AbstractControl> = {};
  for (const item of card.items) {
    const pair = {
      rating: ratingControl(item.managerRating),
      comment: commentControl(item.managerComment),
    };
    items.set(item.id, pair);
    controls[`rating${item.id}`] = pair.rating;
    controls[`comment${item.id}`] = pair.comment;
  }
  const rating = ratingControl(card.managerRating);
  const comment = commentControl(card.managerComment);
  controls['managerRating'] = rating;
  controls['managerComment'] = comment;
  return { group: new FormGroup(controls), items, rating, comment };
}

const numberOrNull = (value: unknown): number | null =>
  value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
    ? null
    : Number(value);

/** The review-notes body: every KPI in the scorecard's order, so `items[i]` is `card.items[i]`. */
export function reviewRequest(card: ScorecardDetail, form: ReviewForm): SaveReviewRequest {
  return {
    rowVersion: card.rowVersion,
    managerRating: numberOrNull(form.rating.value),
    managerComment: form.comment.value.trim() || null,
    items: card.items.map((item) => {
      const pair = form.items.get(item.id);
      return {
        id: item.id,
        managerRating: numberOrNull(pair?.rating.value),
        managerComment: pair?.comment.value.trim() || null,
      };
    }),
  };
}

/** The saved review notes. Not the status: notes typed before Start review survive it. */
function savedReview(card: ScorecardDetail | null): string {
  if (!card) return '';
  return JSON.stringify([
    card.id,
    card.managerRating,
    card.managerComment,
    card.items.map((i) => [i.id, i.managerRating, i.managerComment]),
  ]);
}

function setServerError(control: AbstractControl | undefined, message: string): void {
  if (!control) return;
  control.setErrors({ ...(control.errors ?? {}), server: message });
  control.markAsTouched();
}

type Decision = DecisionKind;

/**
 * The reviewer's page for one scorecard: the score so far and the key dates, then one card per KPI
 * with the plan (rule, target, weight), the employee's result (comment and evidence downloads) and
 * the server's achievement and points, and under it the reviewer's rating (1 to 5) and feedback.
 * Then the overall review and the history.
 *
 * Buttons follow `reviewActions` (UX only; the server decides and answers 403 or 409, shown with
 * its message): never on the viewer's own scorecard; the manager stage for the reviewer or HR; the
 * HR stage for HR, except whoever approved it. Every write sends the latest answer's row version;
 * unsaved review notes are saved before a decision. Ratings are feedback: they never change the
 * calculated score.
 */
@Component({
  selector: 'app-review-detail',
  imports: [
    AvatarComponent,
    DecimalPipe,
    EmptyStateComponent,
    LateChipComponent,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    MatTooltipModule,
    ReactiveFormsModule,
    RouterLink,
    ScoreScaleComponent,
  ],
  templateUrl: './review-detail.component.html',
  styleUrl: './review-detail.component.scss',
})
export class ReviewDetailComponent {
  /** `:id` route parameter. */
  readonly id = input.required<string>();

  private readonly scorecards = inject(ScorecardDataService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(UiNotificationService);
  private readonly bandsApi = inject(RatingBandDataService);
  private readonly permissions = inject(PermissionService);
  protected readonly viewer = injectScorecardViewer();

  protected readonly conflict = signal('');
  protected readonly formError = signal('');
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

  protected readonly actions = computed<ReviewActions>(() => {
    const card = this.card();
    return card ? reviewActions(card, this.viewer()) : NO_REVIEW_ACTIONS;
  });
  protected readonly note = computed(() => {
    const card = this.card();
    return card ? noActionReason(card, this.viewer()) : null;
  });
  protected readonly hrStage = computed(() => {
    const status = this.card()?.status;
    return !!status && reviewStage(status) === 'HR';
  });

  /** The rating bands, when this role can read them (the band colour and the scale). */
  private readonly bandsResource = rxResource({
    params: () => (this.permissions.can('kpi-setup:View') ? true : undefined),
    stream: () => this.bandsApi.getAll().pipe(catchError(() => of([] as RatingBand[]))),
  });
  protected readonly bands = computed(() => safeValue(this.bandsResource) ?? []);

  protected readonly today = todayIso();
  /** "9 days ago", "today": since the submission. */
  protected readonly submittedAgo = computed(() => {
    const on = this.card()?.submittedOn;
    if (!on) return null;
    const days = waitingDays(on, this.today);
    return days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`;
  });
  protected readonly waitedLong = computed(() => {
    const on = this.card()?.submittedOn;
    return !!on && waitingDays(on, this.today) > 7;
  });
  protected readonly late = computed(() => {
    const card = this.card();
    return !!card && isLateSubmission(card.submittedOn, card.submissionDueDate);
  });
  protected readonly evidence = computed(() => {
    const card = this.card();
    return card ? evidenceCount(card) : 0;
  });
  /** The "Your turn." banner of the manager stage. */
  protected readonly yourTurn = computed(() => {
    const card = this.card();
    return card && this.actions().saveReview ? yourTurnText(card) : null;
  });
  protected readonly history = computed(() => historyEntries(this.card()?.history ?? []));
  /** When the notes were last saved: the latest "Save review notes" this page made. */
  protected readonly notesSavedAt = signal<string | null>(null);
  /** Bumped on every change of the notes, so the rating buttons follow the form. */
  private readonly formTick = signal(0);

  protected readonly meta = statusMeta;
  protected readonly how = howScored;
  protected readonly target = itemTarget;
  protected readonly result = resultText;
  protected readonly gap = offTarget;
  protected readonly capped = isCapped;
  protected readonly tone = achievementTone;
  protected readonly date = longDate;
  protected readonly stamp = stampText;
  protected readonly ratings = RATING_WORDS;
  protected readonly word = ratingWord;
  protected readonly first = firstName;

  /** Rebuilt only when the saved review notes change on the server. */
  private readonly savedKey = computed(() => savedReview(this.card()));
  protected readonly form = computed<ReviewForm>(() => {
    this.savedKey();
    const card = untracked(() => this.card());
    return card
      ? buildReviewForm(card)
      : {
          group: new FormGroup({}),
          items: new Map(),
          rating: ratingControl(null),
          comment: commentControl(null),
        };
  });

  constructor() {
    effect((onCleanup) => {
      const sub = this.form().group.valueChanges.subscribe(() =>
        this.formTick.update((n) => n + 1),
      );
      onCleanup(() => sub.unsubscribe());
    });
  }

  protected controls(item: ScorecardItem): ReviewControls | undefined {
    return this.form().items.get(item.id);
  }

  /** The rating a control holds, for the buttons (read through the tick so they repaint). */
  protected ratingOf(control: FormControl<number | null>): number | null {
    this.formTick();
    const value = control.value;
    return value === null || (value as unknown) === '' ? null : Number(value);
  }

  /** A rating button: picks the rating, or clears it when it is already picked. */
  protected setRating(control: FormControl<number | null>, value: number): void {
    control.setValue(control.value === value ? null : value);
    control.markAsDirty();
    control.markAsTouched();
    this.formTick.update((n) => n + 1);
  }

  /** A saved rating with decimals (possible through the API) that no button shows. */
  protected oddRating(value: number | null): boolean {
    return value !== null && !Number.isInteger(value);
  }

  protected bandStyle(label: string | null): Record<string, string> | null {
    const tone = labelTone(label, this.bands());
    return tone ? { 'background-color': toneColor(tone), color: toneInk(tone) } : null;
  }

  /** The achievement bar: at most full. */
  protected fill(pct: number | null): number {
    return pct === null ? 0 : Math.max(0, Math.min(100, pct));
  }

  protected errorOf(control: AbstractControl): string {
    const errors = control.errors ?? {};
    if (errors['server']) return String(errors['server']);
    if (errors['rating']) return String(errors['rating']);
    if (errors['maxlength']) return `At most ${errors['maxlength'].requiredLength} characters.`;
    return '';
  }

  protected reload(): void {
    this.conflict.set('');
    this.formError.set('');
    this.detail.reload();
  }

  private write<T>(call: Observable<T>): Observable<T> {
    this.writing.set(true);
    return call.pipe(finalize(() => this.writing.set(false)));
  }

  /** Takes the answer (values and row version). Only an answer to saved notes makes the notes clean. */
  private accept(saved: ScorecardDetail, notesSaved = false): void {
    this.detail.set(saved);
    if (notesSaved) this.form().group.markAsPristine();
  }

  /** 409 shows the server's message with Reload; a 400 goes onto its field; anything else a toast. */
  private fail(error: unknown): void {
    const card = this.card();
    if (isAppError(error) && error.code === 'Conflict') {
      this.conflict.set(error.message);
      return;
    }
    if (isAppError(error) && error.code === 'Validation' && card) {
      const form = this.form();
      const mapped = rowErrors(
        error.fieldErrors,
        card.items.map((i) => i.id),
      );
      for (const [id, fields] of mapped.items) {
        const pair = form.items.get(id);
        if (fields['managerRating']) setServerError(pair?.rating, fields['managerRating']);
        if (fields['managerComment']) setServerError(pair?.comment, fields['managerComment']);
      }
      if (mapped.other['managerRating']) setServerError(form.rating, mapped.other['managerRating']);
      if (mapped.other['managerComment'])
        setServerError(form.comment, mapped.other['managerComment']);
      this.formError.set(error.message);
      return;
    }
    this.toast.error(error);
  }

  private clearErrors(): void {
    this.conflict.set('');
    this.formError.set('');
  }

  /** Unsaved notes are saved first, so a decision never drops them. */
  private notesFirst(): Observable<ScorecardDetail> {
    return defer(() => {
      const card = this.card();
      if (!card) throw new Error('No scorecard loaded.');
      if (!this.actions().saveReview || !this.form().group.dirty) return of(card);
      return this.scorecards
        .saveReview(card.id, reviewRequest(card, this.form()))
        .pipe(tap((saved) => this.accept(saved, true)));
    });
  }

  private notesValid(): boolean {
    const group = this.form().group;
    if (!this.actions().saveReview || group.valid) return true;
    group.markAllAsTouched();
    this.formError.set('Please correct the highlighted ratings and comments.');
    return false;
  }

  protected startReview(card: ScorecardDetail): void {
    this.clearErrors();
    this.write(
      defer(() => this.scorecards.startReview(card.id, this.card()?.rowVersion ?? '')),
    ).subscribe({
      next: (saved) => {
        this.accept(saved);
        this.toast.success(`Review of ${saved.employeeCode} started.`);
      },
      error: (e: unknown) => this.fail(e),
    });
  }

  protected saveNotes(card: ScorecardDetail): void {
    this.clearErrors();
    if (!this.notesValid()) return;
    this.write(
      this.scorecards.saveReview(card.id, reviewRequest(this.card() ?? card, this.form())),
    ).subscribe({
      next: (saved) => {
        this.accept(saved, true);
        this.notesSavedAt.set(new Date().toISOString());
        this.toast.success('Review notes saved.');
      },
      error: (e: unknown) => this.fail(e),
    });
  }

  /** The dialog of each decision: its wording, whether a reason is required, and the call. */
  protected decisionDialog(card: ScorecardDetail, kind: Decision): ReviewDecisionData {
    const command = (id: number, decision: ReviewDecision): Observable<ScorecardDetail> => {
      switch (kind) {
        case 'approve':
          return this.scorecards.approve(id, decision);
        case 'return':
          return this.scorecards.returnForRevision(id, decision);
        case 'reject':
          return this.scorecards.reject(id, decision);
        case 'finalize':
          return this.scorecards.finalize(id, decision);
      }
    };
    const send = (comment: string | null) =>
      this.notesFirst().pipe(
        switchMap((latest) => command(latest.id, { rowVersion: latest.rowVersion, comment })),
      );
    // Return needs only its reason: the server clears the review notes on return (the reviewer
    // starts again on the resubmitted results), so unsaved notes are neither checked nor saved.
    const sendWithoutNotes = (comment: string | null) =>
      defer(() => {
        const latest = this.card() ?? card;
        return command(latest.id, { rowVersion: latest.rowVersion, comment });
      });
    const name = firstName(card.employeeName);
    const base = { kind, tone: DECISION_TONE[kind], points: decisionPoints(kind, card) };
    switch (kind) {
      case 'approve':
        return {
          ...base,
          title: card.requiresHrReview ? 'Approve and send to HR?' : 'Approve and finalize?',
          label: `Comment for ${name} (optional)`,
          placeholder: 'e.g. Great quarter — keep it up',
          required: false,
          confirmText: card.requiresHrReview ? 'Approve and send to HR' : 'Approve and finalize',
          send,
        };
      case 'finalize':
        return {
          ...base,
          title: 'Finalize this scorecard?',
          label: 'HR comment (optional)',
          placeholder: `Anything ${name} should know about the final result`,
          required: false,
          confirmText: 'Finalize',
          send,
        };
      case 'return':
        return {
          ...base,
          title: `Return to ${name} for revision?`,
          label: 'What should change?',
          placeholder: `Tell ${name} exactly what to correct`,
          required: true,
          requiredMessage: `Say what should change so ${name} can fix it.`,
          suggestions: returnSuggestions(card.items),
          confirmText: 'Return for revision',
          send: sendWithoutNotes,
        };
      case 'reject':
        return {
          ...base,
          title: 'Reject this scorecard?',
          label: 'Reason',
          placeholder: 'Why is this scorecard being rejected?',
          required: true,
          requiredMessage: `A reason is required — ${name} will see it.`,
          confirmText: 'Reject scorecard',
          destructive: true,
          send,
        };
    }
  }

  protected decide(card: ScorecardDetail, kind: Decision): void {
    this.clearErrors();
    // Return does not use the notes (see `decisionDialog`), so invalid ones do not hold it up.
    if (kind !== 'return' && !this.notesValid()) return;
    const data = this.decisionDialog(card, kind);
    this.dialog
      .open<ReviewDecisionDialogComponent, ReviewDecisionData, ReviewDecisionResult>(
        ReviewDecisionDialogComponent,
        {
          data,
          width: '560px',
          maxWidth: '96vw',
          autoFocus: 'first-tabbable',
          role: data.destructive ? 'alertdialog' : 'dialog',
        },
      )
      .afterClosed()
      .pipe(filter((result): result is ReviewDecisionResult => !!result))
      .subscribe((result) => {
        if (!result.ok) {
          this.fail(result.error);
          return;
        }
        this.accept(result.card);
        // The server cleared the notes on return: drop any typed but unsaved ones as well.
        if (kind === 'return') this.form().group.reset();
        this.toast.success(this.decisionMessage(result.card, kind));
      });
  }

  private decisionMessage(card: ScorecardDetail, kind: Decision): string {
    const who = card.employeeCode;
    switch (kind) {
      case 'approve':
        return card.status === 'Finalized'
          ? `Scorecard of ${who} approved and finalized.`
          : `Scorecard of ${who} approved. It now waits for the HR final review.`;
      case 'finalize':
        return `Scorecard of ${who} finalized.`;
      case 'return':
        return `Scorecard of ${who} returned for revision.`;
      case 'reject':
        return `Scorecard of ${who} rejected.`;
    }
  }

  /** Saves the file through the browser (never opened inline). */
  protected download(file: KpiAttachment): void {
    this.scorecards.downloadEvidence(file.id).subscribe({
      next: (result) => downloadFile(result),
      error: (e: unknown) => this.toast.error(e),
    });
  }
}
