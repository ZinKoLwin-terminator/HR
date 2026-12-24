import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { APP_CONFIG } from '../../../core/configuration/app-config';

/** Shown to the stores and to anyone who opens the page; it needs no sign-in. */
export const PRIVACY_POLICY_UPDATED = '24 December 2026';

@Component({
  selector: 'app-privacy-policy',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, RouterLink],
  templateUrl: './privacy-policy.component.html',
  styleUrl: './privacy-policy.component.scss',
})
export class PrivacyPolicyComponent {
  protected readonly appName = inject(APP_CONFIG).appName;
  protected readonly updated = PRIVACY_POLICY_UPDATED;
}
