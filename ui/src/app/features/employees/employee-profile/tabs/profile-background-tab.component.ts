import { Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { CurrentUserService } from '../../../../core/services/current-user.service';
import { EmployeeBackgroundDataService } from '../../../../core/services/data/employee-background-data.service';
import { PermissionService } from '../../../../core/services/permission.service';
import { errorMessage } from '../../../../core/services/ui-notification.service';
import { isOwnBackground } from '../../../../core/utilities/employee-background';
import { EmptyStateComponent } from '../../../../shared/components/empty-state/empty-state.component';
import { AppDatePipe } from '../../../../shared/pipes/app-date.pipe';
import { todayIso } from '../../../../shared/utilities/date.util';
import { safeValue } from '../../../../shared/utilities/resource-value';
import { OrgLookups, nameMap } from '../../../organization/organization-lookups';

/**
 * Family members, work experience, qualifications and check-in permissions of an employee (personal data; the host shows
 * this tab only to roles with employees:ViewSensitive). Read-only: changes are made on the employee
 * form, linked from here for roles that may edit them, except on the signed-in user's own record.
 */
@Component({
  selector: 'app-profile-background-tab',
  imports: [
    AppDatePipe,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    RouterLink,
    EmptyStateComponent,
  ],
  template: `
    @if (background.isLoading() && !data()) {
      <mat-progress-bar mode="indeterminate" aria-label="Loading background" />
    } @else if (background.error()) {
      <app-empty-state icon="error" title="Background could not be loaded" [message]="errorText()">
        <button mat-flat-button type="button" (click)="background.reload()">Try again</button>
      </app-empty-state>
    } @else if (data(); as bg) {
      <div class="p-stack">
        <section class="p-card" aria-labelledby="bg-family">
          <div class="p-card__head">
            <div>
              <h2 id="bg-family">Family</h2>
              <p>Dependents are for information only.</p>
            </div>
            @if (canEdit()) {
              <a class="p-link" [routerLink]="editLink()" aria-label="Edit family members"
                >Edit →</a
              >
            }
          </div>
          @if (bg.family.length) {
            <div class="p-scroll">
              <table class="p-table">
                <caption class="cdk-visually-hidden">
                  Family members
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Relationship</th>
                    <th scope="col">Date of birth</th>
                    <th scope="col">Occupation</th>
                    <th scope="col">Phone</th>
                    <th scope="col">Dependent</th>
                  </tr>
                </thead>
                <tbody>
                  @for (f of bg.family; track f.id) {
                    <tr>
                      <th scope="row" class="row-head">{{ f.name }}</th>
                      <td>{{ f.relationship }}</td>
                      <td class="num">{{ f.dateOfBirth ? (f.dateOfBirth | appDate) : '—' }}</td>
                      <td>{{ f.occupation || '—' }}</td>
                      <td>{{ f.phone || '—' }}</td>
                      <td>{{ f.isDependent ? 'Yes' : 'No' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="p-none">No family members recorded.</p>
          }
        </section>

        <section class="p-card" aria-labelledby="bg-work">
          <div class="p-card__head">
            <div>
              <h2 id="bg-work">Work experience</h2>
              <p>Jobs held before joining, most recent first.</p>
            </div>
            @if (canEdit()) {
              <a class="p-link" [routerLink]="editLink()" aria-label="Edit work experience"
                >Edit →</a
              >
            }
          </div>
          @if (work().length) {
            <div class="p-scroll">
              <table class="p-table">
                <caption class="cdk-visually-hidden">
                  Work experience
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Company</th>
                    <th scope="col">Job title</th>
                    <th scope="col">From</th>
                    <th scope="col">To</th>
                    <th scope="col">Responsibilities</th>
                    <th scope="col">Reason for leaving</th>
                  </tr>
                </thead>
                <tbody>
                  @for (w of work(); track w.id) {
                    <tr>
                      <th scope="row" class="row-head">{{ w.companyName }}</th>
                      <td>{{ w.jobTitle }}</td>
                      <td class="num">{{ w.startDate | appDate }}</td>
                      <td class="num">{{ w.endDate ? (w.endDate | appDate) : '—' }}</td>
                      <td class="long">{{ w.responsibilities || '—' }}</td>
                      <td class="long">{{ w.reasonForLeaving || '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="p-none">No work experience recorded.</p>
          }
        </section>

        <section class="p-card" aria-labelledby="bg-qualifications">
          <div class="p-card__head">
            <div>
              <h2 id="bg-qualifications">Qualifications</h2>
              <p>Degrees, diplomas, certificates and training.</p>
            </div>
            @if (canEdit()) {
              <a class="p-link" [routerLink]="editLink()" aria-label="Edit qualifications"
                >Edit →</a
              >
            }
          </div>
          @if (bg.qualifications.length) {
            <div class="p-scroll">
              <table class="p-table">
                <caption class="cdk-visually-hidden">
                  Qualifications
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Qualification</th>
                    <th scope="col">Type</th>
                    <th scope="col">Institution</th>
                    <th scope="col">Field of study</th>
                    <th scope="col">Year</th>
                    <th scope="col">Grade / result</th>
                  </tr>
                </thead>
                <tbody>
                  @for (q of bg.qualifications; track q.id) {
                    <tr>
                      <th scope="row" class="row-head">{{ q.name }}</th>
                      <td>{{ q.type }}</td>
                      <td>{{ q.institution }}</td>
                      <td>{{ q.fieldOfStudy || '—' }}</td>
                      <td class="num">{{ q.yearCompleted ?? '—' }}</td>
                      <td>{{ q.grade || '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="p-none">No qualifications recorded.</p>
          }
        </section>

        <section class="p-card" aria-labelledby="bg-checkin">
          <div class="p-card__head">
            <div>
              <h2 id="bg-checkin">Check-in permissions</h2>
              <p>
                Where the employee may check in during a period, besides the rule of the branch.
              </p>
            </div>
            @if (canEdit()) {
              <a class="p-link" [routerLink]="editLink()" aria-label="Edit check-in permissions"
                >Edit →</a
              >
            }
          </div>
          @if (bg.checkInPermissions.length) {
            <div class="p-scroll">
              <table class="p-table">
                <caption class="cdk-visually-hidden">
                  Check-in permissions
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Where</th>
                    <th scope="col">From</th>
                    <th scope="col">To</th>
                    <th scope="col">Status</th>
                    <th scope="col">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of bg.checkInPermissions; track c.id) {
                    <tr>
                      <th scope="row" class="row-head">
                        {{ c.branchId === null ? 'Any place' : branchName()(c.branchId) }}
                      </th>
                      <td>{{ c.dateFrom | appDate }}</td>
                      <td>{{ c.dateTo | appDate }}</td>
                      <td>{{ permissionStatus(c.dateFrom, c.dateTo) }}</td>
                      <td>{{ c.reason || '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="p-none">No check-in permissions: checks in by the rule of the branch.</p>
          }
        </section>
      </div>
    }
  `,
  styleUrl: './profile-tab.scss',
  styles: `
    .p-scroll {
      overflow-x: auto;
    }
    .p-table .row-head {
      padding: 10px 16px;
      font-size: 12.5px;
      font-weight: 600;
      letter-spacing: normal;
      text-transform: none;
      white-space: normal;
      color: var(--mat-sys-on-surface);
    }
    .p-table tbody tr:last-child .row-head {
      border-bottom: 0;
    }
    .p-table .long {
      min-width: 180px;
      white-space: pre-line;
    }
    .p-none {
      margin: 0;
      padding: 14px 16px 16px;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class ProfileBackgroundTabComponent {
  readonly employeeId = input.required<number>();
  /** The branches, to name the place of a check-in permission. */
  readonly org = input.required<OrgLookups>();
  private readonly backgroundApi = inject(EmployeeBackgroundDataService);
  private readonly permissions = inject(PermissionService);
  private readonly currentUser = inject(CurrentUserService);

  protected readonly background = rxResource({
    params: () => ({ id: this.employeeId() }),
    stream: ({ params }) => this.backgroundApi.get(params.id),
  });
  protected readonly data = computed(() => safeValue(this.background) ?? null);
  protected readonly errorText = computed(() =>
    this.background.error() ? errorMessage(this.background.error()) : '',
  );

  protected readonly branchName = computed(() => nameMap(this.org().branches, (b) => b.name));

  /** "Active" on the days of the period, "Upcoming" before it and "Ended" after it. */
  protected permissionStatus(from: string, to: string): string {
    const today = todayIso();
    return today < from ? 'Upcoming' : today > to ? 'Ended' : 'Active';
  }

  /** Most recent job first. */
  protected readonly work = computed(() =>
    [...(this.data()?.workExperience ?? [])].sort((a, b) => b.startDate.localeCompare(a.startDate)),
  );

  /**
   * The employee form saves the background: it needs employees:Edit and EditSensitive, and nobody
   * changes their own background (whatever the role).
   */
  protected readonly canEdit = computed(
    () =>
      this.permissions.can('employees:Edit') &&
      this.permissions.can('employees:EditSensitive') &&
      !isOwnBackground(this.employeeId(), this.currentUser.current().employeeId),
  );
  protected readonly editLink = computed(() => ['/employees', this.employeeId(), 'edit']);
}
