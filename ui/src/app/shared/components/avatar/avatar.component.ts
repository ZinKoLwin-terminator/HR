import { Component, computed, input, signal } from '@angular/core';

const PALETTE = [
  '#3f6fd8',
  '#0f9d76',
  '#8a4fd1',
  '#c2408f',
  '#c77700',
  '#0277bd',
  '#5d7a1f',
  '#b4532a',
];

/**
 * Profile photo with an initials fallback (deterministic color per name). The initials also show
 * when the image fails to load.
 */
@Component({
  selector: 'app-avatar',
  template: `
    @if (showPhoto()) {
      <img
        [src]="photoUrl()"
        [class.rounded]="shape() === 'rounded'"
        [alt]="decorative() ? '' : name()"
        [style.width.px]="size()"
        [style.height.px]="size()"
        (error)="failedUrl.set(photoUrl())"
      />
    } @else {
      <span
        class="initials"
        [class.rounded]="shape() === 'rounded'"
        [style.width.px]="size()"
        [style.height.px]="size()"
        [style.font-size.px]="size() * 0.4"
        [style.background]="color()"
        [attr.role]="decorative() ? null : 'img'"
        [attr.aria-label]="decorative() ? null : name()"
        [attr.aria-hidden]="decorative() ? 'true' : null"
        >{{ initials() }}</span
      >
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
    img,
    .initials {
      border-radius: 50%;
      object-fit: cover;
    }
    .rounded {
      border-radius: 25%;
    }
    .initials {
      display: inline-grid;
      place-items: center;
      color: #fff;
      font-weight: 600;
      letter-spacing: 0.02em;
      user-select: none;
    }
  `,
})
export class AvatarComponent {
  readonly name = input.required<string>();
  readonly photoUrl = input<string | null>(null);
  readonly size = input(36);
  /** Circle (default) or rounded square (dense grids such as the work schedule). */
  readonly shape = input<'circle' | 'rounded'>('circle');
  /** Set when the name is already shown next to the avatar. */
  readonly decorative = input(true);

  /**
   * The photo URL that failed to load (gone, or not served to this user): the initials show instead
   * until another URL arrives.
   */
  protected readonly failedUrl = signal<string | null>(null);
  protected readonly showPhoto = computed(() => {
    const url = this.photoUrl();
    return !!url && url !== this.failedUrl();
  });

  protected readonly initials = computed(() =>
    this.name()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join(''),
  );

  protected readonly color = computed(() => {
    let hash = 0;
    for (const char of this.name()) {
      hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    }
    return PALETTE[hash % PALETTE.length];
  });
}
