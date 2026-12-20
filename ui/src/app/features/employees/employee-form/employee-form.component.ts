import {
  AfterViewInit,
  Component,
  DestroyRef,
  Injector,
  OnInit,
  Signal,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { Observable, catchError, forkJoin, map, of, startWith, switchMap, throwError } from 'rxjs';
import { CreateModel, isAppError } from '../../../core/models/common.models';
import { DOCUMENT_TYPES, DocumentType } from '../../../core/models/employee-extras.models';
import {
  EmployeeBackground,
  EmployeeBackgroundUpdate,
  OWN_BACKGROUND_MESSAGE,
} from '../../../core/models/employee-background.models';
import { Employee } from '../../../core/models/employee.models';
import { ADMIN_ROLE_NAME, AppUser } from '../../../core/models/settings.models';
import { MIN_PASSWORD_LENGTH, SERVER_SESSION } from '../../../core/services/auth.service';
import { CurrentUserService } from '../../../core/services/current-user.service';
import { EmployeeDataService } from '../../../core/services/data/employee-data.service';
import { EmployeeBackgroundDataService } from '../../../core/services/data/employee-background-data.service';
import { EmployeeDocumentDataService } from '../../../core/services/data/employee-extras-data.services';
import {
  RoleDataService,
  UserDataService,
} from '../../../core/services/data/settings-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { OWN_ATTENDANCE_LOCATION_MESSAGE } from '../../../core/utilities/attendance-location';
import { isOwnBackground } from '../../../core/utilities/employee-background';
import {
  bankAccountLockReason,
  hasBankAccount,
  isOwnEmployeeRecord,
  paymentMethodLockReason,
} from '../../../core/utilities/payment-method';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { FieldConfig, FieldOption, FormValues } from '../../../shared/components/crud/crud.models';
import { FormFieldComponent } from '../../../shared/components/form-field/form-field.component';
import {
  FieldFormGroup,
  buildFormGroup,
  normalizeValues,
  validatorsFor,
  wireAdaptiveFields,
  wireDependentFields,
} from '../../../shared/forms/form-builder';
import { todayIso } from '../../../shared/utilities/date.util';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import { EmployeeBackgroundSectionComponent } from './employee-background-section.component';
import { BackgroundSectionConfig, buildBackgroundSections } from './employee-background.config';
import {
  BackgroundForm,
  applyBackgroundErrors,
  backgroundFormHasRows,
  backgroundFromForm,
  buildBackgroundForm,
  refillBackgroundForm,
} from './employee-background.form';
import { FormSection, EmployeeFormLookups, buildEmployeeSections } from './employee-form.config';
import { toEmployeeModel, toFormValues } from './employee-form.mapper';

export interface EmployeeFormData {
  lookups: EmployeeFormLookups;
  /** Null when creating. */
  employee: Employee | null;
  /** Suggested code for new employees. */
  suggestedCode: string | null;
  /**
   * Family, work experience and qualifications when editing and the role may read them; null when
   * creating, or when they are not available (the background sections are then left out).
   */
  background: EmployeeBackground | null;
  /**
   * Why the background of the employee being edited could not be read (shown instead of the
   * sections); null when it was read, not asked for, or refused (403: the sections are just left out).
   */
  backgroundLoadError: string | null;
}

/**
 * What the form saved: the employee, and how the optional user account (create only) and the
 * background went.
 */
export interface EmployeeSaveResult {
  employee: Employee;
  /** `none` when no account was asked for; `failed` keeps the reason in `accountError`. */
  account: 'none' | 'created' | 'failed';
  accountError?: string;
  /**
   * `none` when nothing was sent. `failed` happens only when creating (the employee exists, the
   * background was refused) and keeps the reason in `backgroundError`; when editing, a refused
   * background is a form error instead.
   */
  background: 'none' | 'saved' | 'failed';
  backgroundError?: string;
}

/** How the background step went, carried to the end of the save. */
type BackgroundOutcome = Pick<EmployeeSaveResult, 'background' | 'backgroundError'>;

interface AccountRequest {
  roleId: number;
  initialPassword?: string;
}

/** The role a new account starts with when it exists (the administrator can pick another). */
const DEFAULT_ACCOUNT_ROLE = 'Employee';

interface PendingDocument {
  key: number;
  type: DocumentType;
  title: string;
  fileName: string;
}

interface NavItem {
  id: string;
  title: string;
  icon: string;
  /** Present for data sections, used to flag validation errors. */
  section?: FormSection;
  /** Present for the repeatable background lists. */
  background?: BackgroundSectionConfig;
}

/** Progress of one section, shown in the side navigation and on the section card. */
export interface SectionStatus {
  state: 'complete' | 'error' | 'todo';
  /** Short text under the section name: "Complete", "Required", "2 fields to fix"… */
  label: string;
  /** Fields with a visible error (touched, or the form was submitted). */
  errors: number;
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

const MAX_PHOTO_BYTES = 1024 * 1024;

/** Form fields stored by `PUT /employees/{id}/personal` (personal data: the ViewSensitive and EditSensitive keys). */
const SENSITIVE_FIELDS: ReadonlySet<string> = new Set([
  'dateOfBirth',
  'maritalStatus',
  'nationality',
  'nationalId',
  'personalEmail',
  'phone',
  'alternatePhone',
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'postalCode',
  'country',
  'emergencyName',
  'emergencyRelationship',
  'emergencyPhone',
]);

/** Form fields stored by `PUT /employees/{id}/bank-account` (the ViewBank and EditBank keys). */
const BANK_FIELDS: ReadonlySet<string> = new Set([
  'bankName',
  'bankBranchName',
  'bankAccountName',
  'bankAccountNumber',
]);

/**
 * Fields that show why they are read-only (see `lockReasons`): the method, and the first bank
 * field for the whole account (the others keep their usual hints).
 */
const LOCK_HINT_FIELDS: ReadonlySet<string> = new Set([
  'paymentMethod',
  'bankName',
  'attendanceLocation',
]);

@Component({
  selector: 'app-employee-form',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSlideToggleModule,
    FormFieldComponent,
    AvatarComponent,
    EmployeeBackgroundSectionComponent,
  ],
  templateUrl: './employee-form.component.html',
  styleUrl: './employee-form.component.scss',
})
export class EmployeeFormComponent implements OnInit, AfterViewInit {
  readonly data = input.required<EmployeeFormData>();
  readonly saved = output<EmployeeSaveResult>();
  readonly cancelled = output<void>();

  private readonly employeesApi = inject(EmployeeDataService);
  private readonly documentsApi = inject(EmployeeDocumentDataService);
  private readonly backgroundApi = inject(EmployeeBackgroundDataService);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly permissions = inject(PermissionService);
  private readonly usersApi = inject(UserDataService);
  private readonly rolesApi = inject(RoleDataService);
  private readonly currentUser = inject(CurrentUserService);
  /** True in the API build: a real account, so it needs an initial password. */
  private readonly apiMode = inject(SERVER_SESSION);

  /** Section currently in view, highlighted in the side navigation. */
  protected readonly activeId = signal('personal');

  protected sections: FormSection[] = [];
  protected navItems: NavItem[] = [];
  protected form!: FieldFormGroup;
  private allFields: FieldConfig[] = [];
  private values!: Signal<unknown>;
  /** Changes on every value, status or touched change, so progress and errors stay current. */
  private formState!: Signal<unknown>;

  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  protected readonly submitted = signal(false);
  protected readonly isEdit = computed(() => this.data().employee !== null);

  // Background: family, work experience and qualifications. A form of its own (three FormArrays),
  // saved with PUT /employees/{id}/background after the employee. Personal data: shown when editing
  // with employees:ViewSensitive (read-only without EditSensitive), and when adding with
  // EditSensitive. UX only; the server enforces.
  protected backgroundSections: BackgroundSectionConfig[] = [];
  protected backgroundForm: BackgroundForm = buildBackgroundForm([], null);
  protected backgroundReadonly = false;
  /** Why the background sections are read-only (shown under each section title). */
  protected backgroundReadonlyNote: string | null = null;
  /** Shown where the background sections would be when the page could not read them. */
  protected backgroundLoadError: string | null = null;
  /** The version read with the background; replaced after each successful save. */
  private backgroundVersion: string | null = null;
  private backgroundState!: Signal<unknown>;

  // Profile photo
  protected readonly photoUrl = signal<string | null>(null);
  protected readonly photoError = signal('');
  /** A file is being dragged over the drop zone. */
  protected readonly photoDragging = signal(false);
  private photoChanged = false;

  // Documents (added to the employee when the form is saved)
  protected readonly pendingDocuments = signal<PendingDocument[]>([]);
  private documentKey = 0;
  protected readonly documentTypeOptions: FieldOption[] = DOCUMENT_TYPES.map((t) => ({
    value: t,
    label: t,
  }));
  protected readonly documentTypeField: FieldConfig = {
    key: 'type',
    label: 'Document type',
    type: 'select',
    required: true,
  };
  protected readonly documentTitleField: FieldConfig = {
    key: 'title',
    label: 'Title',
    type: 'text',
    maxLength: 80,
    placeholder: 'e.g. Signed offer letter',
  };
  protected readonly documentFileField: FieldConfig = {
    key: 'file',
    label: 'File',
    type: 'file',
    required: true,
    hint: 'PDF, Word, PNG or JPG, up to 5 MB',
  };
  protected documentForm = buildFormGroup(
    [this.documentTypeField, this.documentTitleField, this.documentFileField],
    { type: null },
  );

  // User account: created right after the employee is saved. Offered only when adding, and only to
  // HR Administrators (the only role the server lets manage users). UX only; the server enforces.
  protected canCreateAccount = false;
  protected readonly createAccount = signal(false);
  protected readonly roleOptions = signal<FieldOption[]>([]);
  protected readonly rolesError = signal('');
  protected readonly accountRoleField: FieldConfig = {
    key: 'roleId',
    label: 'Role',
    type: 'select',
    required: true,
    hint: 'Decides what the user can see and do',
  };
  protected readonly accountPasswordField: FieldConfig = {
    key: 'initialPassword',
    label: 'Initial password',
    type: 'password',
    required: true,
    minLength: MIN_PASSWORD_LENGTH,
    hint: `At least ${MIN_PASSWORD_LENGTH} characters. Share it with the employee in person; it is never shown again.`,
  };
  protected accountFields: FieldConfig[] = [];
  protected accountForm: FieldFormGroup = buildFormGroup([], {});

  private completed = false;

  ngOnInit(): void {
    const { lookups, employee, suggestedCode, background, backgroundLoadError } = this.data();
    // Fields read-only because of who edits whose record, with the reason shown as their hint.
    const lockReasons = this.lockReasons(employee);
    const allSections = buildEmployeeSections(lookups, {
      bankAccountOnFile: employee !== null && hasBankAccount(employee.bank),
    }).map((section) => ({
      ...section,
      fields: section.fields.map((field) =>
        LOCK_HINT_FIELDS.has(field.key) ? withLockHint(field, lockReasons.get(field.key)) : field,
      ),
    }));
    this.allFields = allSections.flatMap((s) => s.fields);
    // Editing: fields the role may not read are left out and fields it may not change are read-only
    // (their values are the server's placeholders and are never sent back). Creating sends the
    // personal data with the employee (employees:Create), but the bank account is a call of its own
    // (employees:EditBank), so its fields are left out for a role without that key. The payment
    // method is an employment field and is always shown; when editing it is read-only without
    // employees:EditBank and on one's own record, and so are the bank fields on one's own record
    // (see lockReasons). A hidden or read-only field is never required, so it cannot block the save,
    // and a read-only method is sent back unchanged. UX only; the server enforces.
    const hidden = new Set<string>();
    const locked = new Set<string>(lockReasons.keys());
    if (employee) {
      for (const { key } of this.allFields) {
        const kind = SENSITIVE_FIELDS.has(key) ? 'Sensitive' : BANK_FIELDS.has(key) ? 'Bank' : null;
        if (!kind) continue;
        if (!this.permissions.can(`employees:View${kind}`)) hidden.add(key);
        if (!this.permissions.can(`employees:Edit${kind}`)) locked.add(key);
      }
    } else if (!this.permissions.can('employees:EditBank')) {
      BANK_FIELDS.forEach((key) => hidden.add(key));
    }
    this.sections = allSections
      .map((section) => ({ ...section, fields: section.fields.filter((f) => !hidden.has(f.key)) }))
      .filter((section) => section.fields.length > 0);
    this.setUpBackground(employee, background, backgroundLoadError);
    this.navItems = [
      ...this.sections.map((section) => ({
        id: section.id,
        title: section.title,
        icon: section.icon,
        section,
      })),
      ...this.backgroundSections.map((section) => ({
        id: section.id,
        title: section.title,
        icon: section.icon,
        background: section,
      })),
      { id: 'photo', title: 'Profile photo', icon: 'photo_camera' },
      { id: 'documents', title: 'Documents', icon: 'folder_shared' },
    ];
    this.setUpAccount(employee);

    const disabledKeys = new Set([
      ...(employee ? this.allFields.filter((f) => f.lockedOnEdit).map((f) => f.key) : []),
      ...hidden,
      ...locked,
    ]);
    this.form = buildFormGroup(this.allFields, toFormValues(employee, suggestedCode), {
      disabledKeys,
      validators: [
        HrmsValidators.dateRange('joiningDate', 'probationEndDate'),
        HrmsValidators.dateRange('joiningDate', 'exitDate'),
        HrmsValidators.requiredWhen(
          'exitDate',
          'employmentStatus',
          (status) => status === 'Resigned' || status === 'Terminated',
        ),
      ],
    });
    this.values = toSignal(this.form.valueChanges.pipe(startWith(null)), {
      injector: this.injector,
      initialValue: null,
    });
    this.formState = toSignal(this.form.events.pipe(startWith(null)), {
      injector: this.injector,
      initialValue: null,
    });
    this.backgroundState = toSignal(this.backgroundForm.events.pipe(startWith(null)), {
      injector: this.injector,
      initialValue: null,
    });
    wireDependentFields(this.allFields, this.form, (field) => this.optionsFor(field));
    // Re-checks the fields whose rules read other values (bank details per payment method).
    wireAdaptiveFields(this.allFields, this.form, disabledKeys);
    if (employee) {
      this.acceptMaskedAccount(employee);
    }

    // Choosing a position suggests its job grade.
    this.form.controls['positionId'].valueChanges.subscribe((positionId) => {
      const position = lookups.org.positions.find((p) => p.id === positionId);
      if (position) {
        this.form.controls['jobGradeId'].setValue(position.jobGradeId);
      }
    });
    this.photoUrl.set(employee?.photoUrl ?? null);
  }

  ngAfterViewInit(): void {
    if (typeof IntersectionObserver === 'undefined') {
      return;
    }
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.id.replace('sec-', '');
          if (entry.isIntersecting) {
            visible.add(id);
          } else {
            visible.delete(id);
          }
        }
        // First section (in page order) that is on screen wins.
        const first = this.navItems.find((item) => visible.has(item.id));
        if (first) {
          this.activeId.set(first.id);
        }
      },
      { rootMargin: '-20% 0px -60% 0px' },
    );
    for (const item of this.navItems) {
      const el = document.getElementById(`sec-${item.id}`);
      if (el) {
        observer.observe(el);
      }
    }
    this.destroyRef.onDestroy(() => observer.disconnect());
  }

  hasUnsavedChanges(): boolean {
    if (this.completed || !this.form) {
      return false;
    }
    return (
      this.form.dirty ||
      this.backgroundForm.dirty ||
      this.photoChanged ||
      this.pendingDocuments().length > 0 ||
      this.createAccount()
    );
  }

  /**
   * The API build loads the account number masked ("********9012"): the full number is shown
   * nowhere. Saved unchanged, that masked value keeps the stored number (the HTTP adapter sends
   * nothing for an unchanged account, or re-reads the stored number when another bank field
   * changed). Any other value is a new number and must pass the digits rules. The mock build
   * loads the full number, so nothing changes there.
   */
  private acceptMaskedAccount(employee: Employee): void {
    const masked = employee.bank.accountNumber.trim();
    const field = this.allFields.find((f) => f.key === 'bankAccountNumber');
    if (!field || !masked.includes('*')) {
      return;
    }
    const control = this.form.controls[field.key];
    control.setValidators(HrmsValidators.keptOr(masked, validatorsFor(field)));
    control.updateValueAndValidity({ emitEvent: false });
  }

  /**
   * The fields that are read-only because of the API's 403 rules, each with the reason. Editing
   * only: the payment method without employees:EditBank or on one's own record, and the bank
   * fields on one's own record. In the mock build every key is allowed, so only the own-record rule
   * shows there. UX only; the server enforces.
   */
  private lockReasons(employee: Employee | null): Map<string, string> {
    const reasons = new Map<string, string>();
    if (!employee) {
      return reasons;
    }
    const own = isOwnEmployeeRecord(employee.id, this.currentUser.current().employeeId);
    const method = paymentMethodLockReason(true, own, this.permissions.can('employees:EditBank'));
    if (method) {
      reasons.set('paymentMethod', method);
    }
    if (own) {
      reasons.set('attendanceLocation', OWN_ATTENDANCE_LOCATION_MESSAGE);
    }
    const bank = bankAccountLockReason(true, own);
    if (bank) {
      BANK_FIELDS.forEach((key) => reasons.set(key, bank));
    }
    return reasons;
  }

  /** The account section: shown when adding and the signed-in user is an HR Administrator. */
  private setUpAccount(employee: Employee | null): void {
    this.canCreateAccount =
      employee === null && this.currentUser.current().roles.includes(ADMIN_ROLE_NAME);
    if (!this.canCreateAccount) {
      return;
    }
    this.navItems.push({ id: 'account', title: 'User account', icon: 'manage_accounts' });
    this.accountFields = [
      this.accountRoleField,
      ...(this.apiMode ? [this.accountPasswordField] : []),
    ];
    this.accountForm = buildFormGroup(this.accountFields, { roleId: null });
    this.accountForm.disable(); // off until the toggle is switched on
    this.rolesApi
      .getAll()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (roles) => {
          const active = roles.filter((r) => r.status === 'Active');
          this.roleOptions.set(active.map((r) => ({ value: r.id, label: r.name })));
          const preset = active.find((r) => r.name === DEFAULT_ACCOUNT_ROLE);
          const roleControl = this.accountForm.controls['roleId'];
          if (preset && !roleControl.value) {
            roleControl.setValue(preset.id);
          }
        },
        error: () =>
          this.rolesError.set('Roles could not be loaded, so no account can be created now.'),
      });
  }

  /**
   * The background sections. Editing: only when the background was loaded (the page reads it with
   * employees:ViewSensitive), read-only without EditSensitive, and read-only for the signed-in
   * user's own record (nobody changes their own background, whatever the role). Adding: only with
   * EditSensitive. When it could not be read, the sections stay out (a save can never replace rows
   * the user did not see) and a notice takes their place.
   */
  private setUpBackground(
    employee: Employee | null,
    background: EmployeeBackground | null,
    loadError: string | null,
  ): void {
    if (employee && background === null) {
      this.backgroundLoadError = loadError;
    }
    const canEdit = this.permissions.can('employees:EditSensitive');
    const show = employee
      ? background !== null && this.permissions.can('employees:ViewSensitive')
      : canEdit;
    if (!show) {
      return;
    }
    this.backgroundSections = buildBackgroundSections(this.data().lookups.org);
    const own =
      employee !== null && isOwnBackground(employee.id, this.currentUser.current().employeeId);
    this.backgroundReadonly = employee !== null && (!canEdit || own);
    this.backgroundReadonlyNote = !this.backgroundReadonly
      ? null
      : own
        ? OWN_BACKGROUND_MESSAGE
        : 'Your role can view this but not change it.';
    this.backgroundVersion = background?.version ?? null;
    this.backgroundForm = buildBackgroundForm(
      this.backgroundSections,
      background,
      this.backgroundReadonly,
    );
  }

  /** What to save of the background, or null when nothing needs saving. */
  private backgroundRequest(editing: boolean): EmployeeBackgroundUpdate | null {
    if (this.backgroundSections.length === 0 || this.backgroundReadonly) {
      return null;
    }
    const changed = editing
      ? this.backgroundForm.dirty
      : backgroundFormHasRows(this.backgroundForm);
    return changed
      ? backgroundFromForm(this.backgroundForm, this.backgroundSections, this.backgroundVersion)
      : null;
  }

  /**
   * Saves the background of a just-saved employee. Creating: never fails the save (the employee is
   * stored), the refusal is reported. Editing: a refusal is a form error that says the rest was
   * saved. After a save the rows get their ids and the new version, so saving again is safe.
   */
  private saveBackgroundFor(
    employee: Employee,
    request: EmployeeBackgroundUpdate | null,
    editing: boolean,
  ): Observable<BackgroundOutcome> {
    if (!request) {
      return of({ background: 'none' });
    }
    return this.backgroundApi.save(employee.id, request).pipe(
      map((saved): BackgroundOutcome => {
        // The server returns the lists sorted, not in the order sent: rebuild the rows from the
        // response so every row keeps its own id (and the form shows the profile's order).
        this.backgroundVersion = saved.version;
        refillBackgroundForm(
          this.backgroundForm,
          this.backgroundSections,
          saved,
          this.backgroundReadonly,
        );
        return { background: 'saved' };
      }),
      catchError((error: unknown) => {
        const message = isAppError(error) ? error.message : undefined;
        if (!editing) {
          return of<BackgroundOutcome>({ background: 'failed', backgroundError: message });
        }
        return throwError(() =>
          isAppError(error)
            ? {
                ...error,
                message: `The employee details were saved, but the background was not. ${error.message}`,
              }
            : error,
        );
      }),
    );
  }

  protected toggleAccount(on: boolean): void {
    this.createAccount.set(on);
    if (on) {
      this.accountForm.enable();
    } else {
      this.accountForm.disable();
    }
  }

  protected accountControl(field: FieldConfig): AbstractControl {
    return this.accountForm.controls[field.key];
  }

  /** The account to create, read before the save starts (null when switched off). */
  private accountRequest(): AccountRequest | null {
    if (!this.canCreateAccount || !this.createAccount()) {
      return null;
    }
    const raw = this.accountForm.getRawValue() as FormValues;
    return {
      roleId: Number(raw['roleId']),
      ...(this.apiMode ? { initialPassword: String(raw['initialPassword'] ?? '') } : {}),
    };
  }

  /**
   * Creates the account of a just-saved employee. Never fails the save: the employee is already
   * stored, so a refused account is reported (the administrator can add it from Settings > Users).
   * The password lives only in this request; it is not kept, logged or shown.
   */
  private createAccountFor(
    employee: Employee,
    request: AccountRequest | null,
  ): Observable<Omit<EmployeeSaveResult, keyof BackgroundOutcome>> {
    if (!request) {
      return of({ employee, account: 'none' });
    }
    const model = {
      employeeId: employee.id,
      roleId: request.roleId,
      status: 'Active',
      ...(request.initialPassword !== undefined
        ? { initialPassword: request.initialPassword }
        : {}),
    } as unknown as CreateModel<AppUser>;
    return this.usersApi.create(model).pipe(
      map(() => ({ employee, account: 'created' as const })),
      catchError((error: unknown) =>
        of<Omit<EmployeeSaveResult, keyof BackgroundOutcome>>({
          employee,
          account: 'failed',
          accountError: isAppError(error) ? error.message : undefined,
        }),
      ),
    );
  }

  protected optionsFor(field: FieldConfig): FieldOption[] {
    this.values(); // re-evaluate whenever any value changes
    return (
      field.options?.(this.form.getRawValue() as FormValues, {
        id: this.data().employee?.id ?? null,
      }) ?? []
    );
  }

  protected control(field: FieldConfig): AbstractControl {
    return this.form.controls[field.key];
  }

  protected documentControl(field: FieldConfig): AbstractControl {
    return this.documentForm.controls[field.key];
  }

  protected status(item: NavItem): SectionStatus {
    this.formState();
    if (item.id === 'photo') {
      return this.photoUrl()
        ? { state: 'complete', label: 'Photo added', errors: 0 }
        : { state: 'todo', label: 'Optional', errors: 0 };
    }
    if (item.id === 'account') {
      if (!this.createAccount()) {
        return { state: 'todo', label: 'Optional', errors: 0 };
      }
      const invalid = Object.values(this.accountForm.controls).filter((c) => c.invalid);
      const errors = invalid.filter((c) => this.submitted() || c.touched).length;
      if (errors) {
        return { state: 'error', label: `${plural(errors, 'field')} to fix`, errors };
      }
      return invalid.length
        ? { state: 'todo', label: 'Required', errors: 0 }
        : { state: 'complete', label: 'Account to create', errors: 0 };
    }
    if (item.id === 'documents') {
      const count = this.pendingDocuments().length;
      return count
        ? { state: 'complete', label: `${plural(count, 'file')} to attach`, errors: 0 }
        : { state: 'todo', label: 'Optional', errors: 0 };
    }
    if (item.background) {
      return this.backgroundStatus(item.background);
    }
    const fields = item.section?.fields ?? [];
    const controls = fields.map((f) => this.form.controls[f.key]);
    const invalid = controls.filter((c) => c.invalid);
    const errors = invalid.filter((c) => this.submitted() || c.touched).length;
    if (errors) {
      return { state: 'error', label: `${plural(errors, 'field')} to fix`, errors };
    }
    const required = fields.some((f) => f.required);
    const started = controls.some((c) => c.enabled && hasValue(c.value));
    if (!invalid.length && (required || started)) {
      return { state: 'complete', label: 'Complete', errors: 0 };
    }
    return { state: 'todo', label: required ? 'Required' : 'Optional', errors: 0 };
  }

  /** The field controls of every row of a background list. */
  private backgroundControls(section: BackgroundSectionConfig): AbstractControl[] {
    return this.backgroundForm.controls[section.key].controls.flatMap((row) =>
      section.fields.map((f) => row.controls[f.key]),
    );
  }

  private backgroundStatus(section: BackgroundSectionConfig): SectionStatus {
    this.backgroundState();
    const rows = this.backgroundForm.controls[section.key].length;
    if (!rows) {
      return { state: 'todo', label: 'Optional', errors: 0 };
    }
    const invalid = this.backgroundControls(section).filter((c) => c.invalid);
    const errors = invalid.filter((c) => this.submitted() || c.touched).length;
    if (errors) {
      return { state: 'error', label: `${plural(errors, 'field')} to fix`, errors };
    }
    return invalid.length
      ? { state: 'todo', label: 'In progress', errors: 0 }
      : { state: 'complete', label: `${rows} added`, errors: 0 };
  }

  /** Sections done, for the progress bar and the action bar. */
  protected progress(): { done: number; total: number; percent: number } {
    const total = this.navItems.length;
    const done = this.navItems.filter((item) => this.status(item).state === 'complete').length;
    return { done, total, percent: total ? Math.round((done / total) * 100) : 0 };
  }

  /** After a failed save attempt: how many fields and sections still need fixing. */
  protected validationSummary(): { fields: number; sections: number } | null {
    this.formState();
    this.backgroundState();
    if (!this.submitted()) {
      return null;
    }
    const fields =
      this.allFields.filter((f) => this.form.controls[f.key].invalid).length +
      this.accountFields.filter((f) => this.accountForm.controls[f.key].invalid).length +
      this.backgroundSections.reduce(
        (sum, section) => sum + this.backgroundControls(section).filter((c) => c.invalid).length,
        0,
      );
    if (!fields) {
      return null;
    }
    const sections = this.navItems.filter((item) => this.status(item).state === 'error').length;
    return { fields, sections };
  }

  protected readonly plural = plural;

  protected goTo(id: string): void {
    this.activeId.set(id);
    const el = document.getElementById(`sec-${id}`);
    el?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    el?.focus({ preventScroll: true });
  }

  // ---- Photo ------------------------------------------------------------------

  protected onPhoto(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    this.readPhoto(file);
  }

  protected onPhotoDragOver(event: DragEvent): void {
    event.preventDefault(); // allow dropping
    this.photoDragging.set(true);
  }

  protected onPhotoDrop(event: DragEvent): void {
    event.preventDefault();
    this.photoDragging.set(false);
    this.readPhoto(event.dataTransfer?.files?.[0]);
  }

  private readPhoto(file: File | undefined): void {
    this.photoError.set('');
    if (!file) {
      return;
    }
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      this.photoError.set('Choose a PNG or JPG image.');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      this.photoError.set('The image is larger than 1 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      this.photoUrl.set(String(reader.result));
      this.photoChanged = true;
    };
    reader.onerror = () => this.photoError.set('The image could not be read.');
    reader.readAsDataURL(file);
  }

  protected removePhoto(): void {
    this.photoUrl.set(null);
    this.photoChanged = true;
    this.photoError.set('');
  }

  // ---- Documents --------------------------------------------------------------

  protected addDocument(): void {
    this.documentForm.markAllAsTouched();
    if (this.documentForm.invalid) {
      return;
    }
    const raw = this.documentForm.getRawValue() as FormValues;
    const type = raw['type'] as DocumentType;
    this.pendingDocuments.update((docs) => [
      ...docs,
      {
        key: ++this.documentKey,
        type,
        title: String(raw['title'] ?? '').trim() || type,
        fileName: String(raw['file']),
      },
    ]);
    this.documentForm.reset({ type: null, title: '', file: '' });
  }

  protected removeDocument(key: number): void {
    this.pendingDocuments.update((docs) => docs.filter((d) => d.key !== key));
  }

  // ---- Save -------------------------------------------------------------------

  protected submit(): void {
    if (this.saving()) {
      return; // prevent duplicate submissions
    }
    this.submitted.set(true);
    this.formError.set('');
    this.form.markAllAsTouched();
    this.accountForm.markAllAsTouched();
    this.backgroundForm.markAllAsTouched();
    // A switched-off (disabled) account form, or a read-only background, is never invalid.
    if (this.form.invalid || this.accountForm.invalid || this.backgroundForm.invalid) {
      // The summary banner (validationSummary) explains what is wrong; take the user to the first field.
      queueMicrotask(() => {
        const invalid = document.querySelector<HTMLElement>(
          '.emp-form .mat-form-field-invalid, .emp-form .segmented--invalid',
        );
        invalid?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        invalid
          ?.querySelector<HTMLElement>('input, textarea, .mat-mdc-select, button')
          ?.focus({ preventScroll: true });
      });
      return;
    }

    this.saving.set(true);
    const values = normalizeValues(this.allFields, this.form.getRawValue() as FormValues);
    const model = toEmployeeModel(values, this.photoUrl());
    const existing = this.data().employee;
    const documents = this.pendingDocuments();
    const account = existing ? null : this.accountRequest();
    const background = this.backgroundRequest(existing !== null);

    // Order: employee, background, documents, then the user account.
    const request = existing
      ? this.employeesApi.update(existing.id, model)
      : this.employeesApi.create(model);
    request
      .pipe(
        switchMap((employee) =>
          this.saveBackgroundFor(employee, background, existing !== null).pipe(
            map((outcome) => ({ employee, outcome })),
          ),
        ),
        switchMap((step) =>
          documents.length
            ? forkJoin(
                documents.map((d) =>
                  this.documentsApi.create({
                    employeeId: step.employee.id,
                    type: d.type,
                    title: d.title,
                    fileName: d.fileName,
                    uploadedOn: todayIso(),
                    expiryDate: null,
                  }),
                ),
              ).pipe(map(() => step))
            : of(step),
        ),
        switchMap(({ employee, outcome }) =>
          this.createAccountFor(employee, account).pipe(
            map((result): EmployeeSaveResult => ({ ...result, ...outcome })),
          ),
        ),
      )
      .subscribe({
        next: (result) => {
          this.completed = true;
          this.saved.emit(result);
        },
        error: (error: unknown) => {
          this.saving.set(false);
          if (isAppError(error)) {
            this.formError.set(error.message);
            const backgroundErrors: Record<string, string> = {};
            for (const [key, message] of Object.entries(error.fieldErrors ?? {})) {
              const control = this.form.controls[key];
              if (control) {
                control.setErrors({ server: message });
                control.markAsTouched();
              } else {
                backgroundErrors[key] = message; // `family.0.name` and the like
              }
            }
            applyBackgroundErrors(this.backgroundForm, backgroundErrors);
          } else {
            this.formError.set('The employee could not be saved. Please try again.');
          }
        },
      });
  }
}

/** A read-only field shows why instead of its usual hint. */
function withLockHint(field: FieldConfig, reason: string | undefined): FieldConfig {
  return reason ? { ...field, hint: reason, hintFor: undefined } : field;
}

function hasValue(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  return value !== null && value !== undefined && String(value).trim() !== '';
}
