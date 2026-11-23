import { Injectable, inject } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Observable, map } from 'rxjs';
import { isAppError } from '../models/common.models';

/** User-facing toast notifications (success / error / info). */
@Injectable({ providedIn: 'root' })
export class UiNotificationService {
  private readonly snackBar = inject(MatSnackBar);

  success(message: string): void {
    this.open(message, 'toast-success', 3500);
  }

  info(message: string): void {
    this.open(message, 'toast-info', 3500);
  }

  /**
   * A success toast with an action button such as "Undo". Emits once when the toast closes: true
   * when the action was clicked, false when it timed out, was dismissed or was replaced by another.
   */
  successWithAction(message: string, action: string, duration = 6000): Observable<boolean> {
    return this.snackBar
      .open(message, action, {
        duration,
        panelClass: ['app-toast', 'toast-success'],
        horizontalPosition: 'end',
        verticalPosition: 'bottom',
        politeness: 'polite',
      })
      .afterDismissed()
      .pipe(map((dismissal) => dismissal.dismissedByAction));
  }

  error(messageOrError: unknown, fallback = 'Something went wrong. Please try again.'): void {
    this.open(errorMessage(messageOrError, fallback), 'toast-error', 6000);
  }

  private open(message: string, panelClass: string, duration: number): void {
    this.snackBar.open(message, 'Dismiss', {
      duration,
      panelClass: ['app-toast', panelClass],
      horizontalPosition: 'end',
      verticalPosition: 'bottom',
      politeness: panelClass === 'toast-error' ? 'assertive' : 'polite',
    });
  }
}

/** Extracts a readable message from an AppError, Error or string. */
export function errorMessage(
  error: unknown,
  fallback = 'Something went wrong. Please try again.',
): string {
  if (typeof error === 'string') {
    return error;
  }
  if (isAppError(error)) {
    return error.message;
  }
  // A resource wraps a non-Error rejection (such as an AppError) and keeps the original as `cause`.
  if (error instanceof Error && isAppError(error.cause)) {
    return error.cause.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}
