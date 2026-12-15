import { Component, computed, inject, input, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { isAppError } from '../../../core/models/common.models';
import { fullName } from '../../../core/models/employee.models';
import { Shift } from '../../../core/models/attendance.models';
import { EmployeeBackgroundDataService } from '../../../core/services/data/employee-background-data.service';
import { EmployeeDataService } from '../../../core/services/data/employee-data.service';
import { ShiftDataService } from '../../../core/services/data/attendance-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { OrganizationLookupService } from '../../organization/organization-lookups';
import {
  EmployeeFormComponent,
  EmployeeFormData,
  EmployeeSaveResult,
} from './employee-form.component';
import { safeValue } from '../../../shared/utilities/resource-value';

/** What the page read of the background: the lists, or why they are missing. */
type BackgroundLoad = Pick<EmployeeFormData, 'background' | 'backgroundLoadError'>;

/** Shown where the background sections would be when they could not be read. */
export const BACKGROUND_LOAD_ERROR =
  'Family, work experience and qualifications could not be loaded. Reload the page to edit them.';

/** Routed wrapper: loads lookups (and the employee when editing), then shows the form. */
@Component({
  selector: 'app-employee-form-page',
  imports: [
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    EmptyStateComponent,
    EmployeeFormComponent,
  ],
  template: `
    <header class="form-header">
      <a mat-icon-button class="form-header__back" [routerLink]="backLink()" aria-label="Back">
        <mat-icon>arrow_back</mat-icon>
      </a>
      <div class="form-header__text">
        <h1>{{ title() }}</h1>
        <p>{{ description() }}</p>
      </div>
      @if (!employeeId()) {
        <span class="form-header__chip"
          ><span class="dot" aria-hidden="true"></span>Draft · not saved yet</span
        >
      }
    </header>

    @if (resource.error()) {
      <app-empty-state
        icon="person_off"
        title="Employee could not be loaded"
        message="The employee may have been deleted, or the data could not be read."
      >
        <a mat-flat-button routerLink="/employees/list">Back to employees</a>
      </app-empty-state>
    } @else if (formData(); as data) {
      <app-employee-form [data]="data" (saved)="onSaved($event)" (cancelled)="cancel()" />
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading form" />
    }
  `,
  styles: `
    .form-header {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: var(--app-spacing-lg, 20px);
    }
    .form-header__back {
      flex: none;
      border: 1px solid var(--mat-sys-outline-variant);
      background: var(--app-card-bg, var(--mat-sys-surface));
    }
    .form-header__text {
      flex: 1;
      min-width: 0;
    }
    h1 {
      margin: 0;
      font-size: 22px;
      line-height: 1.2;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: var(--app-color-primary);
    }
    p {
      margin: 2px 0 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .form-header__chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex: none;
      padding: 4px 12px;
      border-radius: 999px;
      background: var(--app-warning-container);
      color: var(--app-on-warning-container);
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }
    .dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: currentColor;
    }
  `,
})
export class EmployeeFormPageComponent implements HasUnsavedChanges {
  private readonly employeesApi = inject(EmployeeDataService);
  private readonly shiftsApi = inject(ShiftDataService);
  private readonly backgroundApi = inject(EmployeeBackgroundDataService);
  private readonly permissions = inject(PermissionService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly router = inject(Router);
  private readonly toast = inject(UiNotificationService);

  /** `:id` route parameter (absent when adding). */
  readonly id = input<string>();
  private readonly employeeId = computed(() => {
    const raw = this.id();
    return raw ? Number(raw) : null;
  });

  protected readonly resource = rxResource({
    params: () => ({ id: this.employeeId() }),
    stream: ({ params }) =>
      forkJoin({
        org: this.lookupService.load(),
        shifts: this.shiftsApi.getAll().pipe(catchError(() => of([] as Shift[]))),
        employee: params.id ? this.employeesApi.getById(params.id) : of(null),
        suggestedCode: params.id ? of(null) : this.employeesApi.nextEmployeeCode(),
        background: this.loadBackground(params.id),
      }),
  });

  /**
   * The background of the employee being edited, for roles that may read it. Null when adding, or
   * when it cannot be read: the form then leaves the background sections out instead of failing,
   * so a save can never replace rows the user did not see. A refusal (403) just hides them; any
   * other failure also carries a notice, so the missing sections are not taken for deleted data.
   */
  private loadBackground(id: number | null): Observable<BackgroundLoad> {
    if (!id || !this.permissions.can('employees:ViewSensitive')) {
      return of({ background: null, backgroundLoadError: null });
    }
    return this.backgroundApi.get(id).pipe(
      map((background): BackgroundLoad => ({ background, backgroundLoadError: null })),
      catchError((error: unknown) =>
        of<BackgroundLoad>({
          background: null,
          backgroundLoadError:
            isAppError(error) && error.code === 'Forbidden' ? null : BACKGROUND_LOAD_ERROR,
        }),
      ),
    );
  }

  protected readonly formData = computed<EmployeeFormData | null>(() => {
    const v = safeValue(this.resource);
    return v
      ? {
          lookups: { org: v.org, shifts: v.shifts },
          employee: v.employee,
          suggestedCode: v.suggestedCode,
          background: v.background.background,
          backgroundLoadError: v.background.backgroundLoadError,
        }
      : null;
  });

  protected readonly title = computed(() => (this.employeeId() ? 'Edit employee' : 'Add employee'));
  protected readonly description = computed(() => {
    const employee = safeValue(this.resource)?.employee;
    return employee
      ? `${fullName(employee)} · ${employee.employeeCode}`
      : 'Create a new employee record. Fields marked * are required.';
  });
  protected readonly backLink = computed(() =>
    this.employeeId() ? ['/employees', this.employeeId()] : ['/employees/list'],
  );

  private readonly form = viewChild(EmployeeFormComponent);

  hasUnsavedChanges(): boolean {
    return this.form()?.hasUnsavedChanges() ?? false;
  }

  protected onSaved({
    employee,
    account,
    accountError,
    background,
    backgroundError,
  }: EmployeeSaveResult): void {
    const saved = `Employee "${fullName(employee)}" ${this.employeeId() ? 'updated' : 'created'}`;
    if (background === 'failed') {
      // The employee is stored; only the background was refused. One toast, so it is not replaced.
      const accountNote =
        account === 'failed'
          ? ` The user account was not created either${accountError ? `: ${accountError}` : '.'} Add it from Settings > Users.`
          : account === 'created'
            ? ' The user account was created.'
            : '';
      this.toast.error(
        `${saved}, but the family, work experience and qualifications were not saved${backgroundError ? `: ${backgroundError}` : '.'} Add them by editing the employee.${accountNote}`,
      );
    } else if (account === 'failed') {
      // The employee is stored; only the account was refused. One toast, so it is not replaced.
      this.toast.error(
        `${saved}, but the user account was not created${accountError ? `: ${accountError}` : '.'} Add it from Settings > Users.`,
      );
    } else if (account === 'created') {
      this.toast.success(`${saved} with a user account.`);
    } else {
      this.toast.success(`${saved} successfully.`);
    }
    this.router.navigate(['/employees', employee.id]);
  }

  protected cancel(): void {
    this.router.navigate(this.backLink());
  }
}
