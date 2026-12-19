import { Component, computed, input } from '@angular/core';
import { categoryInitials, categoryTone } from './kpi-category-view';

/** The two-letter category icon. Its colour comes from the code (see `categoryTone`). */
@Component({
  selector: 'app-kpi-category-icon',
  template: `<span class="icon" [attr.data-tone]="tone()" aria-hidden="true">{{
    initials()
  }}</span>`,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
    .icon {
      display: inline-grid;
      place-items: center;
      width: var(--icon-size, 36px);
      height: var(--icon-size, 36px);
      border-radius: 10px;
      font-size: calc(var(--icon-size, 36px) * 0.36);
      font-weight: 700;
      letter-spacing: 0.02em;
      user-select: none;
      color: light-dark(var(--fg), color-mix(in srgb, var(--fg) 45%, #ffffff));
      background: light-dark(
        color-mix(in srgb, var(--fg) 12%, #ffffff),
        color-mix(in srgb, var(--fg) 28%, #0f1419)
      );
    }
    [data-tone='navy'] {
      --fg: var(--app-color-primary);
    }
    [data-tone='teal'] {
      --fg: var(--app-color-primary);
    }
    [data-tone='blue'] {
      --fg: #0369a1;
    }
    [data-tone='violet'] {
      --fg: #6d28d9;
    }
    [data-tone='amber'] {
      --fg: #b45309;
    }
    [data-tone='rose'] {
      --fg: #be185d;
    }
    [data-tone='green'] {
      --fg: #15803d;
    }
    [data-tone='slate'] {
      --fg: #475569;
    }
  `,
})
export class KpiCategoryIconComponent {
  readonly name = input.required<string>();
  readonly code = input.required<string>();
  protected readonly initials = computed(() => categoryInitials(this.name()));
  protected readonly tone = computed(() => categoryTone(this.code() || this.name()));
}
