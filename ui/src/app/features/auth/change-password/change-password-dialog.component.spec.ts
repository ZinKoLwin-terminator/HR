import { TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from '../../../core/services/auth.service';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { ChangePasswordDialogComponent } from './change-password-dialog.component';

interface Harness {
  form: {
    setValue(value: object): void;
    controls: { currentPassword: { hasError(code: string): boolean } };
  };
  submit(): void;
}

describe('ChangePasswordDialogComponent', () => {
  function setup(changePassword: ReturnType<typeof vi.fn>) {
    const close = vi.fn();
    const success = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { changePassword } },
        { provide: UiNotificationService, useValue: { success } },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    const fixture = TestBed.createComponent(ChangePasswordDialogComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance as unknown as Harness;
    return { cmp, close, success };
  }

  const fill = (cmp: ReturnType<typeof setup>['cmp'], confirm = 'new-secret') =>
    cmp.form.setValue({
      currentPassword: 'old-secret',
      newPassword: 'new-secret',
      confirmPassword: confirm,
    });

  it('does not call the API when the confirmation differs', () => {
    const changePassword = vi.fn(() => of(undefined));
    const { cmp } = setup(changePassword);
    fill(cmp, 'other-secret');
    cmp.submit();
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('changes the password and closes the dialog', () => {
    const changePassword = vi.fn(() => of(undefined));
    const { cmp, close, success } = setup(changePassword);
    fill(cmp);
    cmp.submit();
    expect(changePassword).toHaveBeenCalledWith('old-secret', 'new-secret');
    expect(success).toHaveBeenCalled();
    expect(close).toHaveBeenCalledWith(true);
  });

  it('keeps the dialog open and shows a server field error', () => {
    const error = {
      code: 'Validation',
      message: 'x',
      fieldErrors: { currentPassword: 'The current password is incorrect.' },
    };
    const changePassword = vi.fn(() => throwError(() => error));
    const { cmp, close } = setup(changePassword);
    fill(cmp);
    cmp.submit();
    expect(close).not.toHaveBeenCalled();
    expect(cmp.form.controls.currentPassword.hasError('server')).toBe(true);
  });
});
