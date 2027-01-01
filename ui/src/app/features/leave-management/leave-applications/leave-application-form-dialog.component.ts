import { Component, computed, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';
import { Holiday } from '../../../core/models/attendance.models';
import { isAppError } from '../../../core/models/common.models';
import { Employee } from '../../../core/models/employee.models';
import {
  HalfDayPeriod,
  LeaveApplication,
  LeaveBalance,
  LeaveType,
  UnpaidLeavePreview,
  UnpaidLeaveRequest,
} from '../../../core/models/leave.models';
import {
  LeaveApplicationDataService,
  LeaveBalanceDataService,
} from '../../../core/services/data/leave-data.services';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import {
  ALLOWED_FILE_EXTENSIONS,
  MAX_FILE_BYTES,
} from '../../../shared/components/form-field/form-field.component';
import { todayIso } from '../../../shared/utilities/date.util';
import { EmployeeRef, employeeLabel } from '../../organization/organization-lookups';
import { compareLeaveTypes } from '../leave-types/leave-type-utils';
import { daysText, leaveDays } from './leave-application-utils';
import { LeaveDayCellsComponent } from './leave-day-cells.component';
import { UnpaidDaysNoticeComponent } from './unpaid-days-notice.component';

export interface LeaveApplicationFormData {
  /** The draft to edit, or null to apply. */
  application: LeaveApplication | null;
  employees: readonly (Employee | EmployeeRef)[];
  types: readonly LeaveType[];
  holidays: readonly Holiday[];
  weekendDays: readonly number[];
  /** The signed-in person's employee, chosen by default when applying. */
  ownEmployeeId: number | null;
  /** Employee to apply for (e.g. from their balances); wins over `ownEmployeeId`. */
  employeeId?: number | null;
}

export interface LeaveApplicationFormResult {
  application: LeaveApplication;
  submitted: boolean;
}

/** A leave type card: what is left this year, or why it can't be chosen. */
interface TypeOption {
  type: LeaveType;
  available: boolean;
  hint: string;
  /** Days left this year; null when not known (no employee chosen or balances not readable). */
  left: number | null;
}

/** A full day, or the morning or afternoon of a single date. */
type DayPart = 'Full' | HalfDayPeriod;

const DAY_PARTS: readonly { value: DayPart; label: string }[] = [
  { value: 'Full', label: 'Full day' },
  { value: 'Morning', label: 'Morning' },
  { value: 'Afternoon', label: 'Afternoon' },
];

/**
 * Apply for leave, or edit a draft: employee, leave type cards with what is left, dates with the
 * days they use, reason and a supporting document. "Save as draft" keeps it for later and needs
 * only the employee and the leave type (as the API); "Submit request" also needs the dates and a
 * reason, then saves and sends it to the approver in one go.
 */
@Component({
  selector: 'app-leave-application-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatDatepickerModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    FieldErrorComponent,
    LeaveDayCellsComponent,
    UnpaidDaysNoticeComponent,
  ],
  templateUrl: './leave-application-form-dialog.component.html',
  styleUrl: './leave-application-form-dialog.component.scss',
})
export class LeaveApplicationFormDialogComponent {
  protected readonly data = inject<LeaveApplicationFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<LeaveApplicationFormDialogComponent, LeaveApplicationFormResult>>(
      MatDialogRef,
    );
  private readonly applications = inject(LeaveApplicationDataService);
  private readonly balancesApi = inject(LeaveBalanceDataService);

  protected readonly isEdit = this.data.application !== null;
  protected readonly dayParts = DAY_PARTS;
  protected readonly accept = ALLOWED_FILE_EXTENSIONS.map((e) => `.${e}`).join(',');
  protected readonly label = employeeLabel;

  protected readonly saving = signal<'draft' | 'submit' | null>(null);
  protected readonly formError = signal('');
  /** Set once "Submit" has been tried, so the submit-only rules show. */
  protected readonly triedSubmit = signal(false);
  protected readonly fileError = signal('');
  /** A draft saved here whose submit then failed: later saves update it, closing reports it. */
  private saved: LeaveApplication | null = this.data.application;

