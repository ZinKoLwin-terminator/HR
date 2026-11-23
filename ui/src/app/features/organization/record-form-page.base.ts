import {
  Directive,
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
import { HasUnsavedChanges } from '../../core/guards/unsaved-changes.guard';
import { CreateModel, UpdateModel, isAppError } from '../../core/models/common.models';
import { CrudDataService } from '../../core/services/data/crud-data.service';
import { PermissionService } from '../../core/services/permission.service';
import { UiNotificationService } from '../../core/services/ui-notification.service';
import { FieldConfig, FieldOption, FormValues } from '../../shared/components/crud/crud.models';
import {
  FieldFormGroup,
  buildFormGroup,
  normalizeValues,
  wireAdaptiveFields,
  wireDependentFields,
} from '../../shared/forms/form-builder';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { FormFieldComponent } from '../../shared/components/form-field/form-field.component';
import { StatusBadgeComponent } from '../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../shared/utilities/resource-value';
import { companyInitials } from './companies/company-fields';
import { OrgLookups, OrganizationLookupService } from './organization-lookups';
import { RecordFormView, RecordMeta, StatusRecord } from './record-pages.models';

/** What `record-form-page.html` needs; subclasses pass it as their `imports`. */
export const RECORD_FORM_IMPORTS = [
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
];

interface FormState<T> {
  /** The record being edited; null when adding one. */
  record: T | null;
  view: RecordFormView;
  form: FieldFormGroup;
  active: FormControl<boolean>;
  sections: { id: string; title: string; description: string; fields: FieldConfig[] }[];
}

/**
 * Full-page add / edit form of an organization record (department, section, position), laid out
 * like the company form: settings-style sections, an Active switch and a sticky save bar. Adds at
 * `<list>/new`, edits at `<list>/:id/edit`. Subclasses describe the fields; the shared template
 * (`record-form-page.html`) and styles (`record-form.scss`) do the rest.
 */
@Directive()
export abstract class RecordFormPageBase<T extends StatusRecord> implements HasUnsavedChanges {
  protected abstract readonly service: CrudDataService<T>;
  protected abstract readonly meta: RecordMeta;
  /** The fields and sections, from the lookups (and the record when editing). */
  protected abstract formView(lookups: OrgLookups, record: T | null): RecordFormView;

  private readonly lookupService = inject(OrganizationLookupService);
  private readonly router = inject(Router);
  private readonly toast = inject(UiNotificationService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly permissions = inject(PermissionService);

  /** `:id` route parameter; absent when adding. */
  readonly id = input<string>();
  /** `?complete=1`: opened from "Complete now"; focuses the first blank optional field. */
  readonly complete = input<string>();

  /** Whether the role may read employees, so people can be picked (employees:View). */
  protected readonly canSeeEmployees = computed(() => this.permissions.can('employees:View'));
  protected readonly recordId = computed(() => (this.id() ? Number(this.id()) : null));

  protected readonly data = rxResource({
    params: () => ({ id: this.recordId() }),
    stream: ({ params }) =>
      forkJoin({
        lookups: this.lookupService.load(),
        record: params.id === null ? of(null) : this.service.getById(params.id),
      }),
  });

  protected readonly state = computed<FormState<T> | null>(() => {
    const d = safeValue(this.data);
    if (!d) return null;
    const record = d.record;
    const view = untracked(() => this.formView(d.lookups, record));
    const fields = record
      ? view.fields.map((f) =>
          f.lockedOnEdit ? { ...f, hint: "Can't be changed after creation." } : f,
        )
      : view.fields;
    const byKey = new Map(fields.map((f) => [f.key, f]));
    const locked = new Set(record ? fields.filter((f) => f.lockedOnEdit).map((f) => f.key) : []);
    const form = buildFormGroup(fields, record ? (record as unknown as FormValues) : view.newItem, {
      disabledKeys: locked,
      validators: view.groupValidators,
    });
    wireDependentFields(
      fields,
      form,
      (field) =>
        (field.options?.(form.getRawValue() as FormValues, { id: record?.id ?? null }) ??
          []) as FieldOption[],
    );
    wireAdaptiveFields(fields, form, locked);
    return {
      record,
      view: { ...view, fields },
      form,
      active: new FormControl((record?.status ?? 'Active') === 'Active', { nonNullable: true }),
      sections: view.sections.map((s) => ({
        id: s.id,
        title: s.title,
        description: s.description,
        fields: s.keys.map((k) => byKey.get(k)!),
      })),
    };
  });

  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly formError = signal('');
  protected readonly submitted = signal(false);
  /** Bumps on every edit so the header and the bar follow the form. */
  private readonly tick = signal(0);

  /** Name and code for the header: the saved ones, or what is typed so far for a new record. */
  protected readonly heading = computed(() => {
    this.tick();
    const s = this.state();
    if (!s) return { name: '', code: '' };
    const source = (s.record ?? s.form.getRawValue()) as FormValues;
    const fallback = `New ${this.meta.label.toLowerCase()}`;
    return {
      name: String(source[s.view.nameKey] ?? '').trim() || fallback,
      code: String(source['code'] ?? '').trim(),
    };
  });
  protected readonly initials = computed(() =>
    this.state()?.record || this.heading().name !== `New ${this.meta.label.toLowerCase()}`
      ? companyInitials(this.heading().name)
      : '+',
  );
  /** Where Back and Cancel go: the record's page, or the list when adding. */
  protected readonly backLink = computed(() =>
    this.recordId() === null ? [this.meta.listRoute] : [this.meta.listRoute, this.recordId()],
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
      // Untracked: the first (synchronous) run must not make this effect depend on formError.
      const sub = untracked(() =>
        merge(s.form.events, s.active.valueChanges)
          .pipe(startWith(null))
          .subscribe(() => {
            this.tick.update((n) => n + 1);
            if (this.formError() && !this.saving()) this.formError.set('');
          }),
      );
      onCleanup(() => sub.unsubscribe());
      if (s.record && untracked(() => this.complete())) {
        this.focusFirstBlank(s);
      }
    });
  }

  hasUnsavedChanges(): boolean {
    return this.dirty() && !this.saved();
  }

  protected control(state: FormState<T>, field: FieldConfig): AbstractControl {
    return state.form.controls[field.key];
  }

  protected optionsFor(state: FormState<T>, field: FieldConfig): FieldOption[] {
    this.tick();
    return (
      field.options?.(state.form.getRawValue() as FormValues, {
        id: state.record?.id ?? null,
      }) ?? []
    );
  }

  protected cancel(): void {
    this.router.navigate(this.backLink());
  }

  /** "Complete now": the first blank optional text field gets the focus, once rendered. */
  private focusFirstBlank(state: FormState<T>): void {
    setTimeout(() => {
      for (const field of state.view.fields.filter((f) => !f.required)) {
        const el = this.host.nativeElement.querySelector<HTMLInputElement | HTMLTextAreaElement>(
          `app-form-field[data-field="${field.key}"] input, app-form-field[data-field="${field.key}"] textarea`,
        );
        if (el && !el.value && !el.disabled) {
          el.focus();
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
            '.mat-form-field-invalid input, .mat-form-field-invalid textarea, .mat-form-field-invalid .mat-mdc-select',
          )
          ?.focus(),
      );
      return;
    }
    this.saving.set(true);
    const values = {
      ...normalizeValues(s.view.fields, s.form.getRawValue() as FormValues),
      status: s.active.value ? 'Active' : 'Inactive',
    };
    const label = this.meta.label;
    const request = s.record
      ? this.service.update(s.record.id, values as unknown as UpdateModel<T>)
      : this.service.create(values as unknown as CreateModel<T>);
    request.subscribe({
      next: (saved) => {
        this.saved.set(true);
        const name = String((saved as unknown as FormValues)[s.view.nameKey] ?? '');
        this.toast.success(`${label} "${name}" ${s.record ? 'updated' : 'created'} successfully.`);
        this.router.navigate([this.meta.listRoute, saved.id]);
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
          this.formError.set(`The ${label.toLowerCase()} could not be saved. Please try again.`);
        }
        this.saving.set(false);
        this.tick.update((n) => n + 1);
      },
    });
  }
}
