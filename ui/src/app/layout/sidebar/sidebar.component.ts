import { Component, computed, inject, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { ModuleNavService } from '../../core/services/module-nav.service';

/**
 * The icon rail: one entry per module. A module's own pages are in the tab bar under the header,
 * so the rail never grows with them.
 */
@Component({
  selector: 'app-sidebar',
  imports: [RouterLink, MatIconModule, MatTooltipModule],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.scss',
})
export class SidebarComponent {
  protected readonly nav = inject(ModuleNavService);

  /** Emitted after a link is chosen (used to close the mobile drawer). */
  readonly navigated = output<void>();

  protected readonly main = computed(() => this.nav.modules().filter((m) => !m.pinned));
  protected readonly pinned = computed(() => this.nav.modules().filter((m) => m.pinned));
}
