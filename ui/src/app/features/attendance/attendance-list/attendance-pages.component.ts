import { Component, computed, inject, input } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AttendanceListComponent } from './attendance-list.component';

/** `/attendance/records`: every day record, by status. */
@Component({
  selector: 'app-attendance-records-page',
  imports: [AttendanceListComponent],
  template: `<app-attendance-list mode="all" />`,
})
export class AttendanceRecordsPageComponent {}

/**
 * `/attendance/exceptions`: late arrivals, or early departures with `?view=early` (so each view
 * can be linked to).
 */
@Component({
  selector: 'app-attendance-exceptions-page',
  imports: [AttendanceListComponent],
  template: `<app-attendance-list [mode]="mode()" (modeChange)="setView($event)" />`,
})
export class AttendanceExceptionsPageComponent {
  /** `?view=` query parameter: `early`, else late arrivals. */
  readonly view = input<string>();

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly mode = computed(() => (this.view() === 'early' ? 'early' : 'late'));

  protected setView(view: 'late' | 'early'): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view: view === 'early' ? 'early' : null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}
