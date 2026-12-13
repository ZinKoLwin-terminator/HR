import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { Router, RouterLink } from '@angular/router';
import { forkJoin, merge, of, startWith } from 'rxjs';
import { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { isAppError } from '../../../core/models/common.models';
import { Branch, BranchType } from '../../../core/models/organization.models';
import { BranchDataService } from '../../../core/services/data/organization-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { FieldConfig, FieldOption, FormValues } from '../../../shared/components/crud/crud.models';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { FormFieldComponent } from '../../../shared/components/form-field/form-field.component';
import { LocationPickerComponent } from '../../../shared/components/location-picker/location-picker.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import {
  FieldFormGroup,
  buildFormGroup,
  normalizeValues,
  wireAdaptiveFields,
} from '../../../shared/forms/form-builder';
import { safeValue } from '../../../shared/utilities/resource-value';
import { companyInitials } from '../companies/company-fields';
import { OrganizationLookupService, options } from '../organization-lookups';
import { BRANCH_TYPES, branchDetailFields, geofenceValues } from './branch-fields';

interface FormSection {
  id: string;
  title: string;
  description: string;
  fields: FieldConfig[];
  /** Shows the branch-type chips after the fields. */
  withType?: boolean;
  /** Shows the map that sets the latitude and longitude after the fields. */
  withMap?: boolean;
}

interface FormState {
  /** The branch being edited; null when adding one. */
  branch: Branch | null;
  form: FieldFormGroup;
  type: FormControl<BranchType>;
  active: FormControl<boolean>;
  fields: FieldConfig[];
  sections: FormSection[];
}

/**
 * Full-page branch form, laid out like the company form: adds a branch at `branches/new`
 * (`?companyId=` preselects the company) or edits one at `branches/:id/edit`.
 */
