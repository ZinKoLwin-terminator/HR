import { Injector } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';

import { ChangePasswordDialogComponent } from './change-password-dialog.component';

/** Imported on first use by the header, so the dialog code stays out of the initial bundle. */
export function openChangePasswordDialog(injector: Injector): void {
  injector.get(MatDialog).open(ChangePasswordDialogComponent, {
    width: '420px',
    autoFocus: 'first-tabbable',
  });
}
