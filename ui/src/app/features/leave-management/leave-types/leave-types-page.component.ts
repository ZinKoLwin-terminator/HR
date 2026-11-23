import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { catchError, filter, of } from 'rxjs';
import { LeaveApplication, LeaveType } from '../../../core/models/leave.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import {
  LeaveApplicationDataService,
  LeaveTypeDataService,
} from '../../../core/services/data/leave-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  LeaveTypeDetailsData,
  LeaveTypeDetailsDialogComponent,
  LeaveTypeDetailsResult,
} from './leave-type-details-dialog.component';
import {
  LeaveTypeFormData,
  LeaveTypeFormDialogComponent,
} from './leave-type-form-dialog.component';
import { compareLeaveTypes, eligibilityLabel, longestRequestText, tint } from './leave-type-utils';

type RuleFilter = 'all' | 'paid' | 'unpaid' | 'document';

/** Leave types: list with rules and usage, details and add / edit dialogs. */
@Component({
  selector: 'app-leave-types-page',
  imports: [
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    EmptyStateComponent,
    PageHeaderComponent,
  ],
  templateUrl: './leave-types-page.component.html',
  styleUrl: './leave-types-page.component.scss',
})
export class LeaveTypesPageComponent {
  private readonly typesApi = inject(LeaveTypeDataService);
  private readonly applicationsApi = inject(LeaveApplicationDataService);
  private readonly permissions = inject(PermissionService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly printer = inject(PrintService);

  // UX only; the server enforces. leave:Create alone is the employee's own applications, so
  // managing leave types also needs leave:Edit.
  protected readonly canEdit = computed(() => this.permissions.can('leave:Edit'));
  protected readonly canCreate = computed(
    () => this.canEdit() && this.permissions.can('leave:Create'),
  );
  protected readonly canDelete = computed(() => this.permissions.can('leave:Delete'));

  protected readonly year = new Date().getFullYear();
  protected readonly search = signal('');
  protected readonly rule = signal<RuleFilter>('all');
  protected readonly ruleTabs: { value: RuleFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'paid', label: 'Paid' },
    { value: 'unpaid', label: 'Unpaid' },
    { value: 'document', label: 'Document needed' },
  ];

  protected readonly types = rxResource({ stream: () => this.typesApi.getAll() });

  /** Applications, for the per-type usage; `null` when they cannot be read (usage is hidden). */
  protected readonly applications = rxResource({
    stream: () =>
      this.applicationsApi.getAll().pipe(catchError(() => of(null as LeaveApplication[] | null))),
  });

  /** Applications this year per leave type id, or null when usage is not available. */
  protected readonly usage = computed(() => {
    const apps = safeValue(this.applications);
    if (!apps) {
      return null;
    }
    const prefix = String(this.year);
    const counts = new Map<number, number>();
    for (const a of apps) {
      if (a.startDate?.startsWith(prefix)) {
        counts.set(a.leaveTypeId, (counts.get(a.leaveTypeId) ?? 0) + 1);
      }
    }
    return counts;
  });

  /** The highest usage, the full width of the usage bars. */
  private readonly maxUsage = computed(() => Math.max(1, ...(this.usage()?.values() ?? [])));

  protected readonly all = computed(() =>
    [...(safeValue(this.types) ?? [])].sort(compareLeaveTypes),
  );

  protected readonly rows = computed(() => {
    const term = this.search().trim().toLowerCase();
    const rule = this.rule();
    return this.all().filter(
      (t) =>
        (rule === 'all' ||
          (rule === 'paid' && t.isPaid) ||
          (rule === 'unpaid' && !t.isPaid) ||
          (rule === 'document' && t.requiresDocument)) &&
        (!term || t.code.toLowerCase().includes(term) || t.name.toLowerCase().includes(term)),
    );
  });

  protected readonly errorText = computed(() =>
    this.types.error() ? errorMessage(this.types.error()) : '',
  );

  // ---- Template helpers ---------------------------------------------------------

  protected usedBy(type: LeaveType): number | null {
    const usage = this.usage();
    return usage ? (usage.get(type.id) ?? 0) : null;
  }

  protected usagePercent(type: LeaveType): number {
    return ((this.usedBy(type) ?? 0) / this.maxUsage()) * 100;
  }

  protected longest(type: LeaveType): string {
    return longestRequestText(type);
  }

  protected eligible(type: LeaveType): string {
    return eligibilityLabel(type.eligibleGender);
  }

  protected tileBg(color: string): string {
    return tint(color, 12);
  }

  protected tileBorder(color: string): string {
    return tint(color, 28);
  }

  // ---- Actions ------------------------------------------------------------------

  protected print(): void {
    this.printer.print();
  }

  protected openDetails(type: LeaveType): void {
    const data: LeaveTypeDetailsData = {
      type,
      applications: this.usedBy(type),
      canEdit: this.canEdit(),
      canDelete: this.canDelete(),
    };
    this.dialog
      .open<LeaveTypeDetailsDialogComponent, LeaveTypeDetailsData, LeaveTypeDetailsResult>(
        LeaveTypeDetailsDialogComponent,
        { data, width: '680px', maxWidth: '96vw', autoFocus: 'dialog' },
      )
      .afterClosed()
      .subscribe((result) => {
        if (result === 'edit') this.openForm(type);
        if (result === 'delete') this.remove(type);
      });
  }

  protected openForm(type: LeaveType | null = null): void {
    this.dialog
      .open<LeaveTypeFormDialogComponent, LeaveTypeFormData, LeaveType>(
        LeaveTypeFormDialogComponent,
        {
          data: { type },
          width: '680px',
          maxWidth: '96vw',
          disableClose: true,
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .pipe(filter((saved): saved is LeaveType => !!saved))
      .subscribe((saved) => {
        this.toast.success(
          `Leave type "${saved.name}" ${type ? 'updated' : 'created'} successfully.`,
        );
        this.refresh();
      });
  }

  private remove(type: LeaveType): void {
    this.confirm
      .confirmDelete('Leave type', type.name)
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.typesApi.delete(type.id).subscribe({
          next: () => {
            this.toast.success(`Leave type "${type.name}" deleted.`);
            this.refresh();
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }

  private refresh(): void {
    this.types.reload();
    this.applications.reload();
  }
}
