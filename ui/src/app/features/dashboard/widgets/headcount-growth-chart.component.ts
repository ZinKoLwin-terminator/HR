import { Component, computed, inject, input } from '@angular/core';
import type { Chart, ChartData, ChartOptions, Plugin } from 'chart.js';
import { BaseChartDirective } from 'ng2-charts';
import { HeadcountGrowthPoint } from '../../../core/models/dashboard.models';
import { ThemeService } from '../../../core/services/theme.service';
import {
  CHART_INK,
  SERIES_COLORS,
  axisStyle,
  baseChartOptions,
  crosshairPlugin,
} from '../../../shared/charts/chart-theme';
import { headcountAxis, headcountChange } from '../dashboard-utils';

function monthLabel(month: string, style: 'short' | 'long' = 'short'): string {
  return new Date(`${month}-01T00:00:00`).toLocaleDateString('en-US', {
    month: style,
    year: style === 'long' ? 'numeric' : undefined,
  });
}

/** Writes the value above the first and the last point, so the start and end read without hovering. */
function endLabelsPlugin(color: string): Plugin<'line'> {
  return {
    id: 'endLabels',
    afterDatasetsDraw(chart: Chart<'line'>) {
      const meta = chart.getDatasetMeta(0);
      const data = chart.data.datasets[0]?.data ?? [];
      if (!meta?.data.length) return;
      const ctx = chart.ctx;
      ctx.save();
      ctx.font = '600 11px Inter, system-ui, sans-serif';
      ctx.fillStyle = color;
      ctx.textBaseline = 'bottom';
      for (const index of [0, meta.data.length - 1]) {
        const point = meta.data[index];
        ctx.textAlign = index === 0 ? 'left' : 'right';
        ctx.fillText(String(data[index]), point.x + (index === 0 ? -6 : 6), point.y - 8);
      }
      ctx.restore();
    },
  };
}

/** Headcount at each month end. Joiners and exits are a different scale: tooltip and footer only. */
@Component({
  selector: 'app-headcount-growth-chart',
  imports: [BaseChartDirective],
  template: `
    <section class="card" aria-labelledby="headcount-heading">
      <div class="card__header">
        <div>
          <h2 id="headcount-heading">Headcount</h2>
          <p>At month end, last {{ points().length }} months</p>
        </div>
        @if (latest(); as l) {
          <div class="current">
            <span class="current__value">{{ l.headcount }}</span>
            <span class="current__change" [class.current__change--down]="change().net < 0"
              >{{ change().net >= 0 ? '+' : '−' }}{{ abs(change().net) }} in
              {{ points().length }} months</span
            >
          </div>
        }
      </div>
      <div class="chart">
        <canvas
          baseChart
          type="line"
          [data]="data()"
          [options]="options()"
          [plugins]="plugins()"
          role="img"
          [attr.aria-label]="summary()"
        ></canvas>
      </div>
      <p class="footer">
        <span
          ><strong class="up">+{{ change().joined }}</strong> joined</span
        >
        <span
          ><strong class="down">−{{ change().left }}</strong> left</span
        >
        <span class="muted"
          >Turnover {{ change().turnoverPercent }}% in {{ points().length }} months</span
        >
      </p>
      <table class="cdk-visually-hidden">
        <caption>
          Headcount by month
        </caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Headcount</th>
            <th scope="col">Joiners</th>
            <th scope="col">Exits</th>
          </tr>
        </thead>
        <tbody>
          @for (p of points(); track p.month) {
            <tr>
              <th scope="row">{{ label(p.month) }}</th>
              <td>{{ p.headcount }}</td>
              <td>{{ p.joiners }}</td>
              <td>{{ p.exits }}</td>
            </tr>
          }
        </tbody>
      </table>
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
    .current {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      flex: none;
    }
    .current__value {
      font-size: 24px;
      line-height: 1;
      font-weight: 700;
    }
    .current__change {
      margin-top: 4px;
      font: var(--mat-sys-label-medium);
      color: light-dark(#0f766e, #2dd4bf);
    }
    .current__change--down {
      color: var(--mat-sys-error);
    }
    .chart {
      position: relative;
      flex: 1;
      min-height: 220px;
    }
    .footer {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 18px;
      margin: 12px 0 0;
      padding-top: 12px;
      border-top: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-body-medium);
    }
    .up {
      color: light-dark(#0f766e, #2dd4bf);
    }
    .down {
      color: var(--mat-sys-error);
    }
  `,
})
export class HeadcountGrowthChartComponent {
  private readonly theme = inject(ThemeService);
  readonly points = input.required<HeadcountGrowthPoint[]>();

  protected readonly latest = computed(() => this.points().at(-1));
  protected readonly change = computed(() => headcountChange(this.points()));

  protected readonly plugins = computed<Plugin<'line'>[]>(() => [
    crosshairPlugin(this.theme.scheme()) as Plugin<'line'>,
    endLabelsPlugin(CHART_INK[this.theme.scheme()].text),
  ]);

  protected readonly data = computed<ChartData<'line'>>(() => {
    const scheme = this.theme.scheme();
    const color = SERIES_COLORS[scheme][0];
    const points = this.points();
    return {
      labels: points.map((p) => monthLabel(p.month)),
      datasets: [
        {
          label: 'Headcount',
          data: points.map((p) => p.headcount),
          borderColor: color,
          // Canvas has no color-mix: an 8-digit hex gives the light fill.
          backgroundColor: `${color}1a`,
          fill: 'start',
          borderWidth: 2,
          tension: 0,
          pointRadius: points.map((_, i) => (i === points.length - 1 ? 4 : 2)),
          pointBackgroundColor: color,
          pointHoverRadius: 5,
          pointHitRadius: 14,
          pointHoverBorderWidth: 2,
          pointHoverBorderColor: CHART_INK[scheme].surface,
        },
      ],
    };
  });

  protected readonly options = computed<ChartOptions<'line'>>(() => {
    const scheme = this.theme.scheme();
    const base = baseChartOptions(scheme) as ChartOptions<'line'>;
    const axis = axisStyle(scheme, true);
    const { min, max } = headcountAxis(this.points().map((p) => p.headcount));
    return {
      ...base,
      maintainAspectRatio: false,
      layout: { padding: { top: 18, left: 6, right: 10 } },
      scales: {
        x: { ...axisStyle(scheme, false) },
        // Hug the data (multiples of 5) so month-to-month moves are visible; the end labels give scale.
        y: { ...axis, min, max, ticks: { ...axis.ticks, precision: 0, stepSize: 5 } },
      },
      plugins: {
        ...base.plugins,
        legend: { display: false },
        tooltip: {
          ...base.plugins?.tooltip,
          callbacks: {
            title: (items) => monthLabel(this.points()[items[0].dataIndex].month, 'long'),
            label: (item) => ` Headcount: ${item.raw}`,
            afterBody: (items) => {
              const p = this.points()[items[0].dataIndex];
              return [`Joiners: ${p.joiners}`, `Exits: ${p.exits}`];
            },
          },
        },
      },
    };
  });

  protected label(month: string): string {
    return monthLabel(month, 'long');
  }

  protected abs(value: number): number {
    return Math.abs(value);
  }

  protected readonly summary = computed(() => {
    const points = this.points();
    const first = points[0];
    const last = points.at(-1);
    return first && last
      ? `Line chart of headcount from ${monthLabel(first.month, 'long')} (${first.headcount}) to ${monthLabel(last.month, 'long')} (${last.headcount}).`
      : 'No headcount data.';
  });
}
