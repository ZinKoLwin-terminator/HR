import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { isAppError } from '../../../core/models/common.models';
import { AuthService, MIN_PASSWORD_LENGTH } from '../../../core/services/auth.service';
import { UiNotificationService } from '../../../core/services/ui-notification.service';

/** On the confirm control, so the field shows the error. Re-run when the new password changes. */
function matchesNewPassword(confirm: AbstractControl): ValidationErrors | null {
  const other = confirm.parent?.get('newPassword');
  return other && confirm.value !== other.value ? { mismatch: true } : null;
}

/** The signed-in user changes their own password (opened from the user menu). */
@Component({
  selector: 'app-change-password-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
  ],
  templateUrl: './change-password-dialog.component.html',
  styleUrl: './change-password-dialog.component.scss',
})
export class ChangePasswordDialogComponent {
  private readonly auth = inject(AuthService);
  private readonly toast = inject(UiNotificationService);
  private readonly ref = inject(MatDialogRef<ChangePasswordDialogComponent>);

  protected readonly minLength = MIN_PASSWORD_LENGTH;
  protected readonly busy = signal(false);
  protected readonly failure = signal('');
  /** Which password fields show their text instead of dots. */
  protected readonly visible = signal({
    currentPassword: false,
    newPassword: false,
    confirmPassword: false,
  });
  /** Server messages per field; the control carries a `server` error while one applies. */
  protected readonly serverErrors = signal<Record<string, string>>({});

  protected readonly form = inject(FormBuilder).nonNullable.group({
    currentPassword: ['', [Validators.required]],
    newPassword: ['', [Validators.required, Validators.minLength(MIN_PASSWORD_LENGTH)]],
    confirmPassword: ['', [Validators.required, matchesNewPassword]],
  });

  constructor() {
    this.form.controls.newPassword.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.form.controls.confirmPassword.updateValueAndValidity());
  }

  protected toggle(field: 'currentPassword' | 'newPassword' | 'confirmPassword'): void {
    this.visible.update((v) => ({ ...v, [field]: !v[field] }));
  }

  protected submit(): void {
    if (this.busy()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    const { currentPassword, newPassword } = this.form.getRawValue();
    this.busy.set(true);
    this.failure.set('');
    this.serverErrors.set({});
    this.auth.changePassword(currentPassword, newPassword).subscribe({
      next: () => {
        this.toast.success('Password changed.');
        this.ref.close(true);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        if (!isAppError(err)) {
          this.failure.set('Could not change the password. Please try again.');
          return;
        }
        const fields = err.fieldErrors ?? {};
        this.serverErrors.set(fields);
        for (const name of ['currentPassword', 'newPassword'] as const) {
          if (fields[name]) {
            this.form.controls[name].setErrors({ server: true });
            this.form.controls[name].markAsTouched();
          }
        }
        this.failure.set(Object.keys(fields).length === 0 ? err.message : '');
      },
    });
  }
}
