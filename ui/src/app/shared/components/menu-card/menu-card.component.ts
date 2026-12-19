import { Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';

export interface MenuCardItem {
  readonly label: string;
  readonly route: string;
  readonly icon: string;
  readonly description?: string;
}

/**
 * A compact titled card of menu links (module overview): one header line with an icon, the title
 * and a count, then one row per link (with its description in the detailed view). `total` makes the badge read "2 / 5" while a search hides some links.
 */
@Component({
  selector: 'app-menu-card',
  imports: [RouterLink, MatIconModule],
  host: { class: 'menu-card' },
  template: `
    <article class="tile">
      <h3 class="tile__heading">
        <span class="tile__badge" aria-hidden="true"
          ><mat-icon>{{ icon() }}</mat-icon></span
        >
        <span class="tile__title">{{ title() }}</span>
        <span class="tile__count" [attr.aria-label]="countLabel()">{{ countText() }}</span>
      </h3>
      <div class="tile__items">
        @for (item of items(); track item.route) {
          <a
            class="tile__item"
            [routerLink]="item.route"
            [attr.aria-label]="item.label"
            [title]="item.description ?? item.label"
          >
            <mat-icon class="tile__icon" aria-hidden="true">{{ item.icon }}</mat-icon>
            <span class="tile__text">
              {{ item.label }}
              @if (detailed() && item.description) {
                <small>{{ item.description }}</small>
              }
            </span>
            <mat-icon class="tile__go" aria-hidden="true">chevron_right</mat-icon>
          </a>
        }
      </div>
    </article>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    /* Compact card: one header line, then tight link rows. */
    .tile {
      padding: 12px 10px 8px;
      border: 1px solid var(--apex-line);
      border-radius: 12px;
      background: var(--apex-surface);
      box-shadow:
        0 1px 3px light-dark(#2d1d0414, #0004),
        0 6px 16px -6px light-dark(#3a24081f, #0006);
      transition:
        box-shadow 0.18s,
        border-color 0.18s,
        transform 0.18s;
    }
    .tile:is(:hover, :focus-within) {
      border-color: color-mix(in srgb, var(--apex-gold) 40%, var(--apex-line));
      box-shadow:
        0 2px 6px light-dark(#2d1d041a, #0005),
        0 14px 28px -10px light-dark(#4224083d, #0008);
      transform: translateY(-2px);
    }
    .tile__heading {
      display: flex;
      align-items: center;
      gap: 9px;
      margin: 0 0 6px;
      padding: 0 4px 8px;
      border-bottom: 1px solid var(--apex-line);
      font-size: 13.5px;
      font-weight: 700;
      letter-spacing: -0.1px;
      color: var(--apex-ink);
    }
    .tile__badge {
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      flex: none;
      border-radius: 8px;
      background: var(--apex-tint);
      color: var(--apex-card-gold);

      mat-icon {
        font-size: 17px;
        width: 17px;
        height: 17px;
      }
    }
    .tile__title {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .tile__count {
      flex: none;
      min-width: 22px;
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--apex-soft);
      color: var(--apex-muted);
      font-size: 11.5px;
      font-weight: 700;
      line-height: 16px;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
    .tile__items {
      display: grid;
    }
    .tile__item {
      display: flex;
      align-items: center;
      gap: 9px;
      min-height: 32px;
      padding: 5px 6px;
      border-radius: 7px;
      color: var(--apex-ink);
      font-size: 13px;
      font-weight: 500;
      line-height: 1.35;
      text-decoration: none;
      transition:
        background-color 0.14s,
        color 0.14s;

      &:hover,
      &:focus-visible {
        background: var(--apex-hover);
        color: var(--apex-active-ink);

        .tile__go {
          opacity: 1;
          transform: none;
        }
      }

      &:focus-visible {
        outline: 2px solid var(--apex-focus);
        outline-offset: -2px;
      }
    }
    .tile__icon {
      flex: none;
      font-size: 16px;
      width: 16px;
      height: 16px;
      color: var(--apex-card-gold);
    }
    .tile__text {
      display: grid;
      flex: 1;
      gap: 2px;
      min-width: 0;

      small {
        font-size: 11.5px;
        font-weight: 400;
        color: var(--apex-muted);
      }
    }
    .tile__go {
      flex: none;
      font-size: 17px;
      width: 17px;
      height: 17px;
      color: var(--apex-active);
      opacity: 0;
      transform: translateX(-4px);
      transition:
        opacity 0.14s,
        transform 0.14s;
    }
    @media (hover: none) {
      .tile__go {
        opacity: 0.5;
        transform: none;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .tile:is(:hover, :focus-within) {
        transform: none;
      }
      .tile,
      .tile__item,
      .tile__go {
        transition: none;
      }
    }
  `,
})
export class MenuCardComponent {
  readonly title = input.required<string>();
  readonly icon = input('apps');
  readonly items = input.required<readonly MenuCardItem[]>();
  /** All links of the card, before a search; defaults to the shown links. */
  readonly total = input<number | null>(null);
  /** Shows each link's description. */
  readonly detailed = input(false);

  protected readonly countText = computed(() => {
    const total = this.total() ?? this.items().length;
    const shown = this.items().length;
    return shown === total ? `${shown}` : `${shown} / ${total}`;
  });

  protected readonly countLabel = computed(() => {
    const total = this.total() ?? this.items().length;
    return `${this.items().length} of ${total} menu items`;
  });
}
