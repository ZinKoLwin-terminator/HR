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
    >
      <a
        pageActions
        mat-stroked-button
        [routerLink]="id ? ['/announcements', id] : ['/announcements']"
      >
        <mat-icon>arrow_back</mat-icon>Back
      </a>
    </app-page-header>
    @if (loading()) {
      <mat-progress-bar mode="indeterminate" aria-label="Loading the announcement" />
    } @else if (id && saved() && saved()!.state !== 'Draft') {
      <p class="card padded">
        Only a draft can be changed. <a [routerLink]="['/announcements', id]">Back</a>
      </p>
    } @else {
      <form class="editor" [formGroup]="form" (ngSubmit)="save()" novalidate>
        @if (formError()) {
          <p class="form-error banner" role="alert">{{ formError() }}</p>
        }
        <div class="editor__grid">
          <div class="editor__main">
            <section class="panel" aria-labelledby="ann-content">
              <h2 class="panel__title" id="ann-content">
                <mat-icon aria-hidden="true">edit_note</mat-icon>Content
              </h2>
              <p class="panel__hint">What people read. Plain text only.</p>
              <mat-form-field appearance="outline">
                <mat-label>Title</mat-label>
                <input matInput formControlName="title" [maxlength]="titleMax" />
                <mat-hint align="end"
                  >{{ form.controls.title.value.length }} / {{ titleMax }}</mat-hint
                >
                <mat-error>{{ error('title') }}</mat-error>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Summary</mat-label>
                <textarea
                  matInput
                  rows="2"
                  formControlName="summary"
                  [maxlength]="summaryMax"
                ></textarea>
                <mat-hint>Shown in lists and in the notification</mat-hint>
                <mat-hint align="end"
                  >{{ form.controls.summary.value.length }} / {{ summaryMax }}</mat-hint
                >
                <mat-error>{{ error('summary') }}</mat-error>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Message</mat-label>
                <textarea
                  matInput
                  rows="12"
                  formControlName="body"
                  [maxlength]="bodyMax"
                ></textarea>
                <mat-error>{{ error('body') }}</mat-error>
              </mat-form-field>
            </section>

            <section class="panel" aria-labelledby="ann-files">
              <h2 class="panel__title" id="ann-files">
                <mat-icon aria-hidden="true">attach_file</mat-icon>Files
              </h2>
              @if (id) {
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
                </div>
                <p class="panel__hint">{{ fileHint }}</p>
              } @else {
                <p class="muted">Files can be added after the draft is saved.</p>
              }
            </section>
          </div>

          <aside class="editor__side">
            <section class="panel" aria-labelledby="ann-settings">
              <h2 class="panel__title" id="ann-settings">
                <mat-icon aria-hidden="true">tune</mat-icon>Settings
              </h2>
              <div class="row">
                <mat-form-field appearance="outline">
                  <mat-label>Category</mat-label>
                  <mat-select formControlName="category">
                    @for (c of categories; track c) {
                      <mat-option [value]="c">{{ c }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>Priority</mat-label>
                  <mat-select formControlName="priority">
                    @for (p of priorities; track p) {
                      <mat-option [value]="p">{{ p }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
              </div>
              <mat-form-field appearance="outline">
                <mat-label>Expires</mat-label>
                <input matInput type="datetime-local" formControlName="expiresAt" />
                <mat-hint>Empty: never</mat-hint>
                <mat-error>{{ error('expiresAt') }}</mat-error>
              </mat-form-field>
              <div class="checks checks--stack">
                <mat-checkbox formControlName="isPinned">Pin on top</mat-checkbox>
                <mat-checkbox formControlName="requiresAck"
                  >Ask people to confirm they read it</mat-checkbox
                >
              </div>
            </section>

            <section class="panel" aria-labelledby="ann-audience">
              <h2 class="panel__title" id="ann-audience">
                <mat-icon aria-hidden="true">groups</mat-icon>Who is it for?
              </h2>
              <mat-radio-group formControlName="appliesToAll" aria-label="Who is it for">
                <mat-radio-button [value]="true">Everybody</mat-radio-button>
                <mat-radio-button [value]="false">Chosen groups or people</mat-radio-button>
              </mat-radio-group>
              @if (!form.controls.appliesToAll.value) {
                <mat-form-field appearance="outline">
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
              } @else {
                <p class="muted">Every employee will see this announcement.</p>
              }
            </section>

            <div class="actions">
              <a mat-stroked-button [routerLink]="id ? ['/announcements', id] : ['/announcements']"
                >Cancel</a
              >
              <button mat-flat-button type="submit" [disabled]="busy()">Save draft</button>
            </div>
          </aside>
        </div>
      </form>
    }
  `,
  styleUrl: '../announcements.scss',
  styles: `
    /* Two columns: what people read (left), how it is sent (right). One column on narrow screens. */
    .editor__grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(300px, 400px);
      gap: 14px;
      align-items: start;
    }
    .editor__main,
    .editor__side {
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
    }
    .editor__side {
      position: sticky;
      top: 12px;
    }
    @media (max-width: 1000px) {
      .editor__grid {
        grid-template-columns: minmax(0, 1fr);
      }
      .editor__side {
        position: static;
      }
    }
    .panel {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 16px 18px 18px;
      border: 1px solid var(--apex-line);
      border-radius: var(--apex-radius-card);
      background: var(--apex-surface);
      box-shadow: var(--apex-shade);
    }
    .panel__title {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0;
      font-size: 14.5px;
      font-weight: 750;
      color: var(--apex-ink);
    }
    .panel__title .mat-icon {
      width: 28px;
      height: 28px;
      padding: 5px;
      box-sizing: border-box;
      border-radius: 8px;
      background: var(--apex-tint);
      color: var(--apex-active-ink);
      font-size: 18px;
    }
    .panel__hint {
      margin: -4px 0 4px;
      font-size: 12.5px;
      color: var(--apex-muted);
    }
    .panel mat-form-field {
      width: 100%;
    }
    .row {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0 12px;
    }
    .checks {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 20px;
    }
    .checks--stack {
      flex-direction: column;
      align-items: flex-start;
      gap: 0;
    }
    mat-radio-group {
      display: flex;
      flex-direction: column;
      gap: 0;
      margin-bottom: 4px;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding-left: 12px;
      border: 1px solid var(--apex-line);
      border-radius: 999px;
      background: var(--apex-tint);
      color: var(--apex-active-ink);
      font-size: 13px;
      font-weight: 600;
    }
    .chip .mat-mdc-icon-button {
      --mat-icon-button-state-layer-size: 30px;
      width: 30px;
      height: 30px;
      padding: 3px;
    }
    .muted {
      margin: 0;
      color: var(--apex-muted);
      font-size: 13px;
    }
    .form-error {
      margin: 0;
      color: var(--mat-sys-error);
      font-size: 13px;
    }
    .banner {
      margin-bottom: 12px;
      padding: 10px 14px;
      border-radius: var(--apex-radius-ctl);
      background: var(--apex-bad-bg);
      color: var(--apex-bad);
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
