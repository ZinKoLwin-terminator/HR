import { Component, inject } from '@angular/core';
import { API_DATA_OPTIONS } from '../../api-data-options';
import { APP_CONFIG } from '../../core/configuration/app-config';
import { AppSettingsService } from '../../core/services/app-settings.service';

@Component({
  selector: 'app-footer',
  template: `
    <footer class="footer">
      <span
        >© {{ year }} {{ settings.organizationName() }} · {{ config.appName }} · v{{
          config.version
        }}</span
      >
      @if (demo) {
        <span>Frontend demo · all figures are sample data</span>
      }
    </footer>
  `,
  styles: `
    .footer {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 10px;
      padding: 13px 26px;
      font-size: 11px;
      color: var(--apex-quiet);
      border-top: 1px solid var(--apex-line);
      background: var(--apex-surface);
    }
    @media (max-width: 920px) {
      .footer {
        flex-direction: column;
        padding: 11px 17px;
      }
    }
  `,
})
export class FooterComponent {
  protected readonly settings = inject(AppSettingsService);
  protected readonly config = inject(APP_CONFIG);
  protected readonly year = new Date().getFullYear();
  /** The demo note shows only in the mock build; the api build (UAT, production) has real data. */
  protected readonly demo = !API_DATA_OPTIONS.enabled;
}
