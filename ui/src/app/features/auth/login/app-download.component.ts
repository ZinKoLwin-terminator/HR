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
          width="72"
          height="72"
          alt="QR code to download the Android app"
        />
        <div class="app-dl__text">
          <strong><mat-icon aria-hidden="true">smartphone</mat-icon> Get the mobile app</strong>
          <small class="app-dl__scan"
            >Scan the QR code with your phone to get the Android app.</small
          >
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
      gap: 16px;
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid light-dark(#e3ded4, #514b42);
    }
    .app-dl__qr {
      flex: none;
      margin: 6px;
      border-radius: 2px;
      background: #fff;
      box-shadow:
        0 0 0 5px #fff,
        0 0 0 6px light-dark(#e3ded4, #514b42);
    }
    .app-dl__text {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .app-dl__text strong {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 14px;
      font-weight: 700;
      color: var(--apex-ink);
    }
    .app-dl__text small {
      margin-bottom: 2px;
      font-size: 12.5px;
      line-height: 1.4;
      color: var(--apex-muted);
    }
    .app-dl mat-icon {
      font-size: 17px;
      width: 17px;
      height: 17px;
    }
    .app-dl__link {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      width: fit-content;
      color: var(--apex-link);
      font-size: 14px;
      font-weight: 650;
      text-decoration: none;
    }
    .app-dl__link:hover {
      text-decoration: underline;
    }
    .app-dl__link:focus-visible {
      outline: 3px solid var(--apex-link);
      outline-offset: 3px;
      border-radius: 4px;
    }
    /* Phones: no QR (you are already on the phone), just the download link. */
    @media (max-width: 600px) {
      .app-dl {
        justify-content: center;
        text-align: center;
      }
      .app-dl__qr,
      .app-dl__scan {
        display: none;
      }
      .app-dl__text {
        align-items: center;
      }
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
