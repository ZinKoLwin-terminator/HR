import { Component, computed, inject, input, output, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { filter } from 'rxjs';
import { EmployeeDocument } from '../../../../core/models/employee-extras.models';
import { Employee } from '../../../../core/models/employee.models';
import { ConfirmDialogService } from '../../../../core/services/confirm-dialog.service';
import { EmployeeDocumentDataService } from '../../../../core/services/data/employee-extras-data.services';
import { PermissionService } from '../../../../core/services/permission.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../../core/services/ui-notification.service';
import { EntityFormDialogData, FormValues } from '../../../../shared/components/crud/crud.models';
import { EntityFormDialogComponent } from '../../../../shared/components/crud/entity-form-dialog.component';
import { EmptyStateComponent } from '../../../../shared/components/empty-state/empty-state.component';
import { AppDatePipe } from '../../../../shared/pipes/app-date.pipe';
import { diffInDays, todayIso } from '../../../../shared/utilities/date.util';
import { safeValue } from '../../../../shared/utilities/resource-value';
import {
  buildDocumentsConfig,
  expiryLabel,
} from '../../employee-documents/employee-documents.config';

type FileKind = 'pdf' | 'image' | 'word' | 'other';

/** Days before expiry from which a document is flagged. */
const EXPIRY_WARNING_DAYS = 30;

/** The employee's documents: search, type chips, and add / edit / delete. */
@Component({
  selector: 'app-profile-documents-tab',
  imports: [
    AppDatePipe,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
    EmptyStateComponent,
  ],
  template: `
    <section class="p-card" aria-label="Documents">
      <div class="docs-toolbar">
        <label class="search">
          <mat-icon aria-hidden="true">search</mat-icon>
          <input
            type="search"
            placeholder="Search title or file name"
            aria-label="Search title or file name"
            [value]="search()"
            (input)="search.set($any($event.target).value)"
          />
        </label>
        @if (types().length > 1) {
          <div class="types" role="group" aria-label="Document type">
            <button
              type="button"
              class="type-chip"
              [class.is-on]="type() === null"
              [attr.aria-pressed]="type() === null"
              (click)="type.set(null)"
            >
              All
            </button>
            @for (t of types(); track t) {
              <button
                type="button"
                class="type-chip"
                [class.is-on]="type() === t"
                [attr.aria-pressed]="type() === t"
                (click)="type.set(t)"
              >
                {{ t }}
              </button>
            }
          </div>
        }
        @if (canEdit()) {
          <button mat-flat-button type="button" class="add" (click)="openForm()">
            <mat-icon>add</mat-icon>Add document
          </button>
        }
      </div>

      @if (documents.isLoading() && !all().length) {
        <mat-progress-bar mode="indeterminate" aria-label="Loading documents" />
      } @else if (documents.error()) {
        <app-empty-state icon="error" title="Documents could not be loaded" [message]="errorText()">
          <button mat-flat-button type="button" (click)="documents.reload()">Try again</button>
        </app-empty-state>
      } @else if (!all().length) {
        <app-empty-state
          icon="folder_open"
          title="No documents yet"
          message="Contracts, IDs and certificates added for this employee appear here."
        />
      } @else {
        <div class="table-wrap">
          <table class="p-table" aria-label="Employee documents">
            <thead>
              <tr>
                <th scope="col">Document</th>
                <th scope="col">Type</th>
                <th scope="col" class="hide-sm">Uploaded</th>
                <th scope="col">Expiry</th>
                @if (canEdit()) {
                  <th scope="col" class="actions"><span class="sr-only">Actions</span></th>
                }
              </tr>
            </thead>
            <tbody>
              @for (d of rows(); track d.id) {
                <tr>
                  <td>
                    <div class="doc">
                      <span
                        class="doc__kind"
                        [attr.data-kind]="kindOf(d.fileName)"
                        aria-hidden="true"
                      >
                        {{ extensionOf(d.fileName) }}
                      </span>
                      <span class="doc__text">
                        <span class="doc__title">{{ d.title }}</span>
                        <span class="doc__file">{{ d.fileName }}</span>
                      </span>
                    </div>
                  </td>
                  <td>
                    <span class="chip">{{ d.type }}</span>
                  </td>
                  <td class="hide-sm nowrap">{{ d.uploadedOn | appDate }}</td>
                  <td class="nowrap">
                    @if (d.expiryDate) {
                      <span [class]="'expiry expiry--' + expiryTone(d.expiryDate)">{{
                        expiryLabel(d.expiryDate)
                      }}</span>
                    } @else {
                      <span class="expiry expiry--none">No expiry</span>
                    }
                  </td>
                  @if (canEdit()) {
                    <td class="actions">
                      <button
                        mat-icon-button
                        type="button"
                        [matMenuTriggerFor]="rowMenu"
                        [attr.aria-label]="'Actions for ' + d.title"
                      >
                        <mat-icon>more_vert</mat-icon>
                      </button>
                      <mat-menu #rowMenu="matMenu" xPosition="before">
                        <button mat-menu-item type="button" (click)="openForm(d)">
                          <mat-icon>edit</mat-icon><span>Edit</span>
                        </button>
                        <button mat-menu-item type="button" class="danger" (click)="remove(d)">
                          <mat-icon>delete</mat-icon><span>Delete</span>
                        </button>
                      </mat-menu>
                    </td>
                  }
                </tr>
              } @empty {
                <tr>
                  <td [attr.colspan]="canEdit() ? 5 : 4" class="none">
                    No documents match the search.
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p class="footer">
          Showing {{ rows().length }} of {{ all().length }} document{{
            all().length === 1 ? '' : 's'
          }}
        </p>
      }
    </section>
  `,
  styleUrl: './profile-tab.scss',
  styles: `
    .docs-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      padding: 12px 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .search {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: 0 1 260px;
      height: 36px;
      padding: 0 10px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 10px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface-variant);
    }
    .search:focus-within {
      border-color: var(--app-color-primary);
    }
    .search mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .search input {
      flex: 1;
      min-width: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 12.5px;
    }
    .types {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .type-chip {
      height: 30px;
      padding: 0 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 999px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .type-chip:hover:not(.is-on) {
      background: var(--mat-sys-surface-container-low);
    }
    .type-chip:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .type-chip.is-on {
      border-color: var(--app-color-primary);
      background: var(--app-color-primary);
      color: #fff;
    }
    .add {
      margin-left: auto;
    }
    .table-wrap {
      overflow-x: auto;
    }
    .doc {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .doc__kind {
      display: grid;
      place-items: center;
      flex: none;
      width: 30px;
      height: 30px;
      border-radius: 7px;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      font-size: 9px;
      font-weight: 800;
      letter-spacing: 0.02em;
    }
    .doc__kind[data-kind='pdf'] {
      background: light-dark(#fde8e8, #4a1a1a);
      color: light-dark(#c81e1e, #f8b4b4);
    }
    .doc__kind[data-kind='image'] {
      background: light-dark(#d9f7ef, #0f3b30);
      color: light-dark(#047857, #8ee6c8);
    }
    .doc__kind[data-kind='word'] {
      background: light-dark(#e1effe, #142a4a);
      color: light-dark(#1d4ed8, #a4cafe);
    }
    .doc__text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .doc__title {
      font-weight: 700;
    }
    .doc__file {
      font-size: 11.5px;
      color: var(--app-color-primary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .nowrap {
      white-space: nowrap;
    }
    .expiry--none {
      color: var(--mat-sys-outline);
    }
    .expiry--ok {
      font-weight: 600;
    }
    .expiry--soon {
      font-weight: 700;
      color: light-dark(#b45309, #fbbf24);
    }
    .expiry--expired {
      font-weight: 700;
      color: var(--mat-sys-error);
    }
    .actions {
      width: 48px;
      padding-right: 8px;
      text-align: right;
    }
    .danger {
      color: var(--mat-sys-error);
    }
    .danger mat-icon {
      color: inherit;
    }
    .none {
      padding: 24px 16px;
      text-align: center;
      color: var(--mat-sys-on-surface-variant);
    }
    .footer {
      margin: 0;
      padding: 10px 16px;
      border-top: 1px solid var(--mat-sys-outline-variant);
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    @media (max-width: 599.98px) {
      .hide-sm {
        display: none;
      }
      .add {
        margin-left: 0;
      }
    }
  `,
})
export class ProfileDocumentsTabComponent {
  readonly employee = input.required<Employee>();
  /** A document was added, changed or removed (the profile refreshes its count). */
  readonly changed = output<void>();

  private readonly service = inject(EmployeeDocumentDataService);
  private readonly permissions = inject(PermissionService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);

  /** Documents are personal data (UX only; the server enforces). */
  protected readonly canEdit = computed(() => this.permissions.can('employees:EditSensitive'));

  protected readonly search = signal('');
  protected readonly type = signal<string | null>(null);

  protected readonly documents = rxResource({
    params: () => ({ id: this.employee().id }),
    stream: ({ params }) =>
      this.service.query({
        pageIndex: 0,
        pageSize: 500,
        filters: { employeeId: params.id },
        sort: { active: 'uploadedOn', direction: 'desc' },
      }),
  });

  protected readonly all = computed(() => safeValue(this.documents)?.items ?? []);

  /** Types the employee has documents of, in a stable order. */
  protected readonly types = computed(() =>
    [...new Set(this.all().map((d) => d.type))].sort((a, b) => a.localeCompare(b)),
  );

  protected readonly rows = computed(() => {
    const term = this.search().trim().toLowerCase();
    const type = this.type();
    return this.all().filter(
      (d) =>
        (!type || d.type === type) &&
        (!term ||
          d.title.toLowerCase().includes(term) ||
          d.fileName.toLowerCase().includes(term) ||
          d.type.toLowerCase().includes(term)),
    );
  });

  protected readonly errorText = computed(() =>
    this.documents.error() ? errorMessage(this.documents.error()) : '',
  );

  protected readonly expiryLabel = expiryLabel;

  protected extensionOf(fileName: string): string {
    const ext = fileName.includes('.') ? (fileName.split('.').pop() ?? '') : '';
    return ext.slice(0, 4).toUpperCase() || 'FILE';
  }

  protected kindOf(fileName: string): FileKind {
    const ext = this.extensionOf(fileName);
    if (ext === 'PDF') return 'pdf';
    if (['PNG', 'JPG', 'JPEG', 'GIF', 'WEBP'].includes(ext)) return 'image';
    if (['DOC', 'DOCX'].includes(ext)) return 'word';
    return 'other';
  }

  protected expiryTone(expiryDate: string): 'ok' | 'soon' | 'expired' {
    const days = diffInDays(todayIso(), expiryDate);
    return days < 0 ? 'expired' : days <= EXPIRY_WARNING_DAYS ? 'soon' : 'ok';
  }

  protected openForm(row?: EmployeeDocument): void {
    const config = buildDocumentsConfig({
      service: this.service,
      employees: [this.employee()],
      employeeId: this.employee().id,
    });
    const isEdit = !!row;
    const data: EntityFormDialogData<EmployeeDocument> = {
      title: isEdit ? 'Edit document' : 'Add document',
      fields: config.fields.filter((f) => !f.detailsOnly && !(isEdit && f.createOnly)),
      value: row ? (row as unknown as FormValues) : config.newItem(),
      id: row?.id ?? null,
      submitLabel: isEdit ? 'Save changes' : 'Create document',
      save: (values) => {
        const model = { ...values, ...config.fixedValues };
        return row
          ? this.service.update(row.id, model as Partial<EmployeeDocument>)
          : this.service.create(model as unknown as Omit<EmployeeDocument, 'id'>);
      },
    };
    this.dialog
      .open<EntityFormDialogComponent, EntityFormDialogData<EmployeeDocument>, EmployeeDocument>(
        EntityFormDialogComponent,
        { data, width: '760px', maxWidth: '96vw', disableClose: true, autoFocus: 'first-tabbable' },
      )
      .afterClosed()
      .pipe(filter((saved): saved is EmployeeDocument => !!saved))
      .subscribe((saved) => {
        this.toast.success(
          `Document "${saved.title}" ${isEdit ? 'updated' : 'created'} successfully.`,
        );
        this.refresh();
      });
  }

  protected remove(row: EmployeeDocument): void {
    this.confirm
      .confirmDelete('Document', row.title)
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.service.delete(row.id).subscribe({
          next: () => {
            this.toast.success(`Document "${row.title}" deleted.`);
            this.refresh();
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }

  private refresh(): void {
    this.documents.reload();
    this.changed.emit();
  }
}
