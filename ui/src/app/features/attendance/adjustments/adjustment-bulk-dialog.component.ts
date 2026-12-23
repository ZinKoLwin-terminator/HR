import { Component, computed, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { map, startWith } from 'rxjs';
import { AdjustmentBulkResult } from '../../../core/models/attendance.models';
import { isAppError } from '../../../core/models/common.models';
import { AttendanceAdjustmentDataService } from '../../../core/services/data/attendance-data.services';
import {
  ADJUSTMENT_REASON_MAX_LENGTH,
  MAX_BULK_ADJUSTMENT_EMPLOYEES,
} from '../../../core/utilities/attendance-adjustment';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import { OrganizationLookupService } from '../../organization/organization-lookups';
import { ADJUSTMENT_REASONS } from './adjustment-utils';

/** An employee the bulk dialog can pick (department and branch null when unknown). */
export interface BulkEmployee {
  id: number;
  employeeCode: string;
  name: string;
  departmentId: number | null;
  branchId: number | null;
}

export interface AdjustmentBulkData {
  /** The current employees, in display order. */
  employees: readonly BulkEmployee[];
}

type Day = 'full' | 'half';

/**
 * Bulk adjustment (HR and managers with attendance:Approve; managers: their direct reports): one
 * date and one pair of times for many employees. The server fills only the missing times and skips
 * who it cannot help; the requests made are Pending and need a decision. After saving the dialog
 * shows what was created and why each skipped employee was skipped, and closes with that result
 * (so the list reloads).
 */
@Component({
  selector: 'app-adjustment-bulk-dialog',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatDatepickerModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    FieldErrorComponent,
  ],
  template: `
    <header class="head head--ruled">
      <span class="tile" aria-hidden="true"><mat-icon>group_add</mat-icon></span>
      <div class="head__text">
        <h2 mat-dialog-title>Bulk adjustment</h2>
        <p>The same times for many employees on one date</p>
      </div>
      <button
        mat-icon-button
        type="button"
        aria-label="Close"
        [disabled]="saving()"
        (click)="close()"
      >
        <mat-icon>close</mat-icon>
      </button>
    </header>

    @if (result(); as res) {
      <mat-dialog-content class="body">
        <div class="outcome" role="status">
          <mat-icon aria-hidden="true">{{ res.created ? 'task_alt' : 'info' }}</mat-icon>
          <div>
            <strong>
              {{ res.created }} request{{ res.created === 1 ? '' : 's' }} created ·
              {{ res.skipped }} skipped
            </strong>
            <span>{{ res.date }} · created requests wait for approval</span>
          </div>
        </div>
        @if (skippedRows().length) {
          <section aria-labelledby="bulk-skipped-title">
            <h3 class="caps" id="bulk-skipped-title">Skipped</h3>
            <ul class="skipped">
              @for (row of skippedRows(); track row.employeeId) {
                <li>
                  <span class="skipped__who">
                    <strong>{{ row.name }}</strong>
                    @if (row.code) {
                      <span class="muted">{{ row.code }}</span>
                    }
                  </span>
                  <span class="skipped__why">{{ row.message }}</span>
                </li>
              }
            </ul>
          </section>
        }
      </mat-dialog-content>
      <mat-dialog-actions class="foot">
        <span class="spacer"></span>
        <button mat-flat-button type="button" (click)="close()">Done</button>
      </mat-dialog-actions>
    } @else {
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <mat-dialog-content class="body">
          @if (formError()) {
            <div class="banner" role="alert">
              <mat-icon aria-hidden="true">error</mat-icon>
              <span>{{ formError() }}</span>
            </div>
          }

          <section class="field" aria-labelledby="bulk-employees-label">
            <div class="pick-head">
              <span class="label" id="bulk-employees-label">
                Employees <span class="req" aria-hidden="true">*</span>
              </span>
              <span class="count" aria-live="polite">{{ selected().size }} selected</span>
            </div>
            <div class="filters">
              <mat-form-field subscriptSizing="dynamic" class="filters__search">
                <mat-icon matIconPrefix aria-hidden="true">search</mat-icon>
                <input
                  matInput
                  type="search"
                  placeholder="Search name or code"
                  aria-label="Search employees"
                  [value]="search()"
                  (input)="search.set($any($event.target).value)"
                />
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic">
                <mat-select
                  aria-label="Department"
                  placeholder="All departments"
                  [value]="departmentId()"
                  (selectionChange)="departmentId.set($event.value)"
                >
                  <mat-option [value]="null">All departments</mat-option>
                  @for (d of departments(); track d.id) {
                    <mat-option [value]="d.id">{{ d.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic">
                <mat-select
                  aria-label="Branch"
                  placeholder="All branches"
                  [value]="branchId()"
                  (selectionChange)="branchId.set($event.value)"
                >
                  <mat-option [value]="null">All branches</mat-option>
                  @for (b of branches(); track b.id) {
                    <mat-option [value]="b.id">{{ b.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            </div>
            <div class="pick-actions">
              <button mat-button type="button" [disabled]="!shown().length" (click)="selectShown()">
                Select all shown ({{ shown().length }})
              </button>
              <button mat-button type="button" [disabled]="!selected().size" (click)="clear()">
                Clear
              </button>
            </div>
            <div
              class="pick-list"
              role="group"
              aria-label="Employees to adjust"
              [class.pick-list--invalid]="!!employeeError()"
            >
              @for (e of shown(); track e.id) {
                <mat-checkbox [checked]="selected().has(e.id)" (change)="toggle(e.id)">
                  <span class="pick__name">{{ e.name }}</span>
                  <span class="pick__sub">{{ subtitle(e) }}</span>
                </mat-checkbox>
              } @empty {
                <p class="pick-empty">No employees match.</p>
              }
            </div>
            @if (employeeError()) {
              <p class="error" role="alert">{{ employeeError() }}</p>
            } @else if (tooMany()) {
              <p class="error" role="alert">
                Choose at most {{ maxEmployees }} employees at a time.
              </p>
            }
          </section>

          <div class="row">
            <div class="field">
              <label class="label" for="bulk-date">
                Date <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="bulk-date"
                  formControlName="date"
                  placeholder="dd/mm/yyyy"
                  autocomplete="off"
                  [matDatepicker]="bulkDatePicker"
                  [max]="today"
                />
                <mat-datepicker-toggle matIconSuffix [for]="bulkDatePicker" />
                <mat-datepicker #bulkDatePicker />
                <mat-error
                  ><app-field-error [control]="form.controls.date" label="Date"
                /></mat-error>
              </mat-form-field>
            </div>
            <div class="field">
              <span class="label" id="bulk-day-label">Day</span>
              <div class="day" role="group" aria-labelledby="bulk-day-label">
                @for (d of days; track d.value) {
                  <button
                    type="button"
                    class="day__option"
                    [class.is-on]="values().day === d.value"
                    [attr.aria-pressed]="values().day === d.value"
                    (click)="form.controls.day.setValue(d.value)"
                  >
                    {{ d.label }}
                  </button>
                }
              </div>
            </div>
          </div>

          <div class="row">
            <div class="field">
              <label class="label" for="bulk-in">
                Check-in <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input matInput id="bulk-in" type="time" formControlName="requestedCheckIn" />
                <mat-error
                  ><app-field-error [control]="form.controls.requestedCheckIn" label="Check-in"
                /></mat-error>
              </mat-form-field>
            </div>
            <div class="field">
              <label class="label" for="bulk-out">
                Check-out
                @if (checkOutRequired()) {
                  <span class="req" aria-hidden="true">*</span>
                }
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="bulk-out"
                  type="time"
                  formControlName="requestedCheckOut"
                  [attr.aria-describedby]="openCheckOut() ? 'bulk-out-hint' : null"
                />
                <mat-error
                  ><app-field-error [control]="form.controls.requestedCheckOut" label="Check-out"
                /></mat-error>
              </mat-form-field>
              @if (openCheckOut()) {
                <span class="hint" id="bulk-out-hint">
                  Still at work? Leave it empty: only missing check-ins are filled, and the
                  check-out punches complete the day.
                </span>
              }
            </div>
          </div>

          <p class="note">
            <mat-icon aria-hidden="true">info</mat-icon>
            <span>
              Employees who already have both times on this date are skipped; only missing times are
              filled (without a check-out, employees who already checked in are skipped too).
              Requests are created as Pending.
            </span>
          </p>

          <div class="field">
            <label class="label" for="bulk-reason">
              Reason <span class="req" aria-hidden="true">*</span>
            </label>
            <div class="chips" role="group" aria-label="Quick reasons">
              @for (reason of reasons; track reason) {
                <button
                  type="button"
                  class="chip"
                  [class.chip--on]="values().reason === reason"
                  [attr.aria-pressed]="values().reason === reason"
                  (click)="pickReason(reason)"
                >
                  {{ reason }}
                </button>
              }
            </div>
            <mat-form-field subscriptSizing="dynamic">
              <textarea
                matInput
                id="bulk-reason"
                rows="2"
                [attr.maxlength]="reasonMax"
                formControlName="reason"
                aria-label="Reason"
              ></textarea>
              <mat-error
                ><app-field-error [control]="form.controls.reason" label="Reason"
              /></mat-error>
            </mat-form-field>
          </div>
        </mat-dialog-content>

        <mat-dialog-actions class="foot">
          <span class="foot__note">Fields marked * are required</span>
          <span class="spacer"></span>
          <button mat-stroked-button type="button" [disabled]="saving()" (click)="close()">
            Cancel
          </button>
          <button mat-flat-button type="submit" [disabled]="saving()">
            @if (saving()) {
              <mat-spinner diameter="18" aria-hidden="true" />
            }
            <span>{{ saving() ? 'Saving…' : submitLabel() }}</span>
          </button>
        </mat-dialog-actions>
      </form>
    }
  `,
  styleUrls: ['../approvals/approval-dialog.scss'],
  styles: `
    .hint {
      margin-top: 4px;
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .pick-head,
    .pick-actions {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .pick-actions {
      justify-content: flex-start;
      margin: 4px 0;
    }
    .count {
      font-size: 12px;
      font-weight: 700;
      color: var(--app-color-primary);
    }
    .filters {
      display: grid;
      grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr);
      gap: 8px;
    }
    .pick-list {
      display: flex;
      flex-direction: column;
      max-height: 220px;
      overflow-y: auto;
      padding: 4px 6px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .pick-list--invalid {
      border-color: var(--mat-sys-error);
    }
    .pick__name {
      font-size: 13px;
      font-weight: 600;
    }
    .pick__sub {
      margin-left: 6px;
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .pick-empty {
      margin: 10px;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .day {
      display: flex;
      gap: 6px;
      align-items: center;
      height: 40px;
    }
    .day__option {
      height: 30px;
      padding: 0 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 999px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .day__option.is-on {
      border-color: var(--app-color-primary);
      background: var(--app-color-primary);
      color: #fff;
    }
    .day__option:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .note,
    .outcome {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin: 0;
      padding: 10px 12px;
      border-radius: var(--app-radius-md);
      background: light-dark(#dbeafe, rgb(59 130 246 / 18%));
      color: light-dark(#1e40af, #bfdbfe);
      font-size: 12.5px;
    }
    .note mat-icon {
      flex: none;
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .outcome div {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .outcome strong {
      font-size: 14px;
    }
    .skipped {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 300px;
      overflow-y: auto;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .skipped li {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 8px 12px;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
      font-size: 13px;
    }
    .skipped__who {
      display: flex;
      gap: 8px;
      align-items: baseline;
    }
    .skipped__why {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    @media (max-width: 599.98px) {
      .filters {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class AdjustmentBulkDialogComponent {
  protected readonly data = inject<AdjustmentBulkData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<AdjustmentBulkDialogComponent, AdjustmentBulkResult>>(MatDialogRef);
  private readonly adjustments = inject(AttendanceAdjustmentDataService);
  private readonly lookupService = inject(OrganizationLookupService);

  protected readonly today = todayIso();
  protected readonly reasons = ADJUSTMENT_REASONS;
  protected readonly reasonMax = ADJUSTMENT_REASON_MAX_LENGTH;
  protected readonly maxEmployees = MAX_BULK_ADJUSTMENT_EMPLOYEES;
  protected readonly days: { value: Day; label: string }[] = [
    { value: 'full', label: 'Full day' },
    { value: 'half', label: 'Half day' },
  ];

  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  /** The server's message about the employees. */
  protected readonly employeeError = signal('');
  /** The outcome once saved: the dialog then shows it instead of the form. */
  protected readonly result = signal<AdjustmentBulkResult | null>(null);

  // ---- Employee picker -----------------------------------------------------------------

  /** Department and branch names for the filters; empty lists when they cannot be loaded. */
  private readonly organization = rxResource({ stream: () => this.lookupService.organization() });
  private readonly departmentNames = computed(
    () => new Map((safeValue(this.organization)?.departments ?? []).map((d) => [d.id, d.name])),
  );
  private readonly branchNames = computed(
    () => new Map((safeValue(this.organization)?.branches ?? []).map((b) => [b.id, b.name])),
  );
  /** Only the departments and branches the employees are in. */
  protected readonly departments = computed(() =>
    this.usedOf(this.departmentNames(), (e) => e.departmentId),
  );
  protected readonly branches = computed(() => this.usedOf(this.branchNames(), (e) => e.branchId));

  protected readonly search = signal('');
  protected readonly departmentId = signal<number | null>(null);
  protected readonly branchId = signal<number | null>(null);
  protected readonly selected = signal<ReadonlySet<number>>(new Set());

  protected readonly shown = computed(() => {
    const term = this.search().trim().toLowerCase();
    const department = this.departmentId();
    const branch = this.branchId();
    return this.data.employees.filter(
      (e) =>
        (department === null || e.departmentId === department) &&
        (branch === null || e.branchId === branch) &&
        (!term ||
          e.name.toLowerCase().includes(term) ||
          e.employeeCode.toLowerCase().includes(term)),
    );
  });

  protected readonly tooMany = computed(() => this.selected().size > this.maxEmployees);

  protected readonly submitLabel = computed(() => {
    const n = this.selected().size;
    return n ? `Create for ${n} employee${n === 1 ? '' : 's'}` : 'Create requests';
  });

  // ---- Form ------------------------------------------------------------------------------

  protected readonly form = new FormGroup({
    date: new FormControl(this.today, {
      nonNullable: true,
      validators: [Validators.required, HrmsValidators.notInFuture],
    }),
    requestedCheckIn: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    // Required except for today (see checkOutRequired); checked on submit.
    requestedCheckOut: new FormControl('', { nonNullable: true }),
    day: new FormControl<Day>('full', { nonNullable: true }),
    reason: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        HrmsValidators.notBlank,
        Validators.maxLength(ADJUSTMENT_REASON_MAX_LENGTH),
      ],
    }),
  });

  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  /** Only today (still going on) may leave the check-out to the punches, as the API allows. */
  protected readonly checkOutRequired = computed(() => this.values().date !== this.today);

  /** Today with no check-out entered: the hint explains what happens. */
  protected readonly openCheckOut = computed(
    () => !this.checkOutRequired() && !this.values().requestedCheckOut,
  );

  private readonly byId = new Map(this.data.employees.map((e) => [e.id, e]));

  /** The skipped employees of the result, with their names. */
  protected readonly skippedRows = computed(() =>
    (this.result()?.employees ?? [])
      .filter((e) => e.outcome === 'Skipped')
      .map((e) => {
        const person = this.byId.get(e.employeeId);
        return {
          employeeId: e.employeeId,
          name: person?.name ?? `Employee #${e.employeeId}`,
          code: person?.employeeCode ?? '',
          message: e.message ?? '',
        };
      }),
  );

  constructor() {
    // A server message may depend on any field: editing anything lets the user try again.
    this.form.valueChanges.subscribe(() => {
      if (this.formError() && !this.saving()) this.formError.set('');
    });
  }

  protected subtitle(e: BulkEmployee): string {
    const parts = [
      e.employeeCode,
      this.departmentNames().get(e.departmentId ?? -1),
      this.branchNames().get(e.branchId ?? -1),
    ];
    return parts.filter(Boolean).join(' · ');
  }

  protected toggle(id: number): void {
    const next = new Set(this.selected());
    if (!next.delete(id)) next.add(id);
    this.setSelection(next);
  }

  protected selectShown(): void {
    const next = new Set(this.selected());
    for (const e of this.shown()) next.add(e.id);
    this.setSelection(next);
  }

  protected clear(): void {
    this.setSelection(new Set());
  }

  private setSelection(next: ReadonlySet<number>): void {
    this.selected.set(next);
    this.employeeError.set('');
    if (this.formError() && !this.saving()) this.formError.set('');
  }

  protected pickReason(reason: string): void {
    const control = this.form.controls.reason;
    control.setValue(reason);
    control.markAsDirty();
    control.markAsTouched();
  }

  protected submit(): void {
    if (this.saving()) return;
    this.form.markAllAsTouched();
    if (this.selected().size === 0) {
      this.employeeError.set('Choose at least one employee.');
    }
    const checkOut = this.form.controls.requestedCheckOut;
    if (!checkOut.value && this.checkOutRequired()) checkOut.setErrors({ required: true });
    if (this.form.invalid || this.selected().size === 0 || this.tooMany()) return;
    this.saving.set(true);
    this.formError.set('');
    const v = this.form.getRawValue();
    this.adjustments
      .createMany({
        employeeIds: [...this.selected()],
        date: v.date,
        requestedCheckIn: v.requestedCheckIn,
        requestedCheckOut: v.requestedCheckOut || null,
        requestedStatus: v.day === 'half' ? 'Half Day' : null,
        reason: v.reason.trim(),
      })
      .subscribe({
        next: (result) => {
          this.saving.set(false);
          this.result.set(result);
        },
        error: (error: unknown) => {
          this.saving.set(false);
          if (!isAppError(error)) {
            this.formError.set('The requests could not be saved. Please try again.');
            return;
          }
          this.formError.set(error.message);
          for (const [key, message] of Object.entries(error.fieldErrors ?? {})) {
            if (key === 'employeeIds') {
              this.employeeError.set(message);
              continue;
            }
            const control = this.form.get(key);
            control?.setErrors({ server: message });
            control?.markAsTouched();
          }
        },
      });
  }

  /** Closes with the result once saved (the list then reloads), else with nothing. */
  protected close(): void {
    this.dialogRef.close(this.result() ?? undefined);
  }

  private usedOf(
    names: ReadonlyMap<number, string>,
    key: (e: BulkEmployee) => number | null,
  ): { id: number; name: string }[] {
    const ids = new Set(this.data.employees.map(key));
    return [...names]
      .filter(([id]) => ids.has(id))
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
