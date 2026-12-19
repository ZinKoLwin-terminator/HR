import { computed, signal } from '@angular/core';
import { PageEvent } from '@angular/material/paginator';
import { PageRequest, SortState } from '../../core/models/common.models';

/**
 * Holds filter edits back until they are applied: the filter drawer calls
 * `begin` when it opens, `commit` on Done and `rollback` when it is dismissed.
 */
export interface FilterStaging {
  begin(): void;
  commit(): void;
  rollback(): void;
}

export interface ListQueryOptions<TFilter extends object> {
  pageSize: number;
  sort?: SortState;
  filters?: Partial<TFilter>;
}

/**
 * Signal-based list state (paging, sorting, search, filters) producing a
 * {@link PageRequest}. Pair with `rxResource` to (re)load data reactively:
 *
 *   readonly query = new ListQuery<EmployeeFilter>({ pageSize: 10 });
 *   readonly page = rxResource({ params: () => this.query.request(), stream: ({ params }) => svc.query(params) });
 */
export class ListQuery<TFilter extends object> implements FilterStaging {
  readonly pageIndex = signal(0);
  readonly pageSize = signal(10);
  readonly sort = signal<SortState>({ active: '', direction: '' });
  readonly search = signal('');
  readonly filters = signal<Partial<TFilter>>({});

  /** The request as edited, including filter changes not applied yet (e.g. for a preview count). */
  readonly draftRequest = computed<PageRequest<TFilter>>(() => ({
    pageIndex: this.pageIndex(),
    pageSize: this.pageSize(),
    sort: this.sort(),
    search: this.search(),
    filters: this.filters(),
  }));

  /** The applied request, held while filters are being staged. */
  private readonly held = signal<PageRequest<TFilter> | null>(null);
  /** Whether filter edits are being staged (the filter drawer is open). */
  readonly staging = computed(() => this.held() !== null);

  /** The request to load data with; it does not change while filters are staged. */
  readonly request = computed<PageRequest<TFilter>>(() => this.held() ?? this.draftRequest(), {
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });

  constructor(private readonly initial: ListQueryOptions<TFilter>) {
    this.pageSize.set(initial.pageSize);
    this.reset();
  }

  setSearch(term: string): void {
    this.search.set(term);
    this.pageIndex.set(0);
  }

  setFilter<K extends keyof TFilter>(key: K, value: TFilter[K] | null): void {
    this.filters.update((current) => ({ ...current, [key]: value }));
    this.pageIndex.set(0);
  }

  setSort(sort: SortState): void {
    this.sort.set(sort);
    this.pageIndex.set(0);
  }

  onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  /** Number of non-empty filters (for "Clear filters" affordances). */
  readonly activeFilterCount = computed(
    () =>
      Object.values(this.filters()).filter((v) => v !== null && v !== undefined && v !== '')
        .length + (this.search() ? 1 : 0),
  );

  begin(): void {
    if (!this.held()) this.held.set(this.draftRequest());
  }

  commit(): void {
    this.held.set(null);
  }

  rollback(): void {
    const held = this.held();
    if (!held) return;
    this.search.set(held.search ?? '');
    this.filters.set(held.filters ?? {});
    this.sort.set(held.sort ?? { active: '', direction: '' });
    this.pageIndex.set(held.pageIndex);
    this.held.set(null);
  }

  reset(): void {
    this.search.set('');
    this.filters.set({ ...(this.initial.filters ?? {}) });
    this.sort.set(this.initial.sort ?? { active: '', direction: '' });
    this.pageIndex.set(0);
  }
}
