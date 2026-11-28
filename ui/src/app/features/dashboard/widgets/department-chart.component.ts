import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CountByLabel } from '../../../core/models/dashboard.models';

/** Current employees per department, largest first, as plain bars on one scale. */
@Component({
  selector: 'app-department-chart',
  imports: [RouterLink],
  template: `
    <section class="card" aria-labelledby="departments-heading">
      <div class="card__header">
        <div>
          <h2 id="departments-heading">Headcount by department</h2>
          <p>
            {{ total() }} employee{{ total() === 1 ? '' : 's' }},
            {{ departments().length }} department{{ departments().length === 1 ? '' : 's' }}
          </p>
        </div>
        <a routerLink="/employees/list" class="link-button">Employee list ›</a>
      </div>
      <ul class="bars">
        @for (d of departments(); track d.label) {
          <li class="bar">
            <span class="bar__label" [title]="d.label">{{ d.label }}</span>
            <span class="bar__track" aria-hidden="true">
              <span class="bar__fill" [style.width.%]="width(d.count)"></span>
            </span>
            <span class="bar__count num">{{ d.count }}</span>
          </li>
        } @empty {
          <li class="muted">No employees yet.</li>
        }
      </ul>
    </section>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .card {
      height: 100%;
      display: flex;
      flex-direction: column;
    }
    .bars {
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 8px;
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .bar {
      display: grid;
      grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) 28px;
      align-items: center;
      gap: 12px;
      font: var(--mat-sys-body-medium);
    }
    .bar__label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .bar__track {
      height: 10px;
      border-radius: 3px;
      background: var(--mat-sys-surface-container-high);
    }
    .bar__fill {
      display: block;
      height: 100%;
      min-width: 4px;
      border-radius: 3px;
      background: light-dark(var(--app-color-primary), var(--app-color-primary-lighter));
    }
    .bar__count {
      text-align: right;
      font-weight: 600;
    }
  `,
})
export class DepartmentChartComponent {
  readonly departments = input.required<CountByLabel[]>();

  protected readonly total = computed(() =>
    this.departments().reduce((sum, d) => sum + d.count, 0),
  );
  private readonly max = computed(() => Math.max(1, ...this.departments().map((d) => d.count)));

  protected width(count: number): number {
    return (count / this.max()) * 100;
  }
}
