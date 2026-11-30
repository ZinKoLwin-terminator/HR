import { Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';
import { FineIssue } from '../../../core/models/fine.models';
import { PayrollRun } from '../../../core/models/payroll.models';
import { FineDataService } from '../../../core/services/data/fine-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { safeValue } from '../../../shared/utilities/resource-value';

/** Attendance fines that stop the period from being approved, with what to do about them. */
@Component({
  selector: 'app-fine-issues',
  imports: [MatIconModule, RouterLink],
  template: `
    @if (issues().length) {
      <div class="box" role="status">
        <mat-icon aria-hidden="true">warning</mat-icon>
        <div>
          <strong>Settle these fines before approving</strong>
          <p>
            Return the period to draft, settle them in
            <a routerLink="/fines/staff">Staff fines</a>, and process again.
          </p>
          <ul>
            @for (i of issues(); track i.fineId) {
              <li>
                {{ i.employeeCode }} {{ i.employeeName }}, {{ i.date }}:
                {{
                  i.kind === 'Pending'
                    ? 'an attendance adjustment is undecided'
                    : 'attendance changed after the fine was made'
                }}
              </li>
            }
          </ul>
        </div>
      </div>
    }
  `,
  styles: `
    .box {
      display: flex;
      gap: 10px;
      margin-bottom: 16px;
      padding: 12px 16px;
      border-radius: var(--app-radius-md);
      background: light-dark(#fff7ed, #431407);
      color: light-dark(#9a3412, #fed7aa);
      font-size: 13.5px;
    }
    mat-icon {
      flex: none;
    }
    p {
      margin: 4px 0;
    }
    ul {
      margin: 0;
      padding-left: 18px;
    }
    a {
      color: inherit;
      font-weight: 700;
    }
  `,
})
export class FineIssuesComponent {
  readonly run = input.required<PayrollRun>();

  private readonly api = inject(FineDataService);
  private readonly permissions = inject(PermissionService);

  // A failure only hides the list: the server refuses the approval with its own message.
  private readonly found = rxResource({
    params: () =>
      this.run().status === 'Pending Approval' && this.permissions.can('fines:View')
        ? this.run()
        : undefined,
    stream: ({ params }) =>
      this.api.issues(params.id).pipe(catchError(() => of([] as FineIssue[]))),
  });
  protected readonly issues = computed(() => safeValue(this.found) ?? []);
}
