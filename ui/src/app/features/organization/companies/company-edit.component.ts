import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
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
import { merge, of, startWith } from 'rxjs';
import { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { isAppError } from '../../../core/models/common.models';
import { Company } from '../../../core/models/organization.models';
import { CompanyDataService } from '../../../core/services/data/organization-data.services';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { FieldConfig, FormValues } from '../../../shared/components/crud/crud.models';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { FormFieldComponent } from '../../../shared/components/form-field/form-field.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import {
  FieldFormGroup,
  buildFormGroup,
  normalizeValues,
} from '../../../shared/forms/form-builder';
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  COMPANY_FIELDS,
  COMPANY_SECTIONS,
  companyInitials,
  missingDetails,
} from './company-fields';

/** Fields of a new company (status has its own switch). */
const NEW_FIELDS: FieldConfig[] = COMPANY_FIELDS.filter((f) => f.key !== 'status');
/** Fields when editing: the same, and the fixed code says so. */
const EDIT_FIELDS: FieldConfig[] = NEW_FIELDS.map((f) =>
  f.lockedOnEdit ? { ...f, hint: "Can't be changed after creation." } : f,
);
/** Starting values of a new company. */
const NEW_COMPANY: FormValues = { country: 'Myanmar' };

interface EditState {
  /** The company being edited; null when adding one. */
  company: Company | null;
  form: FieldFormGroup;
  active: FormControl<boolean>;
}

/**
 * Full-page form of one company, laid out as settings sections: edits `companies/:id/edit`, or
 * adds a company at `companies/new` (no `:id`).
 */
@Component({
  selector: 'app-company-edit',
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
    StatusBadgeComponent,
  ],
  templateUrl: './company-edit.component.html',
  // Shared with the branch form page, so both forms look the same.
  styleUrl: '../record-form.scss',
})
export class CompanyEditComponent implements HasUnsavedChanges {
  private readonly companies = inject(CompanyDataService);
  private readonly router = inject(Router);
  private readonly toast = inject(UiNotificationService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** `:id` route parameter; absent on `companies/new`. */
  readonly id = input<string>();
  /** `?complete=1`: opened from "Complete now"; focuses the first missing detail. */
  readonly complete = input<string>();

  protected readonly isNew = computed(() => !this.id());
  protected readonly companyId = computed(() => (this.isNew() ? null : Number(this.id())));
  private readonly fields = computed(() => (this.isNew() ? NEW_FIELDS : EDIT_FIELDS));

  protected readonly company = rxResource({
    params: () => ({ id: this.companyId() }),
    stream: ({ params }) => (params.id === null ? of(null) : this.companies.getById(params.id)),
  });

  protected readonly sections = computed(() => {
    const byKey = new Map(this.fields().map((f) => [f.key, f]));
    return COMPANY_SECTIONS.map((s) => ({ ...s, fields: s.keys.map((k) => byKey.get(k)!) }));
  });

  /** The form: empty when adding, else built once the company has loaded. */
  protected readonly state = computed<EditState | null>(() => {
    const fields = this.fields();
    if (this.isNew()) {
      return {
        company: null,
        form: buildFormGroup(fields, NEW_COMPANY),
        active: new FormControl(true, { nonNullable: true }),
      };
    }
    const company = safeValue(this.company);
    if (!company) return null;
    const form = buildFormGroup(fields, company as unknown as FormValues, {
      disabledKeys: new Set(fields.filter((f) => f.lockedOnEdit).map((f) => f.key)),
    });
    const active = new FormControl(company.status === 'Active', { nonNullable: true });
    return { company, form, active };
  });

  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly formError = signal('');
  protected readonly submitted = signal(false);
  /** Bumps on every edit so the bar's text and counts follow the form. */
  private readonly tick = signal(0);

  /** Name and code for the header: the saved ones, or what is typed so far for a new company. */
  protected readonly heading = computed(() => {
    this.tick();
    const s = this.state();
    if (!s) return { name: '', code: '' };
    if (s.company) return { name: s.company.name, code: s.company.code };
    const raw = s.form.getRawValue() as FormValues;
    return {
      name: String(raw['name'] ?? '').trim() || 'New company',
      code: String(raw['code'] ?? '').trim(),
    };
  });
  protected readonly initials = computed(() =>
    this.state()?.company || this.heading().name !== 'New company'
      ? companyInitials(this.heading().name)
      : '+',
  );
  /** Where Back and Cancel go: the company's page, or the list when adding. */
  protected readonly backLink = computed(() =>
    this.isNew() ? ['/organization/companies'] : ['/organization/companies', this.companyId()],
  );

  protected readonly dirty = computed(() => {
    this.tick();
    const s = this.state();
    return !!s && (s.form.dirty || s.active.dirty);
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
      // `events` covers value, status and touched changes (a blur marks a field touched).
      // Untracked: the first (synchronous) run must not make this effect depend on formError,
      // or setting the save error would re-run the effect and clear it straight away.
      const sub = untracked(() =>
        merge(s.form.events, s.active.valueChanges)
          .pipe(startWith(null))
          .subscribe(() => {
            this.tick.update((n) => n + 1);
            if (this.formError() && !this.saving()) this.formError.set('');
          }),
      );
      onCleanup(() => sub.unsubscribe());
      if (this.complete() && s.company) {
        afterNextRender(() => this.focusFirstMissing(s), { injector: this.injector });
      }
    });
  }

  hasUnsavedChanges(): boolean {
    return this.dirty() && !this.saved();
  }

  protected control(state: EditState, field: FieldConfig): AbstractControl {
    return state.form.controls[field.key];
  }

  private focusFirstMissing(state: EditState): void {
    const key = missingDetails(state.form.getRawValue() as FormValues)[0]?.key;
    if (!key) return;
    this.host.nativeElement
      .querySelector<HTMLElement>(
        `app-form-field[data-field="${key}"] input, app-form-field[data-field="${key}"] textarea`,
      )
      ?.focus();
  }

  protected cancel(): void {
    this.router.navigate(this.backLink());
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
            '.mat-form-field-invalid input, .mat-form-field-invalid textarea',
          )
          ?.focus(),
      );
      return;
    }
    this.saving.set(true);
    const values = {
      ...normalizeValues(this.fields(), s.form.getRawValue() as FormValues),
      status: s.active.value ? 'Active' : 'Inactive',
    };
    const request = s.company
      ? this.companies.update(s.company.id, values as Partial<Company>)
      : this.companies.create(values as unknown as Omit<Company, 'id'>);
    request.subscribe({
      next: (saved) => {
        this.saved.set(true);
        this.toast.success(
          `Company "${saved.name}" ${s.company ? 'updated' : 'created'} successfully.`,
        );
        this.router.navigate(['/organization/companies', saved.id]);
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
          this.formError.set('The company could not be saved. Please try again.');
        }
        this.saving.set(false);
        this.tick.update((n) => n + 1);
      },
    });
  }
}
