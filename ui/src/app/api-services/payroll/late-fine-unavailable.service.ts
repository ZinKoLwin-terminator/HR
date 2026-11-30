import { Injectable } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { AppError } from '../../core/models/common.models';
import { LateFineDataService } from '../../core/services/data/late-fine-data.services';

/**
 * The API has no late fines yet. Bound in API mode so the demo rules kept in this browser can never
 * look like the organization's own: every call fails and no request is sent.
 */
@Injectable({ providedIn: 'root' })
export class LateFineUnavailableService implements LateFineDataService {
  getPolicies(): Observable<never> {
    return this.unavailable();
  }

  createPolicy(): Observable<never> {
    return this.unavailable();
  }

  updatePolicy(): Observable<never> {
    return this.unavailable();
  }

  deletePolicy(): Observable<never> {
    return this.unavailable();
  }

  issues(): Observable<never> {
    return this.unavailable();
  }

  waive(): Observable<never> {
    return this.unavailable();
  }

  restore(): Observable<never> {
    return this.unavailable();
  }

  private unavailable(): Observable<never> {
    const error: AppError = {
      code: 'Unknown',
      message: 'Late fines are not available on this server yet.',
    };
    return throwError(() => error);
  }
}
