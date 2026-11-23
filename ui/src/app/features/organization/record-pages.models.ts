import { ValidatorFn } from '@angular/forms';
import { Observable } from 'rxjs';
import { Entity, RecordStatus } from '../../core/models/common.models';
import { TableColumn } from '../../shared/components/data-table/data-table.models';
import { FieldConfig, FormValues } from '../../shared/components/crud/crud.models';

/**
 * Definitions behind the shared organization record pages (department, section, position):
 * a detail page (`RecordDetailPageBase`) and a full-page add/edit form (`RecordFormPageBase`).
 * Company and branch have their own richer pages with the same look.
 */

/** A record with an Active / Inactive status. */
export type StatusRecord = Entity & { status: RecordStatus };

/** One label/value pair in an Overview card. */
export interface RecordFact {
  label: string;
  /** Null shows a muted "Not set". */
  value: string | null;
  /** Router link for the value (e.g. the parent record). */
  link?: unknown[];
  /** Spans the whole card row. */
  span?: boolean;
}

export interface RecordCard {
  title: string;
  facts: RecordFact[];
}

/** The list of child records shown in the second tab (e.g. a department's sections). */
export interface RelatedList<R extends StatusRecord> {
  /** Plural title, e.g. "Sections". */
  title: string;
  /** Singular noun for counts, e.g. "section". */
  singular: string;
  icon: string;
  columns: TableColumn<R>[];
  /** Texts the tab's search box matches. */
  searchText: (row: R) => (string | null | undefined)[];
  rowLabel: (row: R) => string;
  /** The child's own page, opened by clicking its row. */
  rowLink?: (row: R) => unknown[];
  /** Link to the full list screen of the children. */
  manage: { label: string; route: unknown[] };
}

/** What the detail page shows of one record. */
export interface RecordDetailView<R extends StatusRecord> {
  name: string;
  code: string;
  /** Short text after the status (e.g. the parent's name). */
  tagline?: string | null;
  cards: RecordCard[];
  glance: { label: string; value: string }[];
  /** Status card text while active and while inactive. */
  statusText: { active: string; inactive: string };
  /** Labels of optional details still blank ("description", ...). */
  missing: string[];
  related?: RelatedList<R>;
}

/** Fixed facts about the record type, needed before anything is loaded. */
export interface RecordMeta {
  /** Singular label, e.g. "Department". */
  label: string;
  /** List route, e.g. "/organization/departments". */
  listRoute: string;
  /** Icon of the "not found" state. */
  icon: string;
}

export interface RecordFormSection {
  id: string;
  title: string;
  description: string;
  keys: readonly string[];
}

/** What the form page edits. */
export interface RecordFormView {
  /** Fields of the sections; status is a separate Active switch. */
  fields: FieldConfig[];
  sections: RecordFormSection[];
  /** Starting values of a new record. */
  newItem: FormValues;
  /** Key of the name field shown in the header ("name", or "title" for positions). */
  nameKey: string;
  /** Text under the Active switch. */
  inactiveText: string;
  /** Cross-field rules, e.g. maximum salary not below the minimum. */
  groupValidators?: ValidatorFn[];
}

/** Loads the children of a record for its second tab. */
export type RelatedLoader<R extends StatusRecord> = (id: number) => Observable<R[]>;
