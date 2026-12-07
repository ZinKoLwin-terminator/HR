import { ChangeDetectionStrategy, Component, OnInit, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import QRCode from 'qrcode';

/** Served from `ui/public/downloads/`; drop a new build in under the same name to update it. */
export const APK_PATH = 'downloads/apex-hrms.apk';

/**
 * "Get the mobile app" block: a QR code that points at the APK on this same site, plus a
 * direct download link for people already on their phone. It stays hidden until the APK
 * actually exists, so a deployment without the file shows nothing broken.
 */
@Component({
  selector: 'app-download',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  template: `
    @if (qr(); as src) {
      <div class="app-dl">
        <img
          class="app-dl__qr"
          [src]="src"
          width="96"
          height="96"
          alt="QR code to download the Android app"
        />
        <div class="app-dl__text">
          <strong><mat-icon aria-hidden="true">android</mat-icon> Get the mobile app</strong>
          <small>Scan with your phone camera to download the Android app.</small>
          <a class="app-dl__link" [href]="url" download="apex-hrms.apk">
            <mat-icon aria-hidden="true">download</mat-icon> Download APK
          </a>
        </div>
      </div>
    }
  `,
  styles: `
    .app-dl {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-top: 18px;
      padding: 12px;
      border-radius: 14px;
      background: rgb(255 255 255 / 8%);
      border: 1px solid rgb(255 255 255 / 18%);
    }
    .app-dl__qr {
      flex: none;
      border-radius: 8px;
      background: #fff;
    }
    .app-dl__text {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .app-dl__text strong {
      display: flex;
      align-items: center;
      gap: 6px;
      font: var(--mat-sys-title-small);
    }
    .app-dl__text small {
      color: var(--mat-sys-on-surface-variant);
    }
    .app-dl mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .app-dl__link {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      width: fit-content;
      margin-top: 2px;
      color: var(--mat-sys-primary);
      font: var(--mat-sys-label-large);
      text-decoration: none;
    }
    .app-dl__link:hover {
      text-decoration: underline;
    }
  `,
})
export class AppDownloadComponent implements OnInit {
  /** Absolute URL, so the QR works from localhost, CloudFront or any later domain. */
  protected readonly url = new URL(APK_PATH, document.baseURI).href;
  protected readonly qr = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      const res = await fetch(this.url, { method: 'HEAD', cache: 'no-store' });
      // A missing file can come back as the SPA's index.html, so check the type too.
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || type.includes('text/html')) return;
      this.qr.set(await QRCode.toDataURL(this.url, { margin: 1, width: 192 }));
    } catch {
      // Offline or blocked: just leave the block out.
    }
  }
}
