import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { RotationPattern, RotationPatternStep } from '../../core/models/attendance.models';
import {
  CreateModel,
  PagedResult,
  PageRequest,
  UpdateModel,
} from '../../core/models/common.models';
import { RotationPatternDataService } from '../../core/services/data/attendance-data.services';
import { cycleDaysOf } from '../../core/utilities/shift-rotation';
import { HttpCrudService } from '../http-crud.service';

/** The DTO, with the row version the shared base remembers. */
type RotationPatternApi = RotationPattern & { rowVersion?: string };

/**
 * Rotation patterns: `MapCrud` at `/api/rotation-patterns` (module attendance; changes need
 * attendance:Edit) plus the shared activate / deactivate commands for a status-only change.
 *
 *  - Create body: `{ code, name, color, status, steps: [{ shiftId, days }] }` (the sequence is the
 *    array order, from 1).
 *  - Update body: `{ code, name, color, steps, rowVersion }` (status never goes in a PUT).
 *  - 409: the steps of a pattern in use cannot change, a pattern in use cannot be deleted, or the
 *    row changed meanwhile.
 *
 * Responses are normalised: steps by sequence, `cycleDays` and `inUse` filled in when missing.
 */
@Injectable({ providedIn: 'root' })
export class RotationPatternHttpService
  extends HttpCrudService<RotationPatternApi>
  implements RotationPatternDataService
{
  protected readonly resource = 'rotation-patterns';
  protected readonly filterKeys = ['status'] as const;
  protected override readonly sortKeys = ['id', 'code', 'name', 'status'] as const;

  override getAll(): Observable<RotationPatternApi[]> {
    return super.getAll().pipe(map((items) => items.map(normalizePattern)));
  }

  override getById(id: number): Observable<RotationPatternApi> {
    return super.getById(id).pipe(map(normalizePattern));
  }

  override query(
    request: PageRequest<Record<string, unknown>>,
  ): Observable<PagedResult<RotationPatternApi>> {
    return super
      .query(request)
      .pipe(map((page) => ({ ...page, items: page.items.map(normalizePattern) })));
  }

  override create(model: CreateModel<RotationPatternApi>): Observable<RotationPatternApi> {
    const body = {
      code: model.code,
      name: model.name,
      color: model.color,
      status: model.status,
      steps: stepBody(model.steps),
    };
    return super.create(body as CreateModel<RotationPatternApi>).pipe(map(normalizePattern));
  }

  override update(
    id: number,
    changes: UpdateModel<RotationPatternApi>,
  ): Observable<RotationPatternApi> {
    // Only the fields of the update body: the read-only cycleDays / inUse never go back.
    const fields: Record<string, unknown> = {};
    for (const key of ['code', 'name', 'color', 'status', 'rowVersion'] as const) {
      if (changes[key] !== undefined) fields[key] = changes[key];
    }
    if (changes.steps !== undefined) fields['steps'] = stepBody(changes.steps);
    return super.update(id, fields as UpdateModel<RotationPatternApi>).pipe(map(normalizePattern));
  }
}

function stepBody(steps: readonly Pick<RotationPatternStep, 'sequence' | 'shiftId' | 'days'>[]) {
  return steps.map((s) => ({ shiftId: s.shiftId ?? null, days: s.days }));
}

/** Steps in sequence order, read-only fields filled in, nothing else changed. */
export function normalizePattern(dto: RotationPatternApi): RotationPatternApi {
  const steps = [...(dto.steps ?? [])]
    .map((s, i) => ({ sequence: s.sequence ?? i + 1, shiftId: s.shiftId ?? null, days: s.days }))
    .sort((a, b) => a.sequence - b.sequence);
  return {
    ...dto,
    steps,
    cycleDays: dto.cycleDays ?? cycleDaysOf(steps),
    inUse: dto.inUse ?? false,
  };
}
