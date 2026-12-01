import { Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import { catchError, finalize, map, of } from 'rxjs';
import { PayslipOvertimeRow } from '../../../core/models/overtime-policy.models';
import { PayrollRun, Payslip } from '../../../core/models/payroll.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import {
  PayrollRunDataService,
  PayslipDataService,
} from '../../../core/services/data/payroll-data.services';
import { PrintService } from '../../../core/services/print.service';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { downloadFile } from '../../../core/utilities/file-download';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import { amount, compactAmount } from '../employee-salaries/employee-salary-utils';
import { PayslipOvertimeComponent } from './payslip-overtime.component';
import { PayslipSheetComponent } from './payslip-sheet.component';
import {
  dayMonthShort,
  netPayTrend,
  payslipHistory,
  readAllPayslips,
  shortMonth,
  yearToDate,
} from './payslip-support';

/** One payslip as a printable document, with its period's state and the employee's other payslips. */
@Component({
  selector: 'app-payslip-view',
  imports: [
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    AvatarComponent,
    EmptyStateComponent,
    PayslipOvertimeComponent,
    PayslipSheetComponent,
  ],
  templateUrl: './payslip-view.component.html',
  styleUrl: './payslip-view.component.scss',
})
export class PayslipViewComponent {
  /** `:id` route parameter. */
  readonly id = input.required<string>();
  private readonly payslipsApi = inject(PayslipDataService);
  private readonly runsApi = inject(PayrollRunDataService);
  private readonly settings = inject(AppSettingsService);
  private readonly router = inject(Router);
  private readonly printer = inject(PrintService);
  private readonly notify = inject(UiNotificationService);

  protected readonly resource = rxResource({
    params: () => ({ id: Number(this.id()) }),
    stream: ({ params }) => this.payslipsApi.getById(params.id),
  });
  protected readonly payslip = computed(() => safeValue(this.resource) ?? null);

  // The side panel and navigation are extras: each falls back to empty on its own.
  private readonly runs = rxResource({
    stream: () => this.runsApi.getAll().pipe(catchError(() => of([] as PayrollRun[]))),
  });
  private readonly history = rxResource({
    params: () => this.payslip()?.employeeId,
    stream: ({ params }) =>
      readAllPayslips(this.payslipsApi, { employeeId: params }).pipe(
        catchError(() => of(null as Payslip[] | null)),
      ),
  });
  private readonly overtimeRows = rxResource({
    params: () => this.payslip()?.id,
    stream: ({ params }) =>
      this.payslipsApi.overtime(params).pipe(catchError(() => of([] as PayslipOvertimeRow[]))),
  });
  protected readonly overtime = computed(() => safeValue(this.overtimeRows) ?? []);
  private readonly siblings = rxResource({
    params: () => this.payslip()?.runId,
    stream: ({ params }) =>
      readAllPayslips(this.payslipsApi, { runId: params }).pipe(
        map((all) => all.map((p) => p.id)),
        catchError(() => of([] as number[])),
      ),
  });

  private readonly runMap = computed(
    () => new Map((safeValue(this.runs) ?? []).map((r) => [r.id, r] as const)),
  );
  protected readonly run = computed(() => {
    const p = this.payslip();
    return p ? (this.runMap().get(p.runId) ?? null) : null;
  });

  protected readonly ytd = computed(() => {
    const p = this.payslip();
    const history = safeValue(this.history);
    if (!p || !history) return null;
    return yearToDate(p, history, this.runMap(), this.settings.fiscalYearStartMonth());
  });
  private readonly entries = computed(() =>
    payslipHistory(safeValue(this.history) ?? [], this.runMap()),
  );
  protected readonly others = computed(() => this.entries().slice(0, 6));
  protected readonly trend = computed(() => {
    const p = this.payslip();
    if (!p) return [];
    const points = netPayTrend(this.entries(), p);
    const max = Math.max(1, ...points.map((e) => e.payslip.netSalary));
    return points.map((e) => ({
      id: e.payslip.id,
      month: shortMonth(e.run),
      label: e.label,
      net: e.payslip.netSalary,
      height: Math.max(4, Math.round((e.payslip.netSalary / max) * 100)),
      current: e.payslip.id === p.id,
    }));
  });

  /** Position in the period's payslips (employee-code order), for previous / next. */
  protected readonly position = computed(() => {
    const ids = safeValue(this.siblings) ?? [];
    const index = ids.indexOf(Number(this.id()));
    return index < 0
      ? null
      : { index, count: ids.length, prev: ids[index - 1] ?? null, next: ids[index + 1] ?? null };
  });

  protected readonly currency = this.settings.currencyCode;
  protected readonly status = computed(() => {
    const r = this.run();
    const first = this.payslip()?.employeeName.split(' ')[0] ?? 'The employee';
    switch (r?.status) {
      case 'Pending Approval':
        return {
          label: 'Pending approval',
          tone: 'warn',
          text: `${r.periodName} hasn’t been approved yet. This payslip can still change, and ${first} can’t see it until it’s approved.`,
        };
      case 'Approved':
        return {
          label: 'Approved',
          tone: 'info',
          text: `Approved and locked. ${first} can see it in My payslips. Pay date ${dayMonthShort(r.payDate)}.`,
        };
      case 'Paid':
        return {
          label: 'Paid',
          tone: 'ok',
          text: `Paid ${dayMonthShort(r.paidOn ?? r.payDate)}. Locked, and visible to ${first} in My payslips.`,
        };
      default:
        return null;
    }
  });

  protected readonly canDownload = this.payslipsApi.canDownload;
  protected readonly downloading = signal(false);

  protected download(id: number): void {
    if (this.downloading()) return;
    this.downloading.set(true);
    this.payslipsApi
      .downloadPdf(id)
      .pipe(finalize(() => this.downloading.set(false)))
      .subscribe({ next: (file) => downloadFile(file), error: (e) => this.notify.error(e) });
  }

  protected go(id: number | null): void {
    if (id !== null) this.router.navigate(['/payroll/payslips', id]);
  }

  protected print(): void {
    this.printer.print();
  }

  protected amount(value: number): string {
    return amount(Math.round(value));
  }

  protected compact(value: number): string {
    return compactAmount(value);
  }
}
