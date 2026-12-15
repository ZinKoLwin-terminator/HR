import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { KpiCategory, KpiTemplate } from '../../../core/models/kpi.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { KpiCategoryDataService } from '../../../core/services/data/kpi-data.services';
import {
  KpiCategoryFormData,
  KpiCategoryFormDialogComponent,
} from './kpi-category-form-dialog.component';
import {
  CATEGORY_TONES,
  categoryFormErrors,
  categoryInitials,
  categoryRows,
  categoryTone,
  codeFromName,
  matchesSearch,
} from './kpi-category-view';

const category = (id: number, code: string, name: string, status = 'Active'): KpiCategory =>
  ({ id, code, name, description: '', status }) as KpiCategory;

const kpi = (id: number, categoryId: number, weight: number, status = 'Active'): KpiTemplate =>
  ({
    id,
    categoryId,
    code: `K${id}`,
    name: `KPI ${id}`,
    defaultWeight: weight,
    status,
  }) as KpiTemplate;

describe('KPI category helpers', () => {
  it('makes two-letter initials from one or two words', () => {
    expect(categoryInitials('Attendance')).toBe('AT');
    expect(categoryInitials('Customer Satisfaction')).toBe('CS');
    expect(categoryInitials('  problem-solving ')).toBe('PS');
    expect(categoryInitials('')).toBe('?');
  });

  it('gives the same code the same tone', () => {
    expect(categoryTone('QUALITY')).toBe(categoryTone('quality'));
    expect(CATEGORY_TONES).toContain(categoryTone('SALES'));
  });

  it('makes a valid code from a name, cut at a whole word when too long', () => {
    expect(codeFromName('Problem Solving')).toBe('PROBLEM-SOLVING');
    expect(codeFromName(' Sales & Pipeline! ')).toBe('SALES-PIPELINE');
    expect(codeFromName('Customer Satisfaction')).toBe('CUSTOMER');
    expect(codeFromName('Supercalifragilisticexpialidocious')).toHaveLength(20);
    expect(codeFromName('')).toBe('');
  });

  it('counts KPIs per category and averages the active weights', () => {
    const rows = categoryRows(
      [category(2, 'Q', 'Quality'), category(1, 'A', 'Attendance')],
      [kpi(1, 2, 20), kpi(2, 2, 30), kpi(3, 2, 90, 'Inactive')],
    );
    expect(rows.map((r) => r.category.name)).toEqual(['Attendance', 'Quality']);
    expect(rows[0]).toMatchObject({ activeKpis: 0, averageWeight: null });
    expect(rows[1].kpis.length).toBe(3);
    expect(rows[1]).toMatchObject({ activeKpis: 2, averageWeight: 25 });
  });

  it('searches code and name', () => {
    const c = category(1, 'CUSTOMER-SAT', 'Customer Satisfaction');
    expect(matchesSearch(c, 'sat')).toBe(true);
    expect(matchesSearch(c, 'customer-s')).toBe(true);
    expect(matchesSearch(c, 'quality')).toBe(false);
    expect(matchesSearch(c, '  ')).toBe(true);
  });

  it('checks required fields, the code format and duplicates (any case)', () => {
    const others = [category(1, 'QUALITY', 'Quality')];
    expect(categoryFormErrors({ name: '', code: '', description: '' }, others)).toEqual({
      name: 'Enter a category name',
      code: 'Enter a code',
    });
    expect(
      categoryFormErrors({ name: 'quality', code: 'QUALITY', description: '' }, others),
    ).toEqual({
      name: 'A category with this name already exists',
      code: 'QUALITY is already used',
    });
    expect(
      categoryFormErrors({ name: 'Team', code: '-TEAM', description: '' }, others).code,
    ).toContain('Use letters, numbers and dashes');
    expect(
      categoryFormErrors({ name: 'Team', code: 'TEAM', description: 'x'.repeat(301) }, others),
    ).toEqual({
      description: 'Use at most 300 characters',
    });
  });
});

describe('KpiCategoryFormDialogComponent', () => {
  function setup(data: KpiCategoryFormData, service: Partial<KpiCategoryDataService> = {}) {
    const close = vi.fn();
    TestBed.configureTestingModule({
      imports: [KpiCategoryFormDialogComponent],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
        { provide: KpiCategoryDataService, useValue: service },
        { provide: ConfirmDialogService, useValue: { confirmDelete: () => of(true) } },
      ],
    });
    const fixture = TestBed.createComponent(KpiCategoryFormDialogComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const type = (id: string, value: string) => {
      const input = el.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const save = () => {
      el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      fixture.detectChanges();
    };
    return { fixture, el, type, save, close };
  }

  it('fills the code from the name, and shows no error before Save', () => {
    const { el, type } = setup({
      row: null,
      others: [category(1, 'QUALITY', 'Quality')],
      canDelete: false,
    });
    expect(el.textContent).not.toContain('Enter a');
    type('category-name', 'Quality');
    expect(el.querySelector<HTMLInputElement>('#category-code')!.value).toBe('QUALITY');
    expect(el.textContent).toContain('From name');
    expect(el.textContent).not.toContain('already exists');
  });

  it('shows the errors after Save and does not call the server', () => {
    const create = vi.fn();
    const { el, type, save } = setup(
      { row: null, others: [category(1, 'QUALITY', 'Quality')], canDelete: false },
      { create },
    );
    type('category-name', 'Quality');
    save();
    expect(el.textContent).toContain('A category with this name already exists');
    expect(el.textContent).toContain('QUALITY is already used');
    expect(el.textContent).toContain('2 fields need your attention');
    expect(create).not.toHaveBeenCalled();
  });

  it('keeps a typed code when the name changes', () => {
    const { el, type } = setup({ row: null, others: [], canDelete: false });
    type('category-code', 'tq');
    type('category-name', 'Team Quality');
    expect(el.querySelector<HTMLInputElement>('#category-code')!.value).toBe('TQ');
  });

  it('creates an active category with trimmed values', () => {
    const saved = category(9, 'TEAMWORK', 'Teamwork');
    const create = vi.fn(() => of(saved));
    const { type, save, close } = setup({ row: null, others: [], canDelete: false }, { create });
    type('category-name', ' Teamwork ');
    save();
    expect(create).toHaveBeenCalledWith({
      code: 'TEAMWORK',
      name: 'Teamwork',
      description: '',
      status: 'Active',
    });
    expect(close).toHaveBeenCalledWith({ action: 'saved', category: saved });
  });

  it('locks the code on edit and warns before deactivating a category with active KPIs', () => {
    const c = category(3, 'QUALITY', 'Quality');
    const { fixture, el } = setup({
      row: { category: c, kpis: [kpi(1, 3, 50)], activeKpis: 1, averageWeight: 50 },
      others: [],
      canDelete: true,
    });
    expect(el.querySelector<HTMLInputElement>('#category-code')!.disabled).toBe(true);
    el.querySelector<HTMLButtonElement>('mat-slide-toggle button')!.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('1 active KPI uses this category');
    expect(el.textContent).toContain('Delete');
  });

  it('shows a field error from the server on that field', () => {
    const create = vi.fn(() =>
      throwError(() => ({
        code: 'Conflict',
        message: 'KPI category code must be unique.',
        fieldErrors: { code: 'KPI category code must be unique.' },
      })),
    );
    const { el, type, save } = setup({ row: null, others: [], canDelete: false }, { create });
    type('category-name', 'Teamwork');
    save();
    expect(el.textContent).toContain('KPI category code must be unique.');
  });
});
