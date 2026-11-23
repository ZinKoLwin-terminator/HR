import {
  HttpClient,
  HttpContextToken,
  HttpErrorResponse,
  HttpInterceptorFn,
  HttpRequest,
  HttpXsrfTokenExtractor,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { UiNotificationService } from '../../core/services/ui-notification.service';
import { API_BASE_URL } from '../api-base-url';
import { mapHttpError } from '../http-error.mapper';

/**
 * Auth endpoints where a 401 is an expected answer the screen handles itself (wrong
 * password, not signed in yet), so the interceptor must not redirect.
 */
const SELF_HANDLED = [
  '/auth/login',
  '/auth/logout',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/antiforgery',
];

const AUTH_PAGES = /^\/(login|forgot-password|reset-password)(\?|$)/;

/** The header the API reads the anti-forgery token from (`withXsrfConfiguration` uses the same). */
const XSRF_HEADER = 'X-XSRF-TOKEN';

/**
 * The API's `detail` when the anti-forgery token is missing or invalid
 * (`AntiforgeryMiddleware.RejectedMessage`). The API answers it before any endpoint runs, so
 * sending the request again cannot apply a change twice.
 */
export const ANTIFORGERY_REJECTED =
  'The request could not be verified. Reload the page and try again.';

/** Set on the one retry after an anti-forgery rejection, so a request is never retried twice. */
const XSRF_RETRIED = new HttpContextToken<boolean>(() => false);

function isAntiforgeryRejection(error: unknown, req: HttpRequest<unknown>): boolean {
  return (
    error instanceof HttpErrorResponse &&
    error.status === 400 &&
    req.method !== 'GET' &&
    req.method !== 'HEAD' &&
    !req.context.get(XSRF_RETRIED) &&
    (error.error as { detail?: unknown } | null)?.detail === ANTIFORGERY_REJECTED
  );
}

/**
 * API build only. Applies to calls under the API base URL:
 *  - 400 anti-forgery rejection on a write: the token cookie was missing or stale (for example
 *    overwritten by another app on the same host). Fetches a fresh token and sends the request
 *    once more with it. Angular's XSRF interceptor runs before this one, so the retry sets the
 *    header itself.
 *  - 401: the session is gone. Clears the in-memory session and goes to
 *    `/login?returnUrl=<current url>`. Skipped when nobody was signed in (the startup `me` check:
 *    the guard redirects) and when already on an auth page.
 *  - 403: shows a forbidden message in a toast; the error still reaches the caller.
 * Nothing is logged.
 */
export const apiAuthInterceptor: HttpInterceptorFn = (req, next) => {
  const baseUrl = inject(API_BASE_URL);
  const auth = inject(AuthService);
  const router = inject(Router);
  const toast = inject(UiNotificationService);
  const http = inject(HttpClient);
  const xsrf = inject(HttpXsrfTokenExtractor);

  const handle = (error: unknown) => {
    if (error instanceof HttpErrorResponse && req.url.startsWith(baseUrl)) {
      const selfHandled = SELF_HANDLED.some((p) => req.url.startsWith(`${baseUrl}${p}`));
      if (error.status === 401 && !selfHandled && auth.isAuthenticated()) {
        auth.clearSession();
        const url = router.url;
        if (!AUTH_PAGES.test(url)) {
          const queryParams = url && url !== '/' ? { returnUrl: url } : undefined;
          void router.navigate(['/login'], { queryParams });
        }
      } else if (error.status === 403) {
        toast.error(mapHttpError(error).message, 'You do not have permission to do that.');
      }
    }
    return throwError(() => error);
  };

  return next(req).pipe(
    catchError((error: unknown) => {
      if (!req.url.startsWith(baseUrl) || !isAntiforgeryRejection(error, req)) {
        return handle(error);
      }
      return http.get<void>(`${baseUrl}/auth/antiforgery`).pipe(
        // No fresh token: report the original rejection.
        catchError(() => throwError(() => error)),
        switchMap(() => {
          const token = xsrf.getToken();
          req.context.set(XSRF_RETRIED, true);
          return next(token ? req.clone({ setHeaders: { [XSRF_HEADER]: token } }) : req);
        }),
        catchError(handle),
      );
    }),
  );
};
