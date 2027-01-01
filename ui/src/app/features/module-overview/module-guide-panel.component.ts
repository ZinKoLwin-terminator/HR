import { Component, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { Bilingual, ModuleGuide } from './module-guides';

type Lang = 'en' | 'my';

/**
 * A module's user guide, shown in the overview's menus area in English or Burmese. Each step
 * links to the page where it happens (only when the user may open that page).
 */
@Component({
  selector: 'app-module-guide-panel',
  imports: [MatButtonModule, MatIconModule, RouterLink],
  templateUrl: './module-guide-panel.component.html',
  styleUrl: './module-guide-panel.component.scss',
})
export class ModuleGuidePanelComponent {
  readonly guide = input.required<ModuleGuide>();
  readonly moduleLabel = input.required<string>();
  /** Routes of the pages the user may open; steps on other pages show no link. */
  readonly allowedRoutes = input<ReadonlySet<string | undefined>>(new Set());
  readonly closed = output<void>();

  protected readonly lang = signal<Lang>('my');

  protected text(value: Bilingual): string {
    return this.lang() === 'my' ? (value.my ?? value.en) : value.en;
  }

  protected canOpen(route: string | undefined): boolean {
    return !!route && this.allowedRoutes().has(route);
  }
}
