import { Component, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import {
  CreateModel,
  PagedResult,
  PageRequest,
  UpdateModel,
} from '../../../core/models/common.models';
import { FineType } from '../../../core/models/fine.models';
import { CrudDataService } from '../../../core/services/data/crud-data.service';
import { FineTypeDataService } from '../../../core/services/data/fine-data.services';
import { CrudPageComponent } from '../../../shared/components/crud/crud-page.component';
import { CrudPageConfig, FormValues } from '../../../shared/components/crud/crud.models';
import { STATUS_OPTIONS } from '../../organization/organization-lookups';

const blank = (value: unknown) => value === null || value === undefined || value === '';

/** A fine type as the generic form edits it: its select cannot hold a boolean. */
interface FineTypeRow extends FineType {
  aboveLimit: 'drop' | 'carry';
}

const toRow = (t: FineType): FineTypeRow => ({ ...t, aboveLimit: t.carryOver ? 'carry' : 'drop' });

/** The form's values as a fine type: blank numbers and dates are null. */
function fromRow<M extends Partial<FineTypeRow>>(values: M): Omit<M, 'aboveLimit'> {
  const { aboveLimit, ...rest } = values;
  return {
    ...rest,
    carryOver: aboveLimit === 'carry',
    defaultAmount: blank(values.defaultAmount) ? null : Number(values.defaultAmount),
    approvalReference: values.approvalReference ?? '',
    approvalDate: values.approvalDate || null,
  };
}

class FineTypeRows extends CrudDataService<FineTypeRow> {
  constructor(private readonly api: FineTypeDataService) {
    super();
  }

  getAll(): Observable<FineTypeRow[]> {
    return this.api.getAll().pipe(map((items) => items.map(toRow)));
  }

  getById(id: number): Observable<FineTypeRow> {
    return this.api.getById(id).pipe(map(toRow));
  }

  query(request: PageRequest): Observable<PagedResult<FineTypeRow>> {
    return this.api.query(request).pipe(map((page) => ({ ...page, items: page.items.map(toRow) })));
  }

  create(model: CreateModel<FineTypeRow>): Observable<FineTypeRow> {
    return this.api.create(fromRow(model) as CreateModel<FineType>).pipe(map(toRow));
  }

  update(id: number, changes: UpdateModel<FineTypeRow>): Observable<FineTypeRow> {
    // A status change sends the status alone.
    const body = 'aboveLimit' in changes ? fromRow(changes) : changes;
    return this.api.update(id, body as UpdateModel<FineType>).pipe(map(toRow));
  }

  delete(id: number): Observable<void> {
    return this.api.delete(id);
  }
}

/** Kinds of fines. Payroll deducts a type only once it carries the labour department's approval. */
@Component({
  selector: 'app-fine-types-page',
  imports: [CrudPageComponent],
  template: `<app-crud-page [config]="config" />`,
})
export class FineTypesPageComponent {
  protected readonly config: CrudPageConfig<FineTypeRow> = {
    title: 'Fine types',
    description:
      'Kinds of fines. A type is deducted only once it has an approval number. Sample rules: get legal advice before deducting from wages.',
    entityLabel: 'Fine type',
    workspace: {
      plural: 'fine types',
      hints: { total: 'All fine types', active: 'Can be issued', inactive: 'No longer issued' },
    },
    service: new FineTypeRows(inject(FineTypeDataService)),
    searchLabel: 'Search fine types',
    defaultSort: { active: 'name', direction: 'asc' },
    // The workspace adds a Status filter under "More filters".
    nameOf: (t) => t.name,
    canDelete: (t) => t.kind === 'Manual',
    // The module has no Delete permission: deleting needs Edit.
    permissionKeys: { Delete: 'fines:Edit' },
    columns: [
      { key: 'code', header: 'Code', sortable: true },
      { key: 'name', header: 'Fine', sortable: true },
      { key: 'kind', header: 'Kind', hideBelow: 'sm' },
      {
        key: 'defaultAmount',
        header: 'Default amount',
        align: 'end',
        hideBelow: 'md',
        value: (t) => (t.defaultAmount === null ? '—' : t.defaultAmount.toLocaleString('en-US')),
      },
      {
        key: 'carryOver',
        header: 'Above the limit',
        hideBelow: 'md',
        value: (t) => (t.carryOver ? 'Carried over' : 'Dropped'),
      },
      {
        key: 'approvalReference',
        header: 'Approval',
        value: (t) => t.approvalReference || 'Missing: not deducted',
      },
      { key: 'status', header: 'Status', type: 'status', sortable: true },
    ],
    newItem: () => ({ status: 'Active', aboveLimit: 'drop', defaultAmount: null }),
    fields: [
      {
        key: 'code',
        label: 'Code',
        type: 'text',
        required: true,
        maxLength: 14,
        pattern: 'code',
        hint: 'Shown on payslips as FINE-…',
      },
      { key: 'name', label: 'Fine name', type: 'text', required: true, maxLength: 60 },
      {
        key: 'defaultAmount',
        label: 'Default amount',
        type: 'number',
        min: 0.01,
        hint: 'What a new fine starts with (optional)',
      },
      {
        key: 'aboveLimit',
        label: 'Above the monthly limit',
        type: 'select',
        required: true,
        options: () => [
          { value: 'drop', label: 'Drop the rest' },
          { value: 'carry', label: 'Carry over to later months' },
        ],
        hintFor: (v: FormValues) =>
          v['aboveLimit'] === 'carry'
            ? 'What is over the limit is deducted in later months'
            : 'What is over the limit is never deducted',
      },
      {
        key: 'approvalReference',
        label: 'Approval number',
        type: 'text',
        maxLength: 60,
        hint: 'Labour department permission. Without it nothing is deducted',
        rule: (v: FormValues) =>
          blank(v['approvalReference']) && !blank(v['approvalDate'])
            ? 'Enter the approval number as well.'
            : null,
      },
      {
        key: 'approvalDate',
        label: 'Approval date',
        type: 'date',
        notInFuture: true,
        rule: (v: FormValues) =>
          !blank(v['approvalReference']) && blank(v['approvalDate'])
            ? 'Enter the approval date as well.'
            : null,
      },
      {
        key: 'status',
        label: 'Status',
        type: 'select',
        required: true,
        options: () => STATUS_OPTIONS,
      },
      {
        key: 'description',
        label: 'Description',
        type: 'textarea',
        maxLength: 250,
        fullWidth: true,
      },
    ],
  };
}
