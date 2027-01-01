import { Component, input, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/** The "User guide" tile under "Frequent tasks": shows or hides the guide in the menus area. */
@Component({
  selector: 'app-module-guide',
  imports: [MatIconModule],
  templateUrl: './module-guide.component.html',
  styleUrl: './module-guide.component.scss',
})
export class ModuleGuideComponent {
  readonly moduleLabel = input.required<string>();
  readonly stepCount = input.required<number>();
  readonly active = input(false);
  readonly toggled = output<void>();
}
