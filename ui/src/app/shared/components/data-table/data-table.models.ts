/**
 * `code`: a short identifier shown as a monospace tag. `tile`: a short identifier shown in a
 * tinted square (e.g. a grade code "G1").
 */
export type ColumnType = 'text' | 'number' | 'date' | 'currency' | 'status' | 'code' | 'tile';

export interface TableColumn<T> {
  /** Unique id; also the sort key sent in `SortState.active`. */
  key: string;
  header: string;
  type?: ColumnType;
  sortable?: boolean;
  /** Value accessor; defaults to `row[key]`. */
  value?: (row: T) => string | number | null | undefined;
  align?: 'start' | 'end';
  /** Hide on narrow screens to keep tables usable on tablet/mobile. */
  hideBelow?: 'sm' | 'md' | 'lg';
  /** Keep the value on one line (short values such as dates and types). */
  nowrap?: boolean;
  width?: string;
  /** Muted second line under the value (e.g. the legal name under a company name). */
  subtitle?: (row: T) => string | null | undefined;
  /** Short text (initials) shown in a tinted tile before the value. */
  badge?: (row: T) => string;
  /** Cuts the subtitle to one line with an ellipsis (long descriptions); hover shows it all. */
  clipSubtitle?: boolean;
  /**
   * A range drawn as a bar under the value (e.g. a salary band). The bars of a column share one
   * scale: the largest end on the page.
   */
  band?: (row: T) => readonly [from: number, to: number] | null;
}

export interface TableAction<T> {
  id: string;
  label: string;
  icon: string;
  destructive?: boolean;
  visible?: (row: T) => boolean;
}

export interface TableActionEvent<T> {
  action: string;
  row: T;
}