@Component({
  selector: 'app-branch-form-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    MatProgressSpinnerModule,
    MatSlideToggleModule,
    EmptyStateComponent,
    FormFieldComponent,
    LocationPickerComponent,
    StatusBadgeComponent,
  ],
  templateUrl: './branch-form-page.component.html',
  // Shared with the company form page, so both forms look the same.
  styleUrl: '../record-form.scss',
})
export class BranchFormPageComponent implements HasUnsavedChanges {
  private readonly branches = inject(BranchDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly router = inject(Router);
  private readonly toast = inject(UiNotificationService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly permissions = inject(PermissionService);

  /** `:id` route parameter; absent on `branches/new`. */
  readonly id = input<string>();
  /** Optional `?companyId=` to preselect the company of a new branch. */
  readonly companyId = input<string>();
  /** `?complete=1`: opened from "Complete now"; focuses the first blank optional detail. */
  readonly complete = input<string>();

  protected readonly types = BRANCH_TYPES;
  protected readonly branchId = computed(() => (this.id() ? Number(this.id()) : null));

  protected readonly data = rxResource({
    params: () => ({ id: this.branchId() }),
    stream: ({ params }) =>
      forkJoin({
        lookups: this.lookupService.load(),
        branch: params.id === null ? of(null) : this.branches.getById(params.id),
      }),
  });

  /** The form, built once the lookups (and the branch, when editing) are loaded. */
  protected readonly state = computed<FormState | null>(() => {
    const d = safeValue(this.data);
    if (!d) return null;
    const { lookups: l, branch } = d;
    const usedCodes = new Set(
      l.branches.filter((b) => b.id !== branch?.id).map((b) => b.code.toUpperCase()),
    );
    const companyOptions: FieldOption[] = options(l.companies, (c) => `${c.name} (${c.code})`);
    const company: FieldConfig = {
      key: 'companyId',
      label: 'Company',
      type: 'select',
      required: true,
      options: () => companyOptions,
    };
    const canPick = untracked(() => this.permissions.can('employees:View'));
    const detail = branchDetailFields(l.employees, canPick, usedCodes).map((f) =>
      branch && f.lockedOnEdit ? { ...f, hint: "Can't be changed after creation." } : f,
    );
    const fields = [company, ...detail];
    const byKey = new Map(fields.map((f) => [f.key, f]));
    const pick = (keys: string[]) => keys.map((k) => byKey.get(k)!);
    const sections: FormSection[] = [
      {
        id: 'branch',
        title: 'Branch',
        description:
          'The company it belongs to and how it is identified. The code is fixed once saved.',
        fields: pick(['companyId', 'code', 'name']),
        withType: true,
      },
      {
        id: 'location',
        title: 'Location',
        description: 'Where the branch is.',
        fields: pick(['address', 'city', 'country']),
      },
      {
        id: 'contact',
        title: 'Contact',
        description: 'How employees and other branches reach it.',
        fields: pick(['email', 'phone']),
      },
      {
        id: 'management',
        title: 'Management',
        description: 'Who runs the branch and when it opened.',
        fields: pick(['managerEmployeeId', 'openedDate']),
      },
      {
        id: 'geofence',
        title: 'Attendance location',
        description:
          'Whether check-ins must be near this branch. Pin it on the map, and try Monitor before Enforce.',
        fields: pick(['geofenceMode', 'geofenceRadiusMeters', 'latitude', 'longitude']),
        withMap: true,
      },
    ];
    const locked = new Set(branch ? ['code'] : []);
    const preset = Number(untracked(() => this.companyId()));
    const initial: FormValues = branch
      ? { ...(branch as unknown as FormValues), ...geofenceValues(branch) }
      : {
          country: 'Myanmar',
          managerEmployeeId: null,
          ...geofenceValues(),
          companyId: l.companies.some((c) => c.id === preset) ? preset : null,
        };
    const form = buildFormGroup(fields, initial, { disabledKeys: locked });
    wireAdaptiveFields(fields, form, locked);
    return {
      branch,
      form,
      type: new FormControl<BranchType>(branch?.type ?? 'Branch', { nonNullable: true }),
      active: new FormControl((branch?.status ?? 'Active') === 'Active', { nonNullable: true }),
      fields,
      sections,
    };
  });

  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly formError = signal('');
  protected readonly submitted = signal(false);
  /** Bumps on every edit so the header and the bar follow the form. */
  private readonly tick = signal(0);

  /** Name and code for the header: the saved ones, or what is typed so far for a new branch. */
  protected readonly heading = computed(() => {
    this.tick();
    const s = this.state();
    if (s?.branch) return { name: s.branch.name, code: s.branch.code };
    const raw = (s?.form.getRawValue() ?? {}) as FormValues;
    return {
      name: String(raw['name'] ?? '').trim() || 'New branch',
      code: String(raw['code'] ?? '').trim(),
    };
  });
  protected readonly initials = computed(() =>
    this.heading().name === 'New branch' ? '+' : companyInitials(this.heading().name),
  );
  /** Where Back and Cancel go: the branch's page, or the list when adding. */
  protected readonly backLink = computed(() =>
    this.branchId() === null
      ? ['/organization/branches']
      : ['/organization/branches', this.branchId()],
  );

  protected readonly dirty = computed(() => {
    this.tick();
    const s = this.state();
    return !!s && (s.form.dirty || s.type.dirty || s.active.dirty);
  });

  protected readonly invalidCount = computed(() => {
    this.tick();
    const s = this.state();
    if (!s) return 0;
    return Object.values(s.form.controls).filter(
      (c) => c.invalid && (c.touched || this.submitted()),
    ).length;
  });

  constructor() {
    effect((onCleanup) => {
      const s = this.state();
      if (!s) return;
      // Untracked: the first (synchronous) run must not make this effect depend on formError.
      const sub = untracked(() =>
        merge(s.form.events, s.type.valueChanges, s.active.valueChanges)
          .pipe(startWith(null))
          .subscribe(() => {
            this.tick.update((n) => n + 1);
            if (this.formError() && !this.saving()) this.formError.set('');
          }),
      );
      onCleanup(() => sub.unsubscribe());
      if (s.branch && untracked(() => this.complete())) {
        this.focusFirstBlank();
      }
    });
  }

  hasUnsavedChanges(): boolean {
    return this.dirty() && !this.saved();
  }

  protected control(state: FormState, field: FieldConfig): AbstractControl {
    return state.form.controls[field.key];
  }

  protected optionsFor(state: FormState, field: FieldConfig): FieldOption[] {
    this.tick();
    return (
      field.options?.(state.form.getRawValue() as FormValues, {
        id: state.branch?.id ?? null,
      }) ?? []
    );
  }

  protected chooseType(state: FormState, type: BranchType): void {
    state.type.setValue(type);
    state.type.markAsDirty();
  }

  protected cancel(): void {
    this.router.navigate(this.backLink());
  }

  /** "Complete now": the first optional detail still blank gets the focus, once rendered. */
  private focusFirstBlank(): void {
    setTimeout(() => {
      for (const key of ['address', 'email', 'phone']) {
        const field = this.host.nativeElement.querySelector<HTMLInputElement>(
          `app-form-field[data-field="${key}"] input`,
        );
        if (field && !field.value) {
          field.focus();
          return;
        }
      }
    });
  }

  protected submit(): void {
    const s = this.state();
    if (!s || this.saving()) return;
    this.submitted.set(true);
    this.formError.set('');
    s.form.markAllAsTouched();
    this.tick.update((n) => n + 1);
    if (s.form.invalid) {
      queueMicrotask(() =>
        this.host.nativeElement
          .querySelector<HTMLElement>(
            '.mat-form-field-invalid input, .mat-form-field-invalid .mat-mdc-select',
          )
          ?.focus(),
      );
      return;
    }
    this.saving.set(true);
    const values = {
      ...normalizeValues(s.fields, s.form.getRawValue() as FormValues),
      type: s.type.value,
      status: s.active.value ? 'Active' : 'Inactive',
    };
    const request = s.branch
      ? this.branches.update(s.branch.id, values as Partial<Branch>)
      : this.branches.create(values as unknown as Omit<Branch, 'id'>);
    request.subscribe({
      next: (saved) => {
        this.saved.set(true);
        this.toast.success(
          `Branch "${saved.name}" ${s.branch ? 'updated' : 'created'} successfully.`,
        );
        this.router.navigate(['/organization/branches', saved.id]);
      },
      error: (error: unknown) => {
        if (isAppError(error)) {
          // Field errors first: marking a field emits form events, which clear the banner.
          for (const [key, message] of Object.entries(error.fieldErrors ?? {})) {
            s.form.controls[key]?.setErrors({ server: message });
            s.form.controls[key]?.markAsTouched();
          }
          this.formError.set(error.message);
        } else {
          this.formError.set('The branch could not be saved. Please try again.');
        }
        this.saving.set(false);
        this.tick.update((n) => n + 1);
      },
    });
  }
}
