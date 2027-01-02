import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { APP_CONFIG } from '../../../core/configuration/app-config';
import { isAppError } from '../../../core/models/common.models';
import { AuthService } from '../../../core/services/auth.service';
import { ThemeService } from '../../../core/services/theme.service';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { AppDownloadComponent } from './app-download.component';
import { DEMO_PASSWORD } from '../../../mock-services/auth/auth-mock.service';

/** Holds only the sign-in name of the last "Remember me" sign-in, never the password. */
export const REMEMBERED_LOGIN_KEY = 'hrms.login-name';

function readRememberedLogin(): string {
  try {
    return localStorage.getItem(REMEMBERED_LOGIN_KEY) ?? '';
  } catch {
    return ''; // Storage unavailable (private mode).
  }
}

function saveRememberedLogin(name: string | null): void {
  try {
    if (name) localStorage.setItem(REMEMBERED_LOGIN_KEY, name);
    else localStorage.removeItem(REMEMBERED_LOGIN_KEY);
  } catch {
    // Storage unavailable: nothing is remembered.
  }
}

@Component({
  selector: 'app-login',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatIconModule,
    MatProgressSpinnerModule,
    RouterLink,
    AppDownloadComponent,
  ],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  private readonly toast = inject(UiNotificationService);
  /** Light / dark switch on the card; the choice is saved by the shared theme service. */
  protected readonly theme = inject(ThemeService);
  protected readonly appName = inject(APP_CONFIG).appName;
  protected readonly demoPassword = DEMO_PASSWORD;
  /** API build: real sign-in. Hides the demo helper and links to the reset flow. */
  protected readonly serverMode = this.auth.serverSession;
  protected readonly passwordReset = this.route.snapshot.queryParamMap.get('reset') === '1';
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly showPassword = signal(false);
  /** Pause / play for the module illustration (starts paused when the OS asks for reduced motion). */
  protected readonly paused = signal(
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  );

  protected readonly modules = [
    {
      icon: 'domain',
      label: 'Organization',
      hint: 'Companies & structure',
      x: 14,
      y: 30,
      color: '#347cf0',
    },
    {
      icon: 'badge',
      label: 'Employees',
      hint: 'Profiles & documents',
      x: 50,
      y: 10,
      color: '#8751ed',
    },
    {
      icon: 'fact_check',
      label: 'Attendance',
      hint: 'Shifts & overtime',
      x: 86,
      y: 30,
      color: '#08a9a5',
    },
    {
      icon: 'beach_access',
      label: 'Leave',
      hint: 'Requests & approvals',
      x: 14,
      y: 72,
      color: '#e99008',
    },
    {
      icon: 'payments',
      label: 'Payroll',
      hint: 'Payslips & history',
      x: 50,
      y: 90,
      color: '#0ca777',
    },
    {
      icon: 'person_search',
      label: 'Recruitment',
      hint: 'Openings & pipeline',
      x: 86,
      y: 72,
      color: '#e74292',
    },
  ];

  private readonly rememberedLogin = readRememberedLogin();

  protected readonly form = inject(FormBuilder).nonNullable.group({
    // Not only an email: an employee code or a phone number signs in too (the API decides which it is).
    email: [
      this.rememberedLogin,
      [Validators.required, Validators.pattern(/\S/), Validators.maxLength(120)],
    ],
    password: ['', Validators.required],
    remember: this.rememberedLogin !== '',
  });

  protected forgot(): void {
    this.toast.info('Password resets are handled by your HR administrator. Please contact them.');
  }

  protected fillDemo(): void {
    this.form.patchValue({ email: 'sumyat.noe@apexhorizon.example', password: DEMO_PASSWORD });
    this.error.set('');
  }

  protected submit(): void {
    if (this.busy()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    const { email, password, remember } = this.form.getRawValue();
    this.busy.set(true);
    this.error.set('');
    this.auth.signIn(email, password, remember).subscribe({
      next: () => {
        saveRememberedLogin(remember ? email.trim() : null);
        const target = this.route.snapshot.queryParamMap.get('returnUrl');
        // Only follow in-app paths ("/x", never "//host" or absolute URLs).
        const safe = target && target.startsWith('/') && !target.startsWith('//');
        void this.router.navigateByUrl(safe ? target : '/dashboard');
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(isAppError(err) ? err.message : 'Sign-in failed. Please try again.');
        this.form.controls.password.reset('');
      },
    });
  }
}
