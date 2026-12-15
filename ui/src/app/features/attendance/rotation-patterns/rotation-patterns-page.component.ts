import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { catchError, filter, forkJoin, of } from 'rxjs';
import { RotationPattern, Shift } from '../../../core/models/attendance.models';
import {
  RotationPatternDataService,
  ShiftDataService,
} from '../../../core/services/data/attendance-data.services';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { PermissionService } from '../../../core/services/permission.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  RotationPatternDialogComponent,
  RotationPatternDialogData,
  RotationPatternDialogResult,
} from './rotation-pattern-dialog.component';
import { copyCode, copyName } from './rotation-pattern-utils';

type StatusFilter = 'all' | 'Active' | 'Inactive';

/**
 * Rotation patterns: repeating cycles of shifts and days off that Shift Assignment gives to
 * employees. Add, edit, copy, activate / deactivate and delete; the steps of a pattern in use are
 * fixed (copy it to change them) and such a pattern cannot be deleted (the server decides both).
 */
@Component({
  selector: 'app-rotation-patterns-page',
  imports: [
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
    EmptyStateComponent,
    PageHeaderComponent,
  ],
  templateUrl: './rotation-patterns-page.component.html',
  styleUrl: './rotation-patterns-page.component.scss',
})
export class RotationPatternsPageComponent {
  private readonly patternsApi = inject(RotationPatternDataService);
  private readonly shiftsApi = inject(ShiftDataService);
  private readonly permissions = inject(PermissionService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);

  // Same as shifts: changing setup needs attendance:Edit on the server. UX only; the server enforces.
  protected readonly canEdit = computed(() => this.permissions.can('attendance:Edit'));
  protected readonly canDelete = computed(() => this.permissions.can('attendance:Delete'));

  protected readonly search = signal('');
  protected readonly status = signal<StatusFilter>('all');
  protected readonly statusTabs: { value: StatusFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'Active', label: 'Active' },
    { value: 'Inactive', label: 'Inactive' },
  ];
  /** A save or status change is running (blocks double clicks). */
  protected readonly busy = signal(false);

  protected readonly data = rxResource({
    stream: () =>
      forkJoin({
        patterns: this.patternsApi.getAll(),
        // The names and colours of the steps; the list still works without them.
        shifts: this.shiftsApi.getAll().pipe(catchError(() => of([] as Shift[]))),
      }),
  });

  private readonly shifts = computed(() => safeValue(this.data)?.shifts ?? []);
  private readonly shiftById = computed(() => new Map(this.shifts().map((s) => [s.id, s])));

  protected readonly all = computed(() =>
    [...(safeValue(this.data)?.patterns ?? [])].sort((a, b) => a.code.localeCompare(b.code)),
  );

  protected readonly rows = computed(() => {
    const term = this.search().trim().toLowerCase();
    const status = this.status();
    return this.all().filter(
      (p) =>
        (status === 'all' || p.status === status) &&
        (!term || p.code.toLowerCase().includes(term) || p.name.toLowerCase().includes(term)),
    );
  });

  protected readonly errorText = computed(() =>
    this.data.error() ? errorMessage(this.data.error()) : '',
  );

  // ---- Template helpers ---------------------------------------------------------

  /** The steps as coloured chips: shift code (or Off) and days. */
  protected chips(pattern: RotationPattern) {
    return [...pattern.steps]
      .sort((a, b) => a.sequence - b.sequence)
      .map((s) => {
        const shift = s.shiftId === null ? null : this.shiftById().get(s.shiftId);
        return {
          sequence: s.sequence,
          label: s.shiftId === null ? 'Off' : (shift?.code ?? `#${s.shiftId}`),
          title: s.shiftId === null ? 'Day off' : (shift?.name ?? `Shift #${s.shiftId}`),
          days: s.days,
          color: s.shiftId === null ? null : (shift?.color ?? '#64748b'),
        };
      });
  }

  protected stepsText(pattern: RotationPattern): string {
    return this.chips(pattern)
      .map((c) => `${c.title} for ${c.days} day${c.days === 1 ? '' : 's'}`)
      .join(', then ');
  }

  // ---- Actions ------------------------------------------------------------------

  protected openForm(pattern: RotationPattern | null = null): void {
    this.open({ pattern, shifts: this.shifts() }, pattern ? 'updated' : 'created');
  }

  /** A new pattern prefilled from this one, with a free code (to change the steps of one in use). */
  protected copy(pattern: RotationPattern): void {
    const draft = {
      code: copyCode(
        pattern.code,
        this.all().map((p) => p.code),
      ),
      name: copyName(pattern.name),
      color: pattern.color,
      steps: pattern.steps.map((s) => ({ ...s })),
    };
    this.open({ pattern: null, draft, shifts: this.shifts() }, 'created');
  }

  protected setStatus(pattern: RotationPattern, status: RotationPattern['status']): void {
    if (this.busy() || pattern.status === status) return;
    this.busy.set(true);
    // A status-only change: the API's activate / deactivate command.
    this.patternsApi.update(pattern.id, { status }).subscribe({
      next: (saved) => {
        this.busy.set(false);
        this.toast.success(
          `Rotation pattern "${saved.name}" ${status === 'Active' ? 'activated' : 'deactivated'}.`,
        );
        this.data.reload();
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.toast.error(error);
      },
    });
  }

  protected remove(pattern: RotationPattern): void {
    this.confirm
      .confirmDelete('Rotation pattern', `${pattern.code} · ${pattern.name}`)
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.patternsApi.delete(pattern.id).subscribe({
          next: () => {
            this.toast.success(`Rotation pattern "${pattern.name}" deleted.`);
            this.data.reload();
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }

  private open(data: RotationPatternDialogData, verb: 'created' | 'updated'): void {
    this.dialog
      .open<RotationPatternDialogComponent, RotationPatternDialogData, RotationPatternDialogResult>(
        RotationPatternDialogComponent,
        {
          data,
          width: '720px',
          maxWidth: '96vw',
          disableClose: true,
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .pipe(filter((result): result is RotationPatternDialogResult => !!result))
      .subscribe((result) => {
        if ('copy' in result) {
          this.copy(result.copy);
          return;
        }
        this.toast.success(`Rotation pattern "${result.saved.name}" ${verb} successfully.`);
        this.data.reload();
      });
  }
}
