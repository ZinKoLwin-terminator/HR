import { Component, computed, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { Payslip } from '../../../core/models/payroll.models';
import { amount } from '../employee-salaries/employee-salary-utils';
import {
  GridColumn,
  GridRow,
  payslipGridColumns,
  payslipGridRows,
  payslipGridTotals,
  sortGridRows,
} from './payslip-grid';

/**
 * The payslips of a period as one wide sheet (like the payroll spreadsheet): one column per earning
 * and deduction, the header and the first columns stay in view, a totals row at the bottom. Click a
 * header to sort, a row to open the payslip.
 */
@Component({
  selector: 'app-payslip-grid',
  imports: [MatIconModule],
  template: `
    <div class="grid-scroll" tabindex="0" role="region" [attr.aria-label]="caption()">
      <table class="grid">
        <caption class="cdk-visually-hidden">
          {{
            caption()
          }}
        </caption>
        <thead>
          <tr>
            @for (c of columns(); track c.key; let i = $index) {
              <th
                scope="col"
                [class]="'k-' + c.kind"
                [class.sticky]="c.sticky"
                [style.left.px]="c.sticky ? stickyLeft(i) : null"
                [attr.aria-sort]="
                  sortKey() === c.key ? (sortDir() === 'asc' ? 'ascending' : 'descending') : null
                "
              >
                <button type="button" class="sort" (click)="sortBy(c)">
                  <span>{{ c.header }}</span>
                  <mat-icon aria-hidden="true">{{
                    sortKey() === c.key
                      ? sortDir() === 'asc'
                        ? 'arrow_upward'
                        : 'arrow_downward'
                      : 'unfold_more'
                  }}</mat-icon>
                </button>
              </th>
            }
          </tr>
        </thead>
        <tbody>
          @for (r of sorted(); track r.payslip.id) {
            <tr
              tabindex="0"
              [attr.aria-label]="'Open the payslip of ' + r.payslip.employeeName"
              (click)="open.emit(r.payslip)"
              (keydown.enter)="open.emit(r.payslip)"
            >
              @for (c of columns(); track c.key; let i = $index) {
                <td
                  [class]="'k-' + c.kind"
                  [class.sticky]="c.sticky"
                  [style.left.px]="c.sticky ? stickyLeft(i) : null"
                >
                  {{ cell(r, c) }}
                </td>
              }
            </tr>
          }
        </tbody>
        <tfoot>
          <tr>
            @for (c of columns(); track c.key; let i = $index) {
              <td
                [class]="'k-' + c.kind"
                [class.sticky]="c.sticky"
                [style.left.px]="c.sticky ? stickyLeft(i) : null"
              >
                @if (c.key === 'name') {
                  Total ({{ rows().length }})
                } @else if (totals()[c.key] !== undefined) {
                  {{ money(totals()[c.key]) }}
                }
              </td>
            }
          </tr>
        </tfoot>
      </table>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .grid-scroll {
      overflow: auto;
      max-height: calc(100vh - 262px);
      min-height: 320px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 10px;
    }
    .grid {
      border-collapse: separate;
      border-spacing: 0;
      width: max-content;
      min-width: 100%;
      font: var(--mat-sys-body-small);
      font-size: 12.5px;
    }
    th,
    td {
      padding: 6px 10px;
      border-right: 1px solid var(--mat-sys-outline-variant);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-lowest, #fff);
      white-space: nowrap;
    }
    thead th {
      position: sticky;
      top: 0;
      z-index: 2;
      padding: 0;
      vertical-align: bottom;
      background: var(--mat-sys-surface-container);
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface);
    }
    thead th.sticky {
      z-index: 4;
    }
    .sort {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 4px;
      width: 100%;
      min-height: 44px;
      padding: 6px 8px 6px 10px;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      white-space: normal;
      cursor: pointer;

      span {
        max-width: 120px;
      }
      mat-icon {
        flex: none;
        font-size: 16px;
        width: 16px;
        height: 16px;
        opacity: 0.55;
      }
      &:hover mat-icon {
        opacity: 1;
      }
    }
    th.sticky:nth-child(1),
    td.sticky:nth-child(1) {
      min-width: 52px;
      max-width: 52px;
      box-sizing: border-box;
      text-align: right;
    }
    th.sticky:nth-child(2),
    td.sticky:nth-child(2) {
      min-width: 92px;
      max-width: 92px;
      box-sizing: border-box;
    }
    th[aria-sort] .sort mat-icon {
      opacity: 1;
      color: var(--mat-sys-primary);
    }
    .sticky {
      position: sticky;
      z-index: 1;
    }
    td.sticky {
      background: var(--mat-sys-surface-container-lowest, #fff);
    }
    th.sticky:nth-child(3),
    td.sticky:nth-child(3) {
      box-shadow: 2px 0 0 var(--mat-sys-outline-variant);
    }
    .k-money,
    .k-days,
    .k-earning,
    .k-deduction,
    .k-total {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    thead .k-money .sort,
    thead .k-days .sort,
    thead .k-earning .sort,
    thead .k-deduction .sort,
    thead .k-total .sort {
      text-align: right;
    }
    thead .k-earning {
      background: color-mix(in srgb, var(--mat-sys-primary) 10%, var(--mat-sys-surface-container));
    }
    thead .k-deduction {
      background: color-mix(in srgb, var(--mat-sys-error) 10%, var(--mat-sys-surface-container));
    }
    td.k-deduction {
      color: var(--mat-sys-error);
    }
    .k-total {
      font-weight: 600;
    }
    tbody tr {
      cursor: pointer;
    }
    tbody tr:nth-child(even) td {
      background: var(--mat-sys-surface-container-low);
    }
    tbody tr:hover td,
    tbody tr:focus-visible td {
      background: color-mix(in srgb, var(--mat-sys-primary) 8%, var(--mat-sys-surface));
    }
    tbody tr:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    tfoot td {
      position: sticky;
      bottom: 0;
      z-index: 2;
      background: var(--mat-sys-surface-container-high);
      font-weight: 700;
    }
    tfoot td.sticky {
      z-index: 4;
      background: var(--mat-sys-surface-container-high);
    }
  `,
})
export class PayslipGridComponent {
  readonly payslips = input.required<readonly Payslip[]>();
  readonly caption = input('Payslips');
  readonly open = output<Payslip>();

  protected readonly columns = computed(() => payslipGridColumns(this.payslips()));
  protected readonly rows = computed(() => payslipGridRows(this.payslips(), this.columns()));
  protected readonly totals = computed(() => payslipGridTotals(this.rows(), this.columns()));
  protected readonly sortKey = signal<string | null>(null);
  protected readonly sortDir = signal<'asc' | 'desc'>('asc');
  protected readonly sorted = computed(() => {
    const key = this.sortKey();
    return key ? sortGridRows(this.rows(), key, this.sortDir()) : this.rows();
  });

  /** Widths of the columns kept in view: No., ID, Name. */
  private static readonly STICKY_WIDTHS = [52, 92];

  protected stickyLeft(index: number): number {
    return PayslipGridComponent.STICKY_WIDTHS.slice(0, index).reduce((s, w) => s + w, 0);
  }

  protected sortBy(c: GridColumn): void {
    if (this.sortKey() === c.key) {
      this.sortDir.update((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      this.sortKey.set(c.key);
      this.sortDir.set(c.kind === 'text' ? 'asc' : 'desc');
    }
  }

  protected cell(r: GridRow, c: GridColumn): string {
    const v = r.values[c.key];
    if (c.kind === 'text') return String(v ?? '');
    if (c.key === 'days') return `${r.payslip.daysEmployed}/${r.payslip.periodDays}`;
    const n = Number(v ?? 0);
    if (c.kind === 'days') return n ? String(n) : '-';
    return this.money(n);
  }

  protected money(n: number): string {
    return n ? amount(Math.round(n)) : '-';
  }
}
