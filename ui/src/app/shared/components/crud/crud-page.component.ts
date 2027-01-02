import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, ActivatedRouteSnapshot, Router } from '@angular/router';
import { Observable, catchError, concatMap, filter, forkJoin, from, map, of, toArray } from 'rxjs';
import { APP_CONFIG } from '../../../core/configuration/app-config';
import {
  CreateModel,
  Entity,
  PagedResult,
  SortState,
  UpdateModel,
} from '../../../core/models/common.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { MoneyPipe } from '../../pipes/money.pipe';
import { ListQuery } from '../../utilities/list-query';
import { downloadCsv, toCsv } from '../../utilities/csv';
import { readAllPages } from '../../utilities/paged-query';
import { safeValue } from '../../utilities/resource-value';
import { ExcelActionsComponent } from '../excel/excel-actions.component';
import { DataTableComponent } from '../data-table/data-table.component';
import { TableAction, TableActionEvent, TableColumn } from '../data-table/data-table.models';
import { EmptyStateComponent } from '../empty-state/empty-state.component';
import { ErrorBannerComponent } from '../error-banner/error-banner.component';
import { FilterFieldComponent, FilterPopupComponent } from '../filter-popup/filter-popup.component';
import { ListSummaryComponent, ListSummaryItem } from '../list-workspace/list-summary.component';
import { FilterChip, FilterChipsComponent } from '../filter-chips/filter-chips.component';
import { PageHeaderComponent } from '../page-header/page-header.component';
import { PrintHeaderComponent } from '../print/print-header.component';
import { RefreshButtonComponent } from '../refresh-button/refresh-button.component';
import { SearchFieldComponent } from '../search-field/search-field.component';
import { DateRange, DateRangeFieldComponent } from '../date-range-field/date-range-field.component';
import {
  CrudPageConfig,
  DateRangeFilterConfig,
  EntityDetailsDialogData,
  EntityFormDialogData,
  FilterConfig,
  FormValues,
} from './crud.models';
import { EntityDetailsDialogComponent } from './entity-details-dialog.component';
import { EntityFormDialogComponent } from './entity-form-dialog.component';
import { AppDatePipe } from '../../pipes/app-date.pipe';

type Row = Entity & { status?: string };

/** Row counts by status, for the workspace summary beside the title. */
interface StatusCounts {
  all: number;
  /** Null on a page without Active / Inactive statuses (`hasStatus: false`). */
  active: number | null;
  inactive: number | null;
}

/** The summary filter value of the total: no Status filter. */
const ALL_STATUSES = 'all';

/** Most rows one "print all" will lay out. */
export const PRINT_ROW_CAP = 1000;

/** The module key of the nearest route that declares a permission (`module:Action`), if any. */
function permissionModuleOf(snapshot: ActivatedRouteSnapshot | null): string | null {
  for (let route = snapshot; route; route = route.parent) {
    const permission = route.data['permission'];
    if (typeof permission === 'string' && permission.includes(':')) {
      return permission.split(':')[0];
    }
  }
  return null;
}

/**
 * Generic list + create/edit/view/delete/activate screen driven by a
 * {@link CrudPageConfig}. Depends only on the data-service contract, so it
 * works unchanged with mock or (future) HTTP services.
 */
@Component({
  selector: 'app-crud-page',
  imports: [
    ExcelActionsComponent,
    AppDatePipe,
    DecimalPipe,
    MoneyPipe,
    NgTemplateOutlet,
    MatMenuModule,
    PrintHeaderComponent,
    RefreshButtonComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    FilterChipsComponent,
    ListSummaryComponent,
    PageHeaderComponent,
    MatButtonModule,
    MatIconModule,
    MatInputModule,
    MatFormFieldModule,
    MatSelectModule,
    SearchFieldComponent,
    DateRangeFieldComponent,
    DataTableComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
    MatTooltipModule,
  ],
  templateUrl: './crud-page.component.html',
  styleUrl: './crud-page.component.scss',
  host: { '[class.workspace]': '!!workspace()' },
})
export class CrudPageComponent<T extends Entity> implements OnInit {
  readonly config = input.required<CrudPageConfig<T>>();
  /** Emitted after any successful create / update / delete (lets the host refresh lookups). */
  readonly changed = output<void>();

