import { Injectable, Injector, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { RotationPattern, RotationPatternStep } from '../../core/models/attendance.models';
import { CreateModel, UpdateModel } from '../../core/models/common.models';
import { RotationPatternDataService } from '../../core/services/data/attendance-data.services';
import {
  ROTATION_PATTERN_LIMITS as LIMITS,
  ROTATION_STEP_MESSAGES,
  cycleDaysOf,
  rotationStepsError,
} from '../../core/utilities/shift-rotation';
import { MOCK_ROTATION_PATTERNS } from '../../mock-data/attendance/rotation-patterns.mock';
import { normalizeCode } from '../../shared/utilities/code.util';
import { InMemoryCrudService } from '../in-memory-crud.service';
import { ShiftMockService } from './attendance-mock.services';
import { ShiftAssignmentMockService } from './shift-assignment-mock.service';

/** Limits and messages of the API (`RotationPattern` rules). */
export const ROTATION_PATTERN_LIMITS = LIMITS;

export const ROTATION_PATTERN_MESSAGES = {
  codeRequired: 'Code is required.',
  codeTooLong: `Code must be at most ${LIMITS.codeMaxLength} characters.`,
  codeInvalid: 'Use letters, numbers and dashes only.',
  codeTaken: 'This code is already used.',
  nameRequired: 'Name is required.',
  nameTooLong: `Name must be at most ${LIMITS.nameMaxLength} characters.`,
  colorInvalid: 'Use a colour like #3f6fd8.',
  ...ROTATION_STEP_MESSAGES,
  stepsInUse: 'The steps of a rotation pattern in use cannot change. Copy the pattern instead.',
  deleteInUse: 'This rotation pattern is in use and cannot be deleted. Deactivate it instead.',
} as const;

const CODE = /^[A-Z0-9][A-Z0-9-]*$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;

/**
 * Rotation patterns, the same rules as the API:
 *
 *  - code 1–20 letters, digits and dashes (stored upper case), unique; name required (at most 60); colour
 *    `#rrggbb`;
 *  - 1 to 366 steps, each 1 to 90 days, the cycle at most 366 days, at least one working step, and
 *    every step shift existing and active;
 *  - checked in the API's stages, each stopping the save with every message it found (one per
 *    field): the request shape (code, name, step count), then the record (colour and one steps
 *    message, in the order of `RotationPattern.Validate`), then on an update the in-use conflict,
 *    then the rules that need other records (a unique code, active shifts);
 *  - the steps of a pattern any shift assignment row names (applied, past or scheduled) cannot
 *    change (409, copy it instead); name, colour and status still can; such a pattern cannot be
 *    deleted (409, deactivate it instead).
 *
 * `cycleDays` and `inUse` are worked out on every read; the sequence is the array order.
 */
@Injectable({ providedIn: 'root' })
export class RotationPatternMockService
  extends InMemoryCrudService<RotationPattern>
  implements RotationPatternDataService
{
  private readonly injector = inject(Injector);
  protected readonly entityLabel = 'Rotation pattern';
  protected readonly activityCategory = 'attendance';
  protected override readonly searchFields = ['code', 'name'] as const;
  /** Resolved lazily: both depend on this service. */
  private readonly shifts = () => this.injector.get(ShiftMockService);
  private readonly assignments = () => this.injector.get(ShiftAssignmentMockService);

  constructor() {
    super(MOCK_ROTATION_PATTERNS, 'rotation_patterns');
  }

  // ---- Reads: in use is live ------------------------------------------------------------------

  override getAll(): Observable<RotationPattern[]> {
    return this.respond(() => this.store().map((p) => this.withUse(p)));
  }

  override getById(id: number): Observable<RotationPattern> {
    return this.respond(() => this.withUse(this.require(id)));
  }

  protected override toListItem(entity: RotationPattern): RotationPattern {
    return this.withUse(entity);
  }

  /** True when a shift assignment row (applied or scheduled) names the pattern. */
  isInUse(id: number): boolean {
    return this.assignments().countForPattern(id) > 0;
  }

  /** Patterns with a step on the shift (blocks deleting it, like the API's foreign key). */
  countForShift(shiftId: number): number {
    return this.store().filter((p) => p.steps.some((s) => s.shiftId === shiftId)).length;
  }

  // ---- Writes -----------------------------------------------------------------------------------

  override createNow(model: CreateModel<RotationPattern>, log = true): RotationPattern {
    return this.withUse(super.createNow(model, log));
  }

  override updateNow(
    id: number,
    changes: UpdateModel<RotationPattern>,
    log = true,
  ): RotationPattern {
    // A status-only change is the API's activate / deactivate command, with its own entry.
    const keys = Object.keys(changes);
    const statusOnly = keys.length === 1 && keys[0] === 'status';
    const saved = super.updateNow(id, changes, log && !statusOnly);
    if (log && statusOnly) {
      const done = saved.status === 'Active' ? 'activated' : 'deactivated';
      this.activity.record(
        this.activityCategory,
        `${this.entityLabel} "${this.describe(saved)}" ${done}`,
      );
    }
    return this.withUse(saved);
  }

  protected override prepare(candidate: RotationPattern): void {
    candidate.code = normalizeCode(candidate.code ?? '');
    candidate.name = (candidate.name ?? '').trim();
    candidate.color = (candidate.color ?? '').trim();
    candidate.steps = normalizeSteps(candidate.steps ?? []);
    candidate.cycleDays = cycleDaysOf(candidate.steps);
    // Worked out on every read, never stored as true.
    candidate.inUse = false;
  }

  protected override validate(candidate: RotationPattern, isNew: boolean): void {
    const m = ROTATION_PATTERN_MESSAGES;
    const L = ROTATION_PATTERN_LIMITS;
    const steps = candidate.steps;

    // 1. The request shape (the API's request validator): the first failing rule per field.
    const shape: Record<string, string> = {};
    if (!candidate.code) shape['code'] = m.codeRequired;
    else if (candidate.code.length > L.codeMaxLength) shape['code'] = m.codeTooLong;
    else if (!CODE.test(candidate.code)) shape['code'] = m.codeInvalid;
    if (!candidate.name) shape['name'] = m.nameRequired;
    else if (candidate.name.length > L.nameMaxLength) shape['name'] = m.nameTooLong;
    if (steps.length === 0) shape['steps'] = m.noWorkingStep;
    else if (steps.length > L.maxSteps) shape['steps'] = m.tooManySteps;
    this.reject(shape);

    // 2. The record (RotationPattern.Validate): the colour, and one steps message in this order.
    const record: Record<string, string> = {};
    if (!COLOR.test(candidate.color ?? '')) record['color'] = m.colorInvalid;
    const stepsMessage = rotationStepsError(steps);
    if (stepsMessage) record['steps'] = stepsMessage;
    this.reject(record);

    // 3. Steps of a pattern in use never change (409).
    const existing = isNew ? undefined : this.findById(candidate.id);
    const stepsChanged = !existing || !sameSteps(existing.steps, steps);
    if (existing && stepsChanged && this.isInUse(existing.id)) {
      this.conflictError(m.stepsInUse);
    }

    // 4. The rules that need other records. An update that keeps the steps does not check the
    //    shifts again, so a pattern whose shift was deactivated since can still be renamed.
    const others: Record<string, string> = {};
    if (
      this.store().some(
        (p) => p.id !== candidate.id && p.code.toUpperCase() === candidate.code.toUpperCase(),
      )
    ) {
      others['code'] = m.codeTaken;
    }
    if (
      stepsChanged &&
      steps.some(
        (s) => s.shiftId !== null && this.shifts().findById(s.shiftId)?.status !== 'Active',
      )
    ) {
      others['steps'] = m.inactiveShift;
    }
    this.reject(others);
  }

  /** One validation error carrying every field message of a stage (the first is the summary). */
  private reject(errors: Record<string, string>): void {
    const messages = Object.values(errors);
    if (messages.length > 0) this.validationError(messages[0], errors);
  }

  protected override beforeDelete(entity: RotationPattern): void {
    if (this.isInUse(entity.id)) {
      this.conflictError(ROTATION_PATTERN_MESSAGES.deleteInUse);
    }
  }

  protected override describe(entity: RotationPattern): string {
    return entity.name;
  }

  private withUse(pattern: RotationPattern): RotationPattern {
    return { ...pattern, cycleDays: cycleDaysOf(pattern.steps), inUse: this.isInUse(pattern.id) };
  }
}

/** Sequence = array order from 1; only the step fields the API stores. */
function normalizeSteps(
  steps: readonly Partial<RotationPatternStep>[] | undefined,
): RotationPatternStep[] {
  return (steps ?? []).map((s, i) => ({
    sequence: i + 1,
    shiftId: s.shiftId ?? null,
    days: Number(s.days),
  }));
}

function sameSteps(a: readonly RotationPatternStep[], b: readonly RotationPatternStep[]): boolean {
  return (
    a.length === b.length && a.every((s, i) => s.shiftId === b[i].shiftId && s.days === b[i].days)
  );
}