  protected readonly employees = [...this.data.employees].sort((a, b) =>
    employeeLabel(a).localeCompare(employeeLabel(b)),
  );

  protected readonly form = new FormGroup({
    employeeId: new FormControl<number | null>(this.initialEmployee(), Validators.required),
    leaveTypeId: new FormControl<number | null>(
      this.data.application?.leaveTypeId ?? null,
      Validators.required,
    ),
    // Dates and reason are optional in a draft; "Submit request" checks them (see `missing`).
    startDate: new FormControl(this.data.application?.startDate ?? '', { nonNullable: true }),
    endDate: new FormControl(this.data.application?.endDate ?? '', { nonNullable: true }),
    // A half day saved without its half (older data, the mobile app's "HalfDay") opens as Morning.
    dayPart: new FormControl<DayPart>(
      this.data.application?.halfDay ? (this.data.application.halfDayPeriod ?? 'Morning') : 'Full',
      { nonNullable: true },
    ),
    reason: new FormControl(this.data.application?.reason ?? '', {
      nonNullable: true,
      validators: [Validators.maxLength(500)],
    }),
    documentName: new FormControl(this.data.application?.documentName ?? '', {
      nonNullable: true,
    }),
  });

  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  private readonly employee = computed(() =>
    this.data.employees.find((e) => e.id === this.values().employeeId),
  );

  /** The year whose balance applies: the year the leave starts (this year until a date is set). */
  private readonly year = computed(() =>
    Number((this.values().startDate || todayIso()).slice(0, 4)),
  );

  /** Balances of the chosen employee for that year; null when unknown or not readable. */
  private readonly balances = rxResource({
    params: () => {
      const id = this.values().employeeId;
      return id ? { id, year: this.year() } : undefined;
    },
    stream: ({ params }): Observable<LeaveBalance[] | null> =>
      this.balancesApi
        .getForEmployee(params.id, params.year)
        .pipe(catchError(() => of(null as LeaveBalance[] | null))),
  });

  protected readonly typeOptions = computed<TypeOption[]>(() => {
    const employee = this.employee();
    const gender = employee && 'gender' in employee ? employee.gender : undefined;
    const balances = this.balances.hasValue() ? this.balances.value() : null;
    const current = this.data.application?.leaveTypeId;
    return this.data.types
      .filter((t) => t.status === 'Active' || t.id === current)
      .sort(compareLeaveTypes)
      .map((type) => {
        const doc = type.requiresDocument ? ' · document' : '';
        const genderOk = !type.eligibleGender || !gender || type.eligibleGender === gender;
        const balance = balances?.find((b) => b.leaveTypeId === type.id);
        // Balances list only the types the employee may take, so a missing one is not available.
        const available = type.status === 'Active' && genderOk && (!balances || !!balance);
        const left = balance ? balance.available : null;
        const hint = !available
          ? 'Not available'
          : left !== null
            ? `${daysText(left)} left${doc}`
            : `${daysText(type.defaultDaysPerYear)} a year${doc}`;
        return { type, available, hint, left };
      });
  });

  protected readonly selectedType = computed(() =>
    this.typeOptions().find((o) => o.type.id === this.values().leaveTypeId),
  );

  protected readonly days = computed(() => {
    const v = this.values();
    const employee = this.employee();
    return leaveDays(
      v.startDate,
      v.endDate,
      v.dayPart !== 'Full',
      this.data.weekendDays,
      this.data.holidays,
      employee && 'companyId' in employee ? employee.companyId : null,
      v.dayPart === 'Full' ? null : v.dayPart,
    );
  });

  protected readonly singleDate = computed(() => {
    const v = this.values();
    return !!v.startDate && v.startDate === v.endDate;
  });

