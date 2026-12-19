import { Component, computed, inject, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { DashboardSummary } from '../../../core/models/dashboard.models';
import { ModuleNavService } from '../../../core/services/module-nav.service';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';

interface ModuleCard {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  readonly route: string;
  readonly pageCount: number;
  readonly headline: string;
  readonly detail: string;
  /** Headline shown in the money colour (payroll). */
  readonly money: boolean;
}

/** One card per module the user may open, each with its live figure from the summary. */
@Component({
  selector: 'app-modules-grid',
  imports: [MatIconModule, RouterLink],
  providers: [MoneyPipe],
  template: `
    @if (cards().length) {
      <section aria-labelledby="modules-heading">
        <div class="head">
          <h2 id="modules-heading">Modules</h2>
          <span class="hint"
            >Each module opens on its own overview page; its pages are in the menu on the left</span
          >
        </div>
        <ul class="grid">
          @for (c of cards(); track c.id) {
            <li>
              <a class="card" [routerLink]="c.route">
                <span class="card__top">
                  <span class="card__icon" aria-hidden="true"
                    ><mat-icon>{{ c.icon }}</mat-icon></span
                  >
                  <span class="card__count"
                    >{{ c.pageCount }} page{{ c.pageCount === 1 ? '' : 's' }}</span
                  >
                </span>
                <span class="card__name">{{ c.label }}</span>
                <span class="card__headline" [class.card__headline--money]="c.money">{{
                  c.headline
                }}</span>
                <span class="card__detail">{{ c.detail }}</span>
              </a>
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 4px 16px;
      margin-bottom: 12px;
    }
    h2 {
      margin: 0;
      font-size: 20px;
      font-weight: 700;
    }
    .hint {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
      gap: 16px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .card {
      display: flex;
      flex-direction: column;
      height: 100%;
      box-sizing: border-box;
      padding: 18px 20px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-lg);
      background: var(--mat-sys-surface);
      box-shadow: var(--app-shadow-sm);
      color: inherit;
      text-decoration: none;
      transition:
        border-color var(--app-transition),
        box-shadow var(--app-transition);
    }
    .card:hover {
      border-color: color-mix(in srgb, var(--mat-sys-primary) 40%, transparent);
      box-shadow: var(--app-shadow-md);
    }
    .card:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .card__top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      margin-bottom: 14px;
    }
    .card__icon {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border-radius: 11px;
      background: color-mix(in srgb, var(--mat-sys-primary) 9%, transparent);
      color: var(--app-color-primary);
    }
    .card__count {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .card__name {
      font-size: 18px;
      font-weight: 600;
    }
    .card__headline {
      margin-top: 4px;
      font: var(--mat-sys-title-medium);
      font-weight: 600;
    }
    .card__headline--money {
      color: light-dark(#0f766e, #5eead4);
    }
    .card__detail {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class ModulesGridComponent {
  private readonly nav = inject(ModuleNavService);
  private readonly money = inject(MoneyPipe);

  readonly summary = input.required<DashboardSummary>();

  protected readonly cards = computed<ModuleCard[]>(() => {
    const s = this.summary();
    const a = s.attendanceToday;
    const present = a.present + a.late + a.halfDay;
    return this.nav
      .modules()
      .filter((m) => m.id !== 'home')
      .map((m) => {
        const pageCount = m.pages.length + (m.hasOverview ? 1 : 0);
        let headline = m.summary;
        let detail = '';
        let money = false;
        switch (m.id) {
          case 'people':
            headline = `${s.headcount.total} employees`;
            detail = `${s.headcount.newThisMonth} joined in the last 30 days`;
            break;
          case 'organization':
            headline = 'Companies to sections';
            detail = `${s.departmentDistribution.length} departments · reporting structure`;
            break;
          case 'attendance':
            headline = `${present} of ${a.scheduled} present`;
            detail = `${a.late} late · ${a.absent} absent`;
            break;
          case 'leave':
            headline = `${a.onLeave} on leave`;
            detail = `${s.pendingLeaveApprovals} waiting for approval`;
            break;
          case 'payroll':
            if (s.payroll) {
              headline = this.money.transform(s.payroll.totalNet);
              detail = `${s.payroll.periodName} · ${s.payroll.status.toLowerCase()}`;
              money = true;
            } else {
              detail = 'No processed period yet';
            }
            break;
          case 'recruitment':
            if (s.recruitment) {
              headline = `${s.recruitment.openJobs} open jobs`;
              detail = `${s.recruitment.activeCandidates} candidates · ${s.recruitment.upcomingInterviews} interviews`;
            }
            break;
          default:
            detail = m.pages
              .slice(0, 3)
              .map((p) => p.label)
              .join(' · ');
        }
        return {
          id: m.id,
          label: m.label,
          icon: m.icon,
          route: m.entry,
          pageCount,
          headline,
          detail,
          money,
        };
      });
  });
}
