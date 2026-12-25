import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { catchError, filter, of } from 'rxjs';
import { RecordStatus } from '../../../core/models/common.models';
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
import {
  FilterChip,
  FilterChipsComponent,
} from '../../../shared/components/filter-chips/filter-chips.component';
import {
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
import { ListCardComponent } from '../../../shared/components/list-workspace/list-card.component';
import {
  ListPagerComponent,
  pageSlice,
} from '../../../shared/components/list-workspace/list-pager.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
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

/** Rows per page at first. */
const PAGE_SIZE = 10;

/** Leave types: list with rules and usage, details and add / edit dialogs. */
@Component({
  selector: 'app-leave-types-page',
  host: { class: 'list-page' },
  imports: [
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    MatTooltipModule,
    EmptyStateComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListCardComponent,
    ListPagerComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    PageHeaderComponent,
    RefreshButtonComponent,
    SearchFieldComponent,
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
  protected readonly statusOptions: RecordStatus[] = ['Active', 'Inactive'];
  protected readonly status = signal<RecordStatus | null>(null);
  protected readonly rule = signal<RuleFilter>('all');
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(PAGE_SIZE);
  /** The Rule filter's choices ("All" is the empty choice). */
  protected readonly ruleOptions: { value: Exclude<RuleFilter, 'all'>; label: string }[] = [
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

  /** True while the leave types or the usage are loading. */
  protected readonly refreshing = computed(
    () => this.types.isLoading() || this.applications.isLoading(),
  );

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

  protected readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const rule = this.rule();
    const status = this.status();
    return this.all().filter(
      (t) =>
        (!status || t.status === status) &&
        (rule === 'all' ||
          (rule === 'paid' && t.isPaid) ||
          (rule === 'unpaid' && !t.isPaid) ||
          (rule === 'document' && t.requiresDocument)) &&
        (!term || t.code.toLowerCase().includes(term) || t.name.toLowerCase().includes(term)),
    );
  });

  /** The page shown; every matching row while Print prints the list. */
  protected readonly rows = computed(() =>
    this.printer.printingAll()
      ? this.filtered()
      : pageSlice(this.filtered(), this.pageIndex(), this.pageSize()),
  );

  /** Counts beside the title. */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const all = this.all();
    const active = all.filter((t) => t.status === 'Active').length;
    return [
      { label: 'Total leave types', value: all.length, tone: 'primary', filter: 'all' },
      { label: 'Active', value: active, tone: 'success', filter: 'Active' },
      { label: 'Inactive', value: all.length - active, tone: 'neutral', filter: 'Inactive' },
    ];
  });

  /** Filters in the Filter drawer that are applied. */
  protected readonly filterCount = computed(
    () => (this.status() ? 1 : 0) + (this.rule() === 'all' ? 0 : 1),
  );

  protected readonly chips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    const status = this.status();
    if (status) chips.push({ key: 'status', name: 'Status', label: status });
    const rule = this.ruleOptions.find((r) => r.value === this.rule());
    if (rule) chips.push({ key: 'rule', name: 'Rule', label: rule.label });
    return chips;
  });

  protected readonly errorText = computed(() =>
    this.types.error() ? errorMessage(this.types.error()) : '',
  );

  // ---- Template helpers ---------------------------------------------------------

  protected setSearch(value: string): void {
    this.search.set(value);
    this.pageIndex.set(0);
  }

  protected setRule(rule: RuleFilter): void {
    this.rule.set(rule);
    this.pageIndex.set(0);
  }

  protected setStatus(status: RecordStatus | null): void {
    this.status.set(status);
    this.pageIndex.set(0);
  }

  /** A summary count was chosen: its filter, or every row when it was already chosen (or Total was). */
  protected onSummaryFilter(value: string | null): void {
    this.setStatus(value === null || value === 'all' ? null : (value as RecordStatus));
  }

  protected removeChip(key: string): void {
    if (key === 'status') this.setStatus(null);
    if (key === 'rule') this.setRule('all');
  }

  protected clearFilters(): void {
    this.setStatus(null);
    this.setRule('all');
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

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

  /** Prints every matching row, not only the page shown. */
  protected print(): void {
    this.printer.printAllRows();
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

  /** Reads the leave types and their usage again (after a save, and from the Refresh button). */
  protected refresh(): void {
    this.types.reload();
    this.applications.reload();
  }
}
