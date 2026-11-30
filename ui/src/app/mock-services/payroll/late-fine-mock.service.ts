import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../../core/configuration/app-config';
import { CreateModel, UpdateModel } from '../../core/models/common.models';
import { FineWaiver, LateFineIssue, LateFinePolicy } from '../../core/models/late-fine.models';
import { Payslip } from '../../core/models/payroll.models';
import { CurrentUserService } from '../../core/services/current-user.service';
import { LateFineDataService } from '../../core/services/data/late-fine-data.services';
import { todayIso } from '../../shared/utilities/date.util';
import { ActivityMockService } from '../activity/activity-mock.service';
import { mockError, mockResponse } from '../mock-response';
import {
  LateFineDaysMockService,
  LateFinePolicyMockService,
} from './late-fine-policy-mock.service';
import { PayrollRunMockService, PayslipMockService } from './payroll-mock.services';

const REASON_MAX_LENGTH = 200;

@Injectable({ providedIn: 'root' })
export class LateFineMockService implements LateFineDataService {
  private readonly policies = inject(LateFinePolicyMockService);
  private readonly days = inject(LateFineDaysMockService);
  private readonly runs = inject(PayrollRunMockService);
  private readonly payslips = inject(PayslipMockService);
  private readonly user = inject(CurrentUserService);
  private readonly activity = inject(ActivityMockService);
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;

  getPolicies(): Observable<LateFinePolicy[]> {
    return this.policies.getAll();
  }

  createPolicy(model: CreateModel<LateFinePolicy>): Observable<LateFinePolicy> {
    return this.policies.create(model);
  }

  updatePolicy(id: number, changes: UpdateModel<LateFinePolicy>): Observable<LateFinePolicy> {
    return this.policies.update(id, changes);
  }

  deletePolicy(id: number): Observable<void> {
    return this.policies.delete(id);
  }

  issues(runId: number): Observable<LateFineIssue[]> {
    return mockResponse(() => this.runs.fineIssues(runId), this.latency);
  }

  waive(payslipId: number, date: string, reason: string): Observable<Payslip> {
    return mockResponse(() => {
      const text = reason.trim();
      if (!text || text.length > REASON_MAX_LENGTH) {
        throw mockError('Validation', `Give a reason of at most ${REASON_MAX_LENGTH} characters.`);
      }
      const waiver = { reason: text, by: this.user.current().displayName, on: todayIso() };
      return this.change(payslipId, date, waiver);
    }, this.latency);
  }

  restore(payslipId: number, date: string): Observable<Payslip> {
    return mockResponse(() => this.change(payslipId, date, null), this.latency);
  }

  private change(payslipId: number, date: string, waiver: FineWaiver | null): Payslip {
    const payslip = this.payslips.findById(payslipId);
    if (!payslip?.fines?.days.some((d) => d.date === date)) {
      throw mockError('NotFound', 'This fine was not found.');
    }
    if (payslip.employeeId === this.user.current().employeeId) {
      throw mockError('Conflict', 'You cannot change your own fines.');
    }
    const updated = this.runs.changeFine(payslip, date, waiver);
    this.days.setWaiver(payslip.employeeId, date, waiver);
    this.activity.record(
      'payroll',
      `Late fine of ${payslip.employeeCode} on ${date} ${waiver ? 'waived' : 'restored'}`,
    );
    return updated;
  }
}
