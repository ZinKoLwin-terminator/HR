import { Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { AttentionItem } from '../dashboard-utils';

/** Everything waiting for the caller, each with the one action that clears it. */
@Component({
  selector: 'app-attention-card',
  imports: [MatIconModule, RouterLink],
  template: `
    <section class="card" aria-labelledby="attention-heading">
      <div class="card__header">
        <div>
          <h2 id="attention-heading">Needs your attention</h2>
          <p>
            @if (items().length) {
              {{ items().length }} thing{{ items().length === 1 ? '' : 's' }} to act on
            } @else {
              Nothing waiting
            }
          </p>
        </div>
      </div>
      <ul class="items">
        @for (item of items(); track item.key) {
          <li class="item">
            <span class="item__badge" [attr.data-tone]="item.tone" aria-hidden="true">
              @if (item.count !== null) {
                {{ item.count }}
              } @else {
                <mat-icon>{{ item.icon }}</mat-icon>
              }
            </span>
            <div class="item__text">
              <span class="item__title">
                @if (item.count !== null) {
                  <span class="cdk-visually-hidden">{{ item.count }} </span>
                }
                {{ item.title }}
              </span>
              <span
                class="item__detail"
                [class.item__detail--urgent]="item.urgent"
                [attr.data-tone]="item.tone"
                >{{ item.detail }}</span
              >
            </div>
            <a class="item__action" [routerLink]="item.route"
              >{{ item.action }}<span class="cdk-visually-hidden"> {{ item.title }}</span></a
            >
          </li>
        } @empty {
          <li class="done">
            <mat-icon aria-hidden="true">task_alt</mat-icon>
            <span>All caught up. Nothing needs you right now.</span>
          </li>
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
    .card__header {
      margin-bottom: 0;
    }
    .items {
      list-style: none;
      margin: 0 -22px;
      padding: 0;
      flex: 1;
      display: flex;
      flex-direction: column;
    }
    .item {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 12px 22px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .item:last-child {
      border-bottom: 0;
    }
    .item__badge {
      display: grid;
      place-items: center;
      flex: none;
      width: 36px;
      height: 36px;
      border-radius: 10px;
      font-size: 17px;
      font-weight: 600;
      background: var(--tone-bg);
      color: var(--tone-fg);
    }
    .item__badge mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .item__text {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .item__title {
      font: var(--mat-sys-title-small);
      font-weight: 600;
      color: var(--mat-sys-on-surface);
    }
    .item__detail {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .item__detail--urgent {
      color: var(--tone-strong);
    }
    .item__action {
      flex: none;
      padding: 6px 12px;
      border-radius: 8px;
      border: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-label-large);
      color: var(--app-color-primary);
      text-decoration: none;
      background: var(--app-card-bg);
    }
    .item__action:hover,
    .item__action:focus-visible {
      background: var(--mat-sys-surface-container-high);
    }
    .done {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 24px 22px;
      color: var(--mat-sys-on-surface-variant);
    }
    .done mat-icon {
      color: var(--app-color-success);
    }
    [data-tone='warning'] {
      --tone-bg: var(--app-warning-container);
      --tone-fg: var(--app-on-warning-container);
      --tone-strong: light-dark(#b45309, #ffb74d);
    }
    [data-tone='danger'] {
      --tone-bg: var(--mat-sys-error-container);
      --tone-fg: var(--mat-sys-on-error-container);
      --tone-strong: var(--mat-sys-error);
    }
    [data-tone='info'] {
      --tone-bg: light-dark(#dff1fb, #0c3347);
      --tone-fg: light-dark(#0b5f8a, #9fd8f5);
      --tone-strong: light-dark(#0b5f8a, #9fd8f5);
    }
    [data-tone='violet'] {
      --tone-bg: light-dark(#ece9fd, #2c2552);
      --tone-fg: light-dark(#5b3fd1, #c9bdff);
      --tone-strong: light-dark(#5b3fd1, #c9bdff);
    }
    [data-tone='neutral'] {
      --tone-bg: var(--mat-sys-surface-container-high);
      --tone-fg: var(--mat-sys-on-surface-variant);
      --tone-strong: var(--mat-sys-error);
    }
  `,
})
export class AttentionCardComponent {
  readonly items = input.required<AttentionItem[]>();
}
