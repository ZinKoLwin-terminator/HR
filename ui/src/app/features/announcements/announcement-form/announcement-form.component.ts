import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import {
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_CATEGORIES,
  ANNOUNCEMENT_FILE_HINT,
  ANNOUNCEMENT_PRIORITIES,
  ANNOUNCEMENT_SUMMARY_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  Announcement,
  AnnouncementCategory,
  AnnouncementFile,
  AnnouncementInput,
  AnnouncementPriority,
  AudienceKind,
  AudienceTarget,
} from '../../../core/models/announcement.models';
import { isAppError } from '../../../core/models/common.models';
import { EmployeeLookupItem } from '../../../core/models/employee.models';
import { AnnouncementDataService } from '../../../core/services/data/announcement-data.services';
import { OrganizationLookupDataService } from '../../../core/services/data/organization-data.services';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import {
  announcementErrors,
  announcementFileProblem,
  fileSize,
  fromLocalInput,
  toLocalInput,
} from '../../../core/utilities/announcements';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import { EmployeePickerComponent } from '../../performance-management/shared/employee-picker.component';

const keyOf = (t: AudienceTarget) => `${t.kind}:${t.id}`;

/** Writes a draft. Files can be added once it is saved; publishing is on the announcement's page. */
@Component({
  selector: 'app-announcement-form',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatRadioModule,
    MatSelectModule,
    EmployeePickerComponent,
    PageHeaderComponent,
  ],
  template: `
    <app-page-header
      [title]="id ? 'Edit announcement' : 'New announcement'"
      description="Plain text. People see the title and summary in their notifications."
    />
    @if (loading()) {
      <mat-progress-bar mode="indeterminate" aria-label="Loading the announcement" />
    } @else if (id && saved() && saved()!.state !== 'Draft') {
      <p class="card padded">
        Only a draft can be changed. <a [routerLink]="['/announcements', id]">Back</a>
      </p>
    } @else {
      <form class="card padded form" [formGroup]="form" (ngSubmit)="save()" novalidate>
        @if (formError()) {
          <p class="form-error" role="alert">{{ formError() }}</p>
        }
        <mat-form-field>
          <mat-label>Title</mat-label>
          <input matInput formControlName="title" [maxlength]="titleMax" />
          <mat-hint align="end">{{ form.controls.title.value.length }} / {{ titleMax }}</mat-hint>
          <mat-error>{{ error('title') }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Summary</mat-label>
          <textarea matInput rows="2" formControlName="summary" [maxlength]="summaryMax"></textarea>
          <mat-hint>Shown in lists and in the notification</mat-hint>
          <mat-error>{{ error('summary') }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Message</mat-label>
          <textarea matInput rows="10" formControlName="body" [maxlength]="bodyMax"></textarea>
          <mat-error>{{ error('body') }}</mat-error>
        </mat-form-field>
        <div class="row">
          <mat-form-field>
            <mat-label>Category</mat-label>
            <mat-select formControlName="category">
              @for (c of categories; track c) {
                <mat-option [value]="c">{{ c }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Priority</mat-label>
            <mat-select formControlName="priority">
              @for (p of priorities; track p) {
                <mat-option [value]="p">{{ p }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Expires</mat-label>
            <input matInput type="datetime-local" formControlName="expiresAt" />
            <mat-hint>Empty: never</mat-hint>
            <mat-error>{{ error('expiresAt') }}</mat-error>
          </mat-form-field>
        </div>
        <div class="checks">
          <mat-checkbox formControlName="isPinned">Pin on top</mat-checkbox>
          <mat-checkbox formControlName="requiresAck"
            >Ask people to confirm they read it</mat-checkbox
          >
        </div>

        <fieldset class="audience">
          <legend>Who is it for?</legend>
          <mat-radio-group formControlName="appliesToAll" aria-label="Who is it for">
            <mat-radio-button [value]="true">Everybody</mat-radio-button>
            <mat-radio-button [value]="false">Chosen groups or people</mat-radio-button>
          </mat-radio-group>
          @if (!form.controls.appliesToAll.value) {
            <div class="row">
              <mat-form-field>
                <mat-label>Add a group</mat-label>
                <mat-select
                  [value]="null"
                  (selectionChange)="addGroup($event.value); $event.source.value = null"
                >
                  @for (g of groups(); track g.key) {
                    <mat-option [value]="g.target" [disabled]="chosen().has(g.key)">
                      {{ g.target.kind }}: {{ g.target.name }}
                    </mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <app-employee-picker
                label="Add a person"
                [clearOnPick]="true"
                [excluded]="personIds()"
                (picked)="addPerson($event)"
              />
            </div>
            <ul class="chips" aria-label="Chosen">
              @for (t of audience(); track key(t)) {
                <li class="chip">
                  {{ t.kind }}: {{ t.name }}
                  <button
                    mat-icon-button
                    type="button"
                    [attr.aria-label]="'Remove ' + t.name"
                    (click)="remove(t)"
                  >
                    <mat-icon>close</mat-icon>
                  </button>
                </li>
              } @empty {
                <li class="muted">Nobody chosen yet.</li>
              }
            </ul>
            @if (audienceError()) {
              <p class="form-error" role="alert">{{ audienceError() }}</p>
            }
          }
        </fieldset>

        @if (id) {
          <fieldset class="audience">
            <legend>Files</legend>
            <ul class="chips">
              @for (f of files(); track f.id) {
                <li class="chip">
                  @if (f.isCover) {
                    <mat-icon role="img" aria-hidden="false" aria-label="Cover">image</mat-icon>
                  }
                  {{ f.fileName }} · {{ size(f.sizeBytes) }}
                  <button
                    mat-icon-button
                    type="button"
                    [disabled]="busy()"
                    [attr.aria-label]="'Remove ' + f.fileName"
                    (click)="removeFile(f)"
                  >
                    <mat-icon>close</mat-icon>
                  </button>
                </li>
              } @empty {
                <li class="muted">No files.</li>
              }
            </ul>
            <input
              #picker
              type="file"
              hidden
              accept=".pdf,.png,.jpg,.jpeg"
              aria-label="Choose a file"
              (change)="addFile($event)"
            />
            <div class="checks">
              <button
                mat-stroked-button
                type="button"
                [disabled]="busy()"
                (click)="cover.set(false); picker.click()"
              >
                <mat-icon>attach_file</mat-icon>Add file
              </button>
              <button
                mat-stroked-button
                type="button"
                [disabled]="busy()"
                (click)="cover.set(true); picker.click()"
              >
                <mat-icon>image</mat-icon>Add cover picture
              </button>
              <span class="muted">{{ fileHint }}</span>
            </div>
          </fieldset>
        } @else {
          <p class="muted">Files can be added after the draft is saved.</p>
        }

        <div class="actions">
          <a mat-stroked-button [routerLink]="id ? ['/announcements', id] : ['/announcements']"
            >Cancel</a
          >
          <button mat-flat-button type="submit" [disabled]="busy()">Save draft</button>
        </div>
      </form>
    }
  `,
  styleUrl: '../announcements.scss',
  styles: `
    .form {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-width: 900px;
    }
    .row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 0 12px;
    }
    .checks {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 20px;
      margin-bottom: 8px;
    }
    .audience {
      margin: 8px 0;
      padding: 12px 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    legend {
      padding: 0 6px;
      font-weight: 700;
    }
    mat-radio-group {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      margin-bottom: 12px;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: 0 0 8px;
      padding: 0;
      list-style: none;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding-left: 12px;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
      font-size: 13px;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
      font-size: 13px;
    }
    .form-error {
      margin: 0;
      color: var(--mat-sys-error);
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
  `,
})
export class AnnouncementFormComponent implements HasUnsavedChanges {
  private readonly api = inject(AnnouncementDataService);
  private readonly lookup = inject(OrganizationLookupDataService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(UiNotificationService);
  private readonly fb = inject(FormBuilder);

  protected readonly id = Number(this.route.snapshot.paramMap.get('id')) || null;
  protected readonly titleMax = ANNOUNCEMENT_TITLE_MAX;
  protected readonly summaryMax = ANNOUNCEMENT_SUMMARY_MAX;
  protected readonly bodyMax = ANNOUNCEMENT_BODY_MAX;
  protected readonly categories = ANNOUNCEMENT_CATEGORIES;
  protected readonly priorities = ANNOUNCEMENT_PRIORITIES;
  protected readonly fileHint = ANNOUNCEMENT_FILE_HINT;
  protected readonly size = fileSize;
  protected readonly key = keyOf;

  protected readonly form = this.fb.nonNullable.group({
    title: '',
    summary: '',
    body: '',
    category: 'General' as AnnouncementCategory,
    priority: 'Normal' as AnnouncementPriority,
    isPinned: false,
    requiresAck: false,
    appliesToAll: true,
    expiresAt: '',
  });
  protected readonly audience = signal<AudienceTarget[]>([]);
  protected readonly saved = signal<Announcement | null>(null);
  protected readonly files = computed<AnnouncementFile[]>(() => this.saved()?.files ?? []);
  protected readonly busy = signal(false);
  protected readonly cover = signal(false);
  protected readonly formError = signal('');
  protected readonly audienceError = signal('');
  private audienceChanged = false;

  protected readonly loading = signal(!!this.id);
  private readonly org = rxResource({ stream: () => this.lookup.getLookup() });

  /** Active companies, branches and departments. */
  protected readonly groups = computed(() => {
    const org = safeValue(this.org);
    if (!org) return [];
    const make = (kind: AudienceKind, rows: { id: number; name: string; status: string }[]) =>
      rows
        .filter((r) => r.status === 'Active')
        .map((r) => {
          const target: AudienceTarget = { kind, id: r.id, name: r.name };
          return { key: keyOf(target), target };
        });
    return [
      ...make('Company', org.companies),
      ...make('Branch', org.branches),
      ...make('Department', org.departments),
    ];
  });
  protected readonly chosen = computed(() => new Set(this.audience().map(keyOf)));
  protected readonly personIds = computed(() =>
    this.audience()
      .filter((t) => t.kind === 'Employee')
      .map((t) => t.id),
  );

  constructor() {
    if (this.id) {
      this.api.getById(this.id).subscribe({
        next: (a) => {
          this.loading.set(false);
          this.fill(a);
        },
        error: (error: unknown) => {
          this.loading.set(false);
          this.formError.set(errorMessage(error));
        },
      });
    }
  }

  hasUnsavedChanges(): boolean {
    return this.form.dirty || this.audienceChanged;
  }

  protected error(name: keyof typeof this.form.controls): string {
    return (this.form.controls[name].getError('server') as string | null) ?? '';
  }

  protected addGroup(target: AudienceTarget | null): void {
    if (target && !this.chosen().has(keyOf(target))) this.setAudience([...this.audience(), target]);
  }

  protected addPerson(person: EmployeeLookupItem): void {
    this.addGroup({
      kind: 'Employee',
      id: person.id,
      name: `${person.displayName} (${person.employeeCode})`,
    });
  }

  protected remove(target: AudienceTarget): void {
    this.setAudience(this.audience().filter((t) => keyOf(t) !== keyOf(target)));
  }

  protected save(): void {
    if (this.busy()) return;
    const input = this.input();
    this.show(announcementErrors(input));
    if (Object.keys(announcementErrors(input)).length) return;
    this.busy.set(true);
    this.formError.set('');
    (this.id ? this.api.update(this.id, input) : this.api.create(input)).subscribe({
      next: (a) => {
        this.busy.set(false);
        this.form.markAsPristine();
        this.audienceChanged = false;
        this.toast.success('Draft saved. Publish it from its page.');
        // A new draft continues on its edit page, where files can be added.
        void this.router.navigate(
          this.id ? ['/announcements', a.id] : ['/announcements', a.id, 'edit'],
        );
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.formError.set(errorMessage(error));
        if (isAppError(error)) this.show(error.fieldErrors ?? {});
      },
    });
  }

  protected addFile(event: Event): void {
    const element = event.target as HTMLInputElement;
    const file = element.files?.[0];
    element.value = '';
    if (!file || !this.id) return;
    const problem = announcementFileProblem(file, this.cover(), this.files());
    if (problem) {
      this.toast.error({ code: 'Validation', message: problem });
      return;
    }
    if (this.hasUnsavedChanges()) {
      this.toast.error({ code: 'Validation', message: 'Save the draft first, then add files.' });
      return;
    }
    this.fileCall(this.api.addFile(this.id, file, this.cover()));
  }

  protected removeFile(file: AnnouncementFile): void {
    if (this.id) this.fileCall(this.api.removeFile(this.id, file.id));
  }

  private fileCall(call: ReturnType<AnnouncementDataService['addFile']>): void {
    this.busy.set(true);
    call.subscribe({
      next: (a) => {
        this.busy.set(false);
        this.saved.set(a);
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.toast.error(error);
      },
    });
  }

  private setAudience(targets: AudienceTarget[]): void {
    this.audience.set(targets);
    this.audienceChanged = true;
    this.audienceError.set('');
  }

  private fill(a: Announcement): void {
    this.saved.set(a);
    this.form.reset({
      title: a.title,
      summary: a.summary,
      body: a.body,
      category: a.category,
      priority: a.priority,
      isPinned: a.isPinned,
      requiresAck: a.requiresAck,
      appliesToAll: a.appliesToAll,
      expiresAt: toLocalInput(a.expiresAt),
    });
    this.audience.set(a.audience);
  }

  private input(): AnnouncementInput {
    const v = this.form.getRawValue();
    return {
      ...v,
      expiresAt: fromLocalInput(v.expiresAt),
      audience: v.appliesToAll ? [] : this.audience(),
    };
  }

  private show(errors: Record<string, string>): void {
    this.audienceError.set(errors['audience'] ?? '');
    for (const [key, message] of Object.entries(errors)) {
      const control = this.form.get(key);
      control?.setErrors({ server: message });
      control?.markAsTouched();
    }
  }
}