  /** Problems with the dates: these block a draft too, since the server refuses them. */
  protected readonly dateError = computed(() => {
    const v = this.values();
    if (!v.startDate && !v.endDate) return '';
    if (!v.startDate) return 'Choose the first day too, or clear the last day.';
    if (!v.endDate) return 'Choose the last day too, or clear the first day.';
    if (v.endDate < v.startDate) return "The last day can't be before the first day.";
    if (this.days().cells.length === 0) return 'Choose a shorter range (at most a year).';
    if (this.days().count === 0) {
      return 'Every chosen day is a weekend or holiday. Choose at least one working day.';
    }
    const type = this.selectedType()?.type;
    if (type && this.days().count > type.maxConsecutiveDays) {
      return `${type.name} is limited to ${daysText(type.maxConsecutiveDays)} at a time.`;
    }
    return '';
  });

  /** More days than are left: allowed in a draft, refused on submit. */
  protected readonly balanceError = computed(() => {
    const option = this.selectedType();
    const count = this.days().count;
    if (!option || option.left === null || !count || count <= option.left) return '';
    return `Only ${daysText(option.left)} of ${option.type.name} left. Shorten the dates or choose another leave type.`;
  });

  /** What the sandwich rule is asked about; empty while the dates or the leave type rule it out. */
  private readonly unpaidKey = computed(() => {
    const v = this.values();
    const type = this.selectedType()?.type;
    if (!v.employeeId || !type?.sandwichRule || !type.isPaid) return '';
    if (!v.startDate || !v.endDate || v.dayPart !== 'Full' || this.dateError()) return '';
    return JSON.stringify({
      employeeId: v.employeeId,
      leaveTypeId: type.id,
      startDate: v.startDate,
      endDate: v.endDate,
      halfDay: false,
      applicationId: this.data.application?.id ?? null,
    } satisfies UnpaidLeaveRequest);
  });
  private readonly unpaidRes = rxResource({
    params: () => this.unpaidKey() || undefined,
    stream: ({ params }) =>
      this.applications
        .previewUnpaidDays(JSON.parse(params) as UnpaidLeaveRequest)
        .pipe(catchError(() => of([] as UnpaidLeavePreview[]))),
  });
  /** Days that may become unpaid. A hint only: the server decides when the leave is approved. */
  protected readonly unpaidDays = computed(() =>
    this.unpaidRes.hasValue() ? this.unpaidRes.value() : [],
  );

  /** What "Submit request" still needs that a draft may leave out. */
  protected readonly missing = computed(() => {
    const v = this.values();
    return { dates: !v.startDate && !v.endDate, reason: !v.reason.trim() };
  });

  protected readonly documentMissing = computed(
    () => !!this.selectedType()?.type.requiresDocument && !this.values().documentName,
  );

  /** "2 days of leave · 13 of 15 left after this · weekends and holidays excluded" */
  protected readonly summary = computed(() => {
    const count = this.days().count;
    const left = this.selectedType()?.left ?? null;
    const parts: string[] = [];
    if (left !== null && count <= left) parts.push(`${left - count} of ${left} left after this`);
    if (this.days().skipsDays) parts.push('weekends and holidays excluded');
    return {
      count,
      label: count === 1 ? 'day of leave' : 'days of leave',
      rest: parts.join(' · '),
    };
  });

  constructor() {
    this.form.valueChanges.subscribe(() => {
      const v = this.form.getRawValue();
      // A half day covers one date: switch back to a full day when the range grows.
      if (v.dayPart !== 'Full' && (!v.startDate || v.startDate !== v.endDate)) {
        this.form.controls.dayPart.setValue('Full');
      }
      // Changing the employee can make the chosen type unavailable (e.g. maternity leave).
      const option = this.typeOptions().find((o) => o.type.id === v.leaveTypeId);
      if (option && !option.available && v.leaveTypeId !== this.data.application?.leaveTypeId) {
        this.form.controls.leaveTypeId.setValue(null);
      }
      if (this.formError() && !this.saving()) this.formError.set('');
    });
  }

  protected chooseType(option: TypeOption): void {
    if (!option.available) return;
    this.form.controls.leaveTypeId.setValue(option.type.id);
    this.form.controls.leaveTypeId.markAsTouched();
  }

  protected setDayPart(value: DayPart): void {
    if (value !== 'Full' && !this.singleDate()) return;
    this.form.controls.dayPart.setValue(value);
  }

