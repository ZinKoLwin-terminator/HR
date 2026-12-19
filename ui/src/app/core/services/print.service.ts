import { ApplicationRef, Injectable, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { AppSettingsService } from './app-settings.service';

/**
 * Browser printing. The user prints or saves as PDF from the browser's own print dialog; nothing is
 * generated on a server. Screens render their printable content (see the `.print-only` and
 * `.no-print` utilities in `styles.scss`) and call {@link print}.
 */
@Injectable({ providedIn: 'root' })
export class PrintService {
  private readonly settings = inject(AppSettingsService);

  /** Name for the print header: the organization name from the general settings. */
  readonly organizationName = this.settings.organizationName;

  /** Emits when the print dialog closes (printed or cancelled), so screens can drop print-only content. */
  readonly afterPrint$ = new Subject<void>();

  private readonly appRef = inject(ApplicationRef);

  /**
   * True while {@link printAllRows} prints: a paged list shows every matching row instead of the
   * current page (see `pageSlice` in shared/components/list-workspace).
   */
  readonly printingAll = signal(false);

  constructor() {
    window.addEventListener('afterprint', () => {
      this.printingAll.set(false);
      this.afterPrint$.next();
    });
  }

  /**
   * Prints a paged list with all its matching rows: renders them first, then opens the print
   * dialog; the page comes back when the dialog closes.
   */
  printAllRows(): void {
    this.printingAll.set(true);
    this.appRef.tick();
    this.print();
  }

  /** Opens the browser print dialog. A thin wrapper so tests can observe it. */
  print(): void {
    window.print();
  }
}