  private readonly appConfig = inject(APP_CONFIG);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly permissions = inject(PermissionService);
  private readonly printer = inject(PrintService);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);
  /** Permission module of the route this page sits under (`data.permission` = `module:Action`). */
  private readonly module = permissionModuleOf(
    inject(ActivatedRoute, { optional: true })?.snapshot ?? null,
  );

  protected readonly pageSizeOptions = this.appConfig.pageSizeOptions;
  protected readonly query = new ListQuery<Record<string, unknown>>({
    pageSize: this.appConfig.defaultPageSize,
  });

  protected readonly page = rxResource({
    params: () => this.query.request(),
    stream: ({ params }) => {
      const cfg = this.config();
      return cfg.service.query({ ...params, filters: { ...params.filters, ...cfg.lockedFilters } });
    },
  });

  /** Holds the last loaded page so the table does not blank while refetching. */
  protected readonly result = linkedSignal<PagedResult<T> | undefined, PagedResult<T> | undefined>({
    // Not `this.page.value`: that throws in the error state, which froze the page instead of
    // showing its error message.
    source: () => safeValue(this.page),
    computation: (value, previous) => value ?? previous?.value,
  });

  protected readonly errorText = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );

  /**
   * UX only: whether the signed-in user's role holds the permission for an action on this screen's
   * module (`Create`, `Edit`, `Delete`, `Approve`, ...). The server enforces the same keys.
   */
  protected canDo(action: string): boolean {
    if (action === 'Edit' && this.config().editable === false) {
      return false;
    }
    const key =
      this.config().permissionKeys?.[action] ?? (this.module && `${this.module}:${action}`);
    return !key || this.permissions.can(key);
  }

  /** Whether this row can be edited: the same rule as the row menu's Edit action. */
  private canEditRow(row: T): boolean {
    return this.canDo('Edit') && (this.config().canEdit?.(row) ?? true);
  }

  protected readonly actions = computed<TableAction<T>[]>(() => {
    const cfg = this.config();
    const list: TableAction<T>[] = [
      { id: 'view', label: 'View details', icon: 'visibility' },
      ...(cfg.extraActions ?? [])
        .filter((a) => this.canDo(a.permission ?? 'Edit'))
        .map((a) => ({
          id: `extra:${a.id}`,
          label: a.label,
          icon: a.icon,
          destructive: a.destructive,
          visible: a.visible,
        })),
    ];
    if (this.canDo('Edit')) {
      list.push({ id: 'edit', label: 'Edit', icon: 'edit', visible: cfg.canEdit });
    }
    if (this.config().hasStatus !== false && this.canDo('Edit')) {
      list.push(
        {
          id: 'activate',
          label: 'Activate',
          icon: 'toggle_on',
          visible: (r) => this.statusOf(r) === 'Inactive',
        },
        {
          id: 'deactivate',
          label: 'Deactivate',
          icon: 'toggle_off',
          visible: (r) => this.statusOf(r) === 'Active',
        },
      );
    }
    if (this.canDo('Delete')) {
      list.push({
        id: 'delete',
        label: 'Delete',
        icon: 'delete',
        destructive: true,
        visible: cfg.canDelete,
      });
    }
    return list;
  });

  /** Whether the Print action is offered (see {@link CrudPageConfig.printable}). */
  protected readonly canPrint = computed(() => {
    const cfg = this.config();
    return cfg.printable ?? false;
  });

  /** Rows laid out for printing; null when nothing is being printed. */
  protected readonly printRows = signal<T[] | null>(null);
  protected readonly printNote = signal('');
  protected readonly printCap = PRINT_ROW_CAP;

  /** One line describing the search, filters and sort the printed rows follow. */
  protected readonly printSummary = computed(() => {
    const cfg = this.config();
    const parts: string[] = [];
    const search = this.query.search();
    if (search) parts.push(`Search: "${search}"`);
    const active = this.query.filters();
    for (const f of this.filters()) {
      const value = active[f.key];
      if (value === null || value === undefined || value === '') continue;
      parts.push(`${f.label}: ${f.options.find((o) => o.value === value)?.label ?? value}`);
    }
    const df = cfg.dateFilter;
    if (df && this.dateValue(df.fromKey))
      parts.push(`${df.fromLabel}: ${this.dateValue(df.fromKey)}`);
    if (df && this.dateValue(df.toKey)) parts.push(`${df.toLabel}: ${this.dateValue(df.toKey)}`);
    const sort = this.query.sort();
    const sortColumn = cfg.columns.find((c) => c.key === sort.active);
    if (sortColumn && sort.direction) {
      parts.push(
        `Sorted by ${sortColumn.header} (${sort.direction === 'asc' ? 'ascending' : 'descending'})`,
      );
    }
    return parts.join(' · ');
  });

  protected readonly rowLabel = (row: T) => this.config().nameOf(row);

  // ---------------------------------------------------------------------------
  // Workspace layout (see CrudPageConfig.workspace)
  // ---------------------------------------------------------------------------

  /** The workspace settings when the layout applies (any page that is not embedded). */
  protected readonly workspace = computed(() => {
    const cfg = this.config();
    return cfg.workspace && !cfg.embedded ? cfg.workspace : null;
  });
  /**
   * Whether the list's rows are Active / Inactive. Without that (`hasStatus: false`) the workspace
   * shows only the total, no status tabs, and no bulk Activate / Deactivate.
   */
  protected readonly hasStatus = computed(() => this.config().hasStatus !== false);

  /**
   * The filters shown under "Filters": the page's own, plus Status on a workspace list whose
   * rows are Active / Inactive (the table card has no status tabs).
   */
  protected readonly filters = computed<FilterConfig[]>(() => {
    const cfg = this.config();
    const own = cfg.filters ?? [];
    if (!this.workspace() || !this.hasStatus() || own.some((f) => f.key === 'status')) return own;
    return [
      ...own,
      {
        key: 'status',
        label: 'Status',
        options: [
          { value: 'Active', label: 'Active' },
          { value: 'Inactive', label: 'Inactive' },
        ],
      },
    ];
  });

  /** Bumped after every change so the counts are read again. */
  private readonly countsVersion = signal(0);

  /** Counts over the whole list, for the summary cards. */
  private readonly overallCounts = rxResource({
    params: () => (this.workspace() ? this.countsVersion() : undefined),
    stream: () => this.countByStatus(),
  });

  protected readonly summary = computed(() => safeValue(this.overallCounts) ?? null);

  /**
   * The counts beside the title. Where rows are Active / Inactive they are shortcuts to the
   * Status filter; elsewhere the total is plain text.
   */
  protected readonly summaryItems = computed<ListSummaryItem[]>(() => {
    const ws = this.workspace();
    if (!ws) return [];
    const counts = this.summary();
    const total: ListSummaryItem = {
      label: `Total ${ws.plural}`,
      value: counts?.all,
      tone: 'primary',
      hint: ws.hints?.total,
    };
    if (!this.hasStatus()) return [total];
    return [
      { ...total, filter: ALL_STATUSES },
      {
        label: 'Active',
        value: counts?.active,
        tone: 'success',
        hint: ws.hints?.active,
        filter: 'Active',
      },
      {
        label: 'Inactive',
        value: counts?.inactive,
        tone: 'neutral',
        hint: ws.hints?.inactive,
        filter: 'Inactive',
      },
    ];
  });
  /** The count matching the applied Status filter (not the edits open in the filter drawer). */
  protected readonly summaryFilter = computed(() => {
    const filters = (this.query.request().filters ?? {}) as Record<string, unknown>;
    return String(filters['status'] ?? ALL_STATUSES);
  });

  protected onSummaryFilter(value: string | null): void {
    this.setFilter('status', value === ALL_STATUSES ? null : value);
  }

  private countByStatus() {
    const cfg = this.config();
    const total = (status: string | null) =>
      cfg.service
        .query({
          pageIndex: 0,
          pageSize: 1,
          filters: { ...(status ? { status } : {}), ...cfg.lockedFilters },
        })
        .pipe(map((page) => page.total));
    if (cfg.hasStatus === false) {
      return total(null).pipe(map((all): StatusCounts => ({ all, active: null, inactive: null })));
    }
    return forkJoin({ all: total(null), active: total('Active'), inactive: total('Inactive') });
  }

  /** Selected rows by id (kept across pages; cleared after any change to the data). */
  protected readonly selected = signal<ReadonlyMap<number, T>>(new Map());
  protected readonly selectedIds = computed<ReadonlySet<number>>(
    () => new Set(this.selected().keys()),
  );
  protected readonly selectedHas = computed(() => {
    const rows = this.hasStatus() ? [...this.selected().values()] : [];
    return {
      active: rows.some((r) => this.statusOf(r) === 'Active'),
      inactive: rows.some((r) => this.statusOf(r) === 'Inactive'),
    };
  });

  protected onSelection(ids: ReadonlySet<number>): void {
    const previous = this.selected();
    const visible = new Map((this.result()?.items ?? []).map((r) => [r.id, r]));
    const next = new Map<number, T>();
    for (const id of ids) {
      const row = visible.get(id) ?? previous.get(id);
      if (row) next.set(id, row);
    }
    this.selected.set(next);
  }

  protected clearSelection(): void {
    this.selected.set(new Map());
  }

  /** Saves the selected rows as CSV: every field of the details view, in form order. */
  protected exportSelected(): void {
    const cfg = this.config();
    const rows = [...this.selected().values()];
    if (rows.length === 0) return;
    const fields = cfg.fields.filter(
      (f) => !f.formOnly && !f.createOnly && f.type !== 'password' && f.type !== 'file',
    );
    const csv = toCsv(
      fields.map((f) => f.label),
      rows.map((row) => fields.map((f) => (row as unknown as Record<string, unknown>)[f.key])),
    );
    const plural = this.workspace()?.plural ?? 'rows';
    const today = new Date().toISOString().slice(0, 10);
    downloadCsv(`${plural.replace(/\s+/g, '-').toLowerCase()}-selected-${today}.csv`, csv);
    this.toast.success(
      `Exported ${rows.length} ${rows.length === 1 ? cfg.entityLabel.toLowerCase() : plural}.`,
    );
  }

  /** Activates or deactivates every selected row not already in that status, after confirming. */
  protected setSelectedStatus(status: 'Active' | 'Inactive'): void {
    const cfg = this.config();
    const rows = [...this.selected().values()].filter((r) => this.statusOf(r) !== status);
    if (rows.length === 0) return;
    const verb = status === 'Active' ? 'Activate' : 'Deactivate';
    const noun = rows.length === 1 ? cfg.entityLabel.toLowerCase() : this.workspace()?.plural;
    this.confirm
      .confirm({
        title: `${verb} ${rows.length} ${noun}?`,
        message: rows.map((r) => cfg.nameOf(r)).join(', '),
        confirmText: verb,
        destructive: status === 'Inactive',
      })
      .pipe(
        filter(Boolean),
        concatMap(() =>
          from(rows).pipe(
            concatMap((row) =>
              cfg.service.update(row.id, { status } as unknown as UpdateModel<T>).pipe(
                map(() => null),
                catchError((error: unknown) => of(error)),
              ),
            ),
            toArray(),
          ),
        ),
      )
      .subscribe((outcomes) => {
        const failures = outcomes.filter((o) => o !== null);
        const done = outcomes.length - failures.length;
        const past = status === 'Active' ? 'activated' : 'deactivated';
        if (failures.length === 0) {
          this.toast.success(
            `${done} ${done === 1 ? cfg.entityLabel.toLowerCase() : this.workspace()?.plural} ${past}.`,
          );
        } else {
          this.toast.error(
            `${done} ${past}, ${failures.length} could not be: ${errorMessage(failures[0])}`,
          );
        }
        this.refresh();
      });
  }

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly tableRef = viewChild('table', { read: ElementRef<HTMLElement> });

  /**
   * In the workspace layout the table card is at least as tall as the room left on screen below
   * the page header (measured from the top of the page), so short lists do not leave a gap.
   */
  private fitTable(): void {
    const table = this.tableRef()?.nativeElement as HTMLElement | undefined;
    if (!table) return;
    if (!table.classList.contains('ws-fill')) {
      table.style.minHeight = '';
      return;
    }
    const win = table.ownerDocument.defaultView;
    if (!win) return;
    const main = table.closest('main');
    const bottom = main ? parseFloat(win.getComputedStyle(main).paddingBottom) || 0 : 0;
    const top = table.getBoundingClientRect().top + win.scrollY;
    table.style.minHeight = `${Math.max(320, Math.floor(win.innerHeight - top - bottom))}px`;
  }

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const win = this.host.nativeElement.ownerDocument.defaultView;
      if (!win || typeof ResizeObserver === 'undefined') return;
      let frame = 0;
      const schedule = () =>
        (frame ||= win.requestAnimationFrame(() => ((frame = 0), this.fitTable())));
      // The page header changes height when it wraps; the window when it is resized.
      const observer = new ResizeObserver(schedule);
      const header = this.host.nativeElement.querySelector('app-page-header');
      if (header) observer.observe(header);
      win.addEventListener('resize', schedule, { passive: true });
      schedule();
      destroyRef.onDestroy(() => {
        observer.disconnect();
        win.removeEventListener('resize', schedule);
        if (frame) win.cancelAnimationFrame(frame);
      });
    });
    // The table appears again after an error, and the workspace setting can change.
    effect(() => {
      this.tableRef();
      this.workspace();
      queueMicrotask(() => this.fitTable());
    });
    this.printer.afterPrint$.pipe(takeUntilDestroyed()).subscribe(() => this.printRows.set(null));
    // Deleting the last item of the last page makes the server clamp the index; follow it.
    effect(() => {
      const value = safeValue(this.page);
      if (value && value.pageIndex !== this.query.pageIndex()) {
        this.query.pageIndex.set(value.pageIndex);
      }
    });
  }

  ngOnInit(): void {
    const sort = this.config().defaultSort;
    if (sort) {
      this.query.setSort(sort);
    }
  }

  /** Value of a cell for the printed table. */
  protected cellValue(column: TableColumn<T>, row: T): string | number | null | undefined {
    return column.value
      ? column.value(row)
      : (row as unknown as Record<string, string | number | null>)[column.key];
  }

  /** Prints the rows of the current page, as filtered, searched and sorted on screen. */
  protected printCurrent(): void {
    this.printNote.set('');
    this.layOutAndPrint(this.result()?.items ?? []);
  }

  /** Prints every row that matches the current search and filters, up to {@link PRINT_ROW_CAP}. */
  protected printAll(): void {
    const cfg = this.config();
    const request = this.query.request();
    readAllPages(
      (r) => cfg.service.query(r as never) as Observable<PagedResult<T>>,
      {
        search: request.search,
        sort: request.sort,
        filters: { ...request.filters, ...cfg.lockedFilters },
      },
      PRINT_ROW_CAP,
    ).subscribe({
      next: ({ items, total, truncated }) => {
        const note = truncated
          ? `Only the first ${items.length} of ${total} matching rows are printed.`
          : '';
        this.printNote.set(note);
        if (note) this.toast.info(note);
        this.layOutAndPrint(items);
      },
      error: (error: unknown) => this.toast.error(error),
    });
  }

  private layOutAndPrint(rows: T[]): void {
    this.printRows.set(rows);
    afterNextRender(() => this.printer.print(), { injector: this.injector });
  }

  protected onSort(sort: SortState): void {
    this.query.setSort(sort);
  }

  protected setFilter(key: string, value: string | number | null): void {
    this.query.setFilter(key, value);
  }

  /** Chips for the applied search and filters (not the edits still open in the filter drawer). */
  protected readonly filterChips = computed<FilterChip[]>(() => {
    const request = this.query.request();
    const applied = (request.filters ?? {}) as Record<string, unknown>;
    const chips: FilterChip[] = [];
    if (request.search) chips.push({ key: 'search', name: 'Search', label: request.search });
    for (const f of this.filters()) {
      const value = applied[f.key];
      if (value === null || value === undefined || value === '') continue;
      const label = f.options.find((o) => o.value === value)?.label ?? String(value);
      chips.push({ key: f.key, name: f.label, label });
    }
    const df = this.config().dateFilter;
    for (const [key, name] of df
      ? [
          [df.fromKey, df.fromLabel],
          [df.toKey, df.toLabel],
        ]
      : []) {
      const value = applied[key];
      if (value) chips.push({ key, name, label: String(value) });
    }
    return chips;
  });

  protected removeChip(key: string): void {
    if (key === 'search') this.query.setSearch('');
    else this.query.setFilter(key, null);
  }

  protected onAction(event: TableActionEvent<T>): void {
    const { action, row } = event;
    switch (action) {
      case 'view':
        this.openDetails(row);
        break;
      case 'edit':
        this.openForm(row);
        break;
      case 'activate':
        this.setStatus(row, 'Active');
        break;
      case 'deactivate':
        this.setStatus(row, 'Inactive');
        break;
      case 'delete':
        this.delete(row);
        break;
      default:
        if (action.startsWith('extra:')) {
          this.runExtra(action.slice('extra:'.length), row);
        }
    }
  }

  /** Runs a configured custom action (optionally after a confirmation). */
  private runExtra(id: string, row: T): void {
    const action = this.config().extraActions?.find((a) => a.id === id);
    if (!action) {
      return;
    }
    const execute = (input = '') =>
      action.run(row, input).subscribe({
        next: (result) => {
          if (!action.silent) {
            this.toast.success(action.successMessage(row, result));
            this.refresh();
          }
        },
        error: (error: unknown) => this.toast.error(error),
      });
    if (action.prompt) {
      this.confirm
        .prompt({
          title: action.prompt.title,
          message: action.prompt.message?.(row),
          label: action.prompt.label,
          required: action.prompt.required,
          confirmText: action.prompt.confirmText,
          destructive: action.destructive,
          maxLength: action.prompt.maxLength,
          secret: action.prompt.secret,
        })
        .pipe(filter((text): text is string => text !== null))
        .subscribe((text) => execute(text));
      return;
    }
    if (!action.confirm) {
      execute();
      return;
    }
    this.confirm
      .confirm({
        title: action.confirm.title,
        message: action.confirm.message(row),
        confirmText: action.confirm.confirmText,
        destructive: action.destructive,
      })
      .pipe(filter(Boolean))
      .subscribe(() => execute());
  }

  /** Current value of a date filter input ('' when unset). */
  protected dateValue(key: string): string {
    return String(this.query.filters()[key] ?? '');
  }

  protected setDateFilter(key: string, value: string): void {
    this.query.setFilter(key, value || null);
  }

  /** Applies the toolbar's From – To field (both ends at once, one search). */
  protected setDateRange(df: DateRangeFilterConfig, range: DateRange): void {
    this.query.filters.update((current) => ({
      ...current,
      [df.fromKey]: range.from || null,
      [df.toKey]: range.to || null,
    }));
    this.query.pageIndex.set(0);
  }

  /** Filters handed to the Excel export (the list's applied filters plus the locked ones). */
  protected readonly excelFilters = computed<Record<string, unknown>>(() => ({
    ...this.query.filters(),
    ...this.config().lockedFilters,
  }));

  /** Short texts describing the applied filters for the export dialog. */
  protected readonly excelSummary = computed(() => {
    const cfg = this.config();
    const active = this.query.filters();
    const summary = this.filters().flatMap((f) => {
      const value = active[f.key];
      if (value === null || value === undefined || value === '') return [];
      const label = f.options.find((o) => o.value === value)?.label ?? String(value);
      return [`${f.label}: ${label}`];
    });
    const df = cfg.dateFilter;
    if (df && this.dateValue(df.fromKey))
      summary.push(`${df.fromLabel}: ${this.dateValue(df.fromKey)}`);
    if (df && this.dateValue(df.toKey)) summary.push(`${df.toLabel}: ${this.dateValue(df.toKey)}`);
    return summary;
  });

  protected openForm(row?: T): void {
    const cfg = this.config();
    const isEdit = !!row;
    if (row && cfg.editRoute) {
      this.router.navigate(cfg.editRoute(row));
      return;
    }
    if (!row && cfg.createRoute) {
      this.router.navigate(cfg.createRoute);
      return;
    }
    const data: EntityFormDialogData<T> = {
      title: isEdit
        ? `Edit ${cfg.entityLabel.toLowerCase()}`
        : `Add ${cfg.entityLabel.toLowerCase()}`,
      fields: cfg.fields.filter((f) => !f.detailsOnly && !(isEdit && f.createOnly)),
      groupValidators: cfg.groupValidators,
      value: row ? (row as unknown as FormValues) : cfg.newItem(),
      id: row?.id ?? null,
      submitLabel: isEdit ? 'Save changes' : `Create ${cfg.entityLabel.toLowerCase()}`,
      notice: cfg.formNotice?.(row ? (row as unknown as FormValues) : null) ?? null,
      helpIntro: cfg.formHelp ?? null,
      helpIntroMy: cfg.formHelpMy ?? null,
      save: (formValues) => {
        const values = { ...formValues, ...cfg.fixedValues };
        return row
          ? cfg.service.update(row.id, values as UpdateModel<T>)
          : cfg.service.create(values as unknown as CreateModel<T>);
      },
    };
    this.dialog
      .open<EntityFormDialogComponent, EntityFormDialogData<T>, T>(EntityFormDialogComponent, {
        data,
        width: '760px',
        maxWidth: '96vw',
        disableClose: true,
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((saved): saved is T => !!saved))
      .subscribe((saved) => {
        this.toast.success(
          `${cfg.entityLabel} "${cfg.nameOf(saved)}" ${isEdit ? 'updated' : 'created'} successfully.`,
        );
        this.refresh();
      });
  }

  protected openDetails(row: T): void {
    const cfg = this.config();
    if (cfg.detailsRoute) {
      this.router.navigate(cfg.detailsRoute(row));
      return;
    }
    this.dialog
      .open<EntityDetailsDialogComponent, EntityDetailsDialogData, string>(
        EntityDetailsDialogComponent,
        {
          data: {
            title: cfg.nameOf(row),
            subtitle: `${cfg.entityLabel} details`,
            fields: cfg.fields.filter((f) => !f.createOnly && !f.formOnly),
            row: row as unknown as FormValues,
            id: row.id,
            readonly: !this.canEditRow(row),
            helpIntro: cfg.formHelp ?? null,
            helpIntroMy: cfg.formHelpMy ?? null,
          },
          width: '640px',
          maxWidth: '96vw',
        },
      )
      .afterClosed()
      .pipe(filter((result) => result === 'edit'))
      .subscribe(() => this.openForm(row));
  }

  private setStatus(row: T, status: 'Active' | 'Inactive'): void {
    const cfg = this.config();
    cfg.service.update(row.id, { status } as unknown as UpdateModel<T>).subscribe({
      next: () => {
        this.toast.success(
          `${cfg.entityLabel} "${cfg.nameOf(row)}" ${status === 'Active' ? 'activated' : 'deactivated'}.`,
        );
        this.refresh();
      },
      error: (error: unknown) => this.toast.error(error),
    });
  }

  private delete(row: T): void {
    const cfg = this.config();
    this.confirm
      .confirmDelete(cfg.entityLabel, cfg.nameOf(row))
      .pipe(filter(Boolean))
      .subscribe(() =>
        cfg.service.delete(row.id).subscribe({
          next: () => {
            this.toast.success(`${cfg.entityLabel} "${cfg.nameOf(row)}" deleted.`);
            this.refresh();
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }

  /** The Refresh button: reads the list and the counts again, keeping search, filters and page. */
  protected reloadData(): void {
    this.page.reload();
    this.overallCounts.reload();
  }

  protected refresh(): void {
    this.page.reload();
    this.clearSelection();
    this.countsVersion.update((v) => v + 1);
    this.changed.emit();
  }

  private statusOf(row: T): string | undefined {
    return (row as Row).status;
  }
}