  /** The first day also fills the last day when it is empty or earlier. */
  protected onStartChange(): void {
    const { startDate, endDate } = this.form.getRawValue();
    if (startDate && (!endDate || endDate < startDate)) {
      this.form.controls.endDate.setValue(startDate);
    }
  }

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // allow choosing the same file again
    if (!file) return;
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!(ALLOWED_FILE_EXTENSIONS as readonly string[]).includes(extension)) {
      this.fileError.set('Choose a PDF, Word, PNG or JPG file.');
    } else if (file.size > MAX_FILE_BYTES) {
      this.fileError.set('The file is larger than 5 MB.');
    } else {
      this.fileError.set('');
      this.form.controls.documentName.setValue(file.name);
      this.form.controls.documentName.markAsDirty();
    }
  }

  protected removeFile(): void {
    this.form.controls.documentName.setValue('');
    this.form.controls.documentName.markAsDirty();
  }

  protected cancel(): void {
    // A draft saved by a submit that then failed is still news to the list.
    this.dialogRef.close(
      this.saved && this.saved !== this.data.application
        ? { application: this.saved, submitted: false }
        : undefined,
    );
  }

  protected save(submit: boolean): void {
    if (this.saving()) return;
    this.triedSubmit.set(submit);
    this.form.markAllAsTouched();
    const missing = this.missing();
    const blocked =
      this.form.invalid ||
      !!this.dateError() ||
      (submit &&
        (missing.dates || missing.reason || !!this.balanceError() || this.documentMissing()));
    if (blocked) return;

    this.saving.set(submit ? 'submit' : 'draft');
    this.formError.set('');
    const v = this.form.getRawValue();
    const halfDay = v.dayPart !== 'Full' && !!v.startDate && v.startDate === v.endDate;
    const values = {
      employeeId: v.employeeId!,
      leaveTypeId: v.leaveTypeId!,
      startDate: v.startDate || null,
      endDate: v.endDate || null,
      halfDay,
      halfDayPeriod: halfDay && v.dayPart !== 'Full' ? v.dayPart : null,
      reason: v.reason.trim() || null,
      documentName: v.documentName || null,
      days: this.days().count,
    };
    const existing = this.saved;
    const write = existing
      ? this.applications.update(existing.id, { ...this.withoutId(existing), ...values })
      : this.applications.create(values as Omit<LeaveApplication, 'id'>);

    write
      .pipe(
        switchMap((draft) => {
          this.saved = draft;
          return submit ? this.applications.submit(draft.id) : of(draft);
        }),
      )
      .subscribe({
        next: (application) => this.dialogRef.close({ application, submitted: submit }),
        error: (error: unknown) => this.fail(error),
      });
  }

  private fail(error: unknown): void {
    this.saving.set(null);
    const keptAsDraft = this.saved && this.saved !== this.data.application && !this.isEdit;
    const suffix = keptAsDraft ? ` It was saved as draft ${this.saved!.applicationNo}.` : '';
    if (isAppError(error)) {
      this.formError.set(error.message + suffix);
      for (const [key, message] of Object.entries(error.fieldErrors ?? {})) {
        const control = this.form.get(key);
        if (control) {
          control.setErrors({ server: message });
          control.markAsTouched();
        }
      }
    } else {
      this.formError.set(`The leave request could not be saved. Please try again.${suffix}`);
    }
  }

  private withoutId(a: LeaveApplication): Omit<LeaveApplication, 'id'> {
    const copy: Partial<LeaveApplication> = { ...a };
    delete copy.id;
    return copy as Omit<LeaveApplication, 'id'>;
  }

  private initialEmployee(): number | null {
    const d = this.data;
    if (d.application) return d.application.employeeId;
    if (d.employeeId && d.employees.some((e) => e.id === d.employeeId)) return d.employeeId;
    if (d.ownEmployeeId && d.employees.some((e) => e.id === d.ownEmployeeId)) {
      return d.ownEmployeeId;
    }
    return d.employees.length === 1 ? d.employees[0].id : null;
  }
}
