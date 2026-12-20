import { Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Employee, fullName } from '../../../../core/models/employee.models';
import { ShiftLookupDataService } from '../../../../core/services/data/attendance-data.services';
import { attendanceLocationLabel } from '../../../../core/utilities/attendance-location';
import { AvatarComponent } from '../../../../shared/components/avatar/avatar.component';
import { StatusBadgeComponent } from '../../../../shared/components/status-badge/status-badge.component';
import { formatTenure, todayIso } from '../../../../shared/utilities/date.util';
import { OrgLookups, nameMap } from '../../../organization/organization-lookups';
import { AppDatePipe } from '../../../../shared/pipes/app-date.pipe';
import { safeValue } from '../../../../shared/utilities/resource-value';

@Component({
  selector: 'app-profile-employment-tab',
  imports: [AppDatePipe, RouterLink, StatusBadgeComponent, AvatarComponent],
  template: `
    @let e = employee();
    @let n = names();
    <div class="p-grid">
      <section class="p-card" aria-labelledby="em-employment">
        <div class="p-card__head"><h2 id="em-employment">Employment details</h2></div>
        <dl class="kv p-card__body">
          <div>
            <dt>Employee code</dt>
            <dd>{{ e.employeeCode }}</dd>
          </div>
          <div>
            <dt>Employment type</dt>
            <dd>{{ e.employmentType }}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd><app-status-badge [status]="e.employmentStatus" /></dd>
          </div>
          <div>
            <dt>Joining date</dt>
            <dd>
              {{ e.joiningDate | appDate }}<span class="kv-sub">{{ tenure() }}</span>
            </dd>
          </div>
          <div>
            <dt>{{ probationLabel() }}</dt>
            <dd>
              @if (e.probationEndDate) {
                {{ e.probationEndDate | appDate }}
              } @else {
                <span class="kv-empty">Not set</span>
              }
            </dd>
          </div>
          <div>
            <dt>Work shift</dt>
            <dd>
              @if (shiftName(); as shift) {
                {{ shift }}
              } @else {
                <span class="kv-empty">Not set</span>
              }
            </dd>
          </div>
          @if (e.exitDate) {
            <div>
              <dt>Exit date</dt>
              <dd>{{ e.exitDate | appDate }}</dd>
            </div>
          }
        </dl>
      </section>

      <section class="p-card" aria-labelledby="em-org">
        <div class="p-card__head"><h2 id="em-org">Organization</h2></div>
        <div class="p-card__body">
          <dl class="kv">
            <div>
              <dt>Company</dt>
              <dd>{{ n.company(e.companyId) }}</dd>
            </div>
            <div>
              <dt>Branch</dt>
              <dd>{{ n.branch(e.branchId) }}</dd>
            </div>
            <div>
              <dt>Department</dt>
              <dd>{{ n.department(e.departmentId) }}</dd>
            </div>
            <div>
              <dt>Section</dt>
              <dd>
                @if (e.sectionId) {
                  {{ n.section(e.sectionId) }}
                } @else {
                  <span class="kv-empty">Not set</span>
                }
              </dd>
            </div>
            <div class="p-wide">
              <dt>Position</dt>
              <dd>{{ n.position(e.positionId) }}</dd>
            </div>
            <div class="p-wide">
              <dt>Check-in place</dt>
              <dd>{{ locationLabel(e.allowAnyLocation) }}</dd>
            </div>
          </dl>

          <div class="tiles">
            @if (grade(); as g) {
              <div class="tile">
                <span class="tile__badge tile__badge--grade" aria-hidden="true">{{ g.code }}</span>
                <div class="tile__text">
                  <span class="tile__label">Job grade</span>
                  <span class="tile__value">{{ g.code }} · {{ g.name }}</span>
                </div>
                <span class="tile__aside">Level {{ g.level }}</span>
              </div>
            }
            <div class="tile tile--muted">
              <span class="tile__badge" aria-hidden="true">{{ managerInitials() }}</span>
              <div class="tile__text">
                <span class="tile__label">Reports to</span>
                <span class="tile__value">
                  @if (e.managerId) {
                    <a [routerLink]="['/employees', e.managerId]">{{ n.person(e.managerId) }}</a>
                  } @else {
                    No manager (top of the organization)
                  }
                </span>
              </div>
              <span class="tile__aside">{{ reportsLabel() }}</span>
            </div>
          </div>
        </div>
      </section>

      @if (reports().length) {
        <section class="p-card p-wide" aria-labelledby="em-reports">
          <div class="p-card__head">
            <div>
              <h2 id="em-reports">Direct reports</h2>
              <p>{{ reportsLabel() }}</p>
            </div>
          </div>
          <ul class="reports p-card__body">
            @for (r of reports(); track r.id) {
              <li>
                <app-avatar [name]="r.name" [size]="32" />
                <span class="reports__text">
                  <a [routerLink]="['/employees', r.id]">{{ r.name }}</a>
                  <span>{{ r.title }}</span>
                </span>
              </li>
            }
          </ul>
        </section>
      }
    </div>
  `,
  styleUrl: './profile-tab.scss',
  styles: `
    // Job grade / reports-to summary rows under the organization details.
    .tiles {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-top: 16px;
    }
    .tile {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .tile--muted {
      border-color: transparent;
      background: var(--mat-sys-surface-container-low);
    }
    .tile__badge {
      display: grid;
      place-items: center;
      flex: none;
      width: 34px;
      height: 34px;
      border-radius: 50%;
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface);
      font-size: 11.5px;
      font-weight: 700;
    }
    .tile__badge--grade {
      border-radius: 9px;
      background: var(--app-color-primary);
      color: #fff;
    }
    .tile__text {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }
    .tile__label {
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .tile__value {
      font-size: 13px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .tile__value a {
      color: inherit;
      text-decoration: none;
    }
    .tile__value a:hover {
      color: var(--app-color-primary);
      text-decoration: underline;
    }
    .tile__aside {
      flex: none;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .reports {
      list-style: none;
      margin: 0;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
      gap: 10px 20px;
    }
    .reports li {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .reports__text {
      display: flex;
      flex-direction: column;
      min-width: 0;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .reports__text a {
      font-size: 13px;
      font-weight: 600;
      color: var(--mat-sys-on-surface);
      text-decoration: none;
    }
    .reports__text a:hover {
      color: var(--app-color-primary);
      text-decoration: underline;
    }
  `,
})
export class ProfileEmploymentTabComponent {
  protected readonly locationLabel = attendanceLocationLabel;

  readonly employee = input.required<Employee>();
  readonly org = input.required<OrgLookups>();
  /** The shift lookup (any signed-in user), so roles without attendance:View see the shift name. */
  private readonly shiftsApi = inject(ShiftLookupDataService);
  private readonly shifts = rxResource({ stream: () => this.shiftsApi.getLookup() });

  protected readonly tenure = computed(() => {
    const e = this.employee();
    return formatTenure(e.joiningDate, e.exitDate ?? todayIso());
  });

  protected readonly names = computed(() => {
    const o = this.org();
    return {
      company: nameMap(o.companies, (c) => c.name),
      branch: nameMap(o.branches, (b) => b.name),
      department: nameMap(o.departments, (d) => d.name),
      section: nameMap(o.sections, (s) => s.name),
      position: nameMap(o.positions, (p) => p.title),
      grade: nameMap(o.grades, (g) => `${g.code} · ${g.name}`),
      person: nameMap(o.employees, (e) => e.displayName),
    };
  });

  protected readonly shiftName = computed(() => {
    const id = this.employee().shiftId;
    const shift = safeValue(this.shifts)?.find((s) => s.id === id);
    return shift ? `${shift.name} · ${shift.startTime} – ${shift.endTime}` : '';
  });

  /** "Probation ended" once the date has passed, otherwise "Probation ends". */
  protected readonly probationLabel = computed(() => {
    const end = this.employee().probationEndDate;
    return end && end < todayIso() ? 'Probation ended' : 'Probation ends';
  });

  protected readonly grade = computed(
    () => this.org().grades.find((g) => g.id === this.employee().jobGradeId) ?? null,
  );

  protected readonly reportsLabel = computed(() => {
    const count = this.reports().length;
    return `${count} direct report${count === 1 ? '' : 's'}`;
  });

  protected readonly managerInitials = computed(() => {
    const id = this.employee().managerId;
    if (!id) {
      return '—';
    }
    return this.names()
      .person(id)
      .split(/\s+/)
      .filter((part) => /^[A-Za-z]/.test(part))
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('');
  });

  protected readonly reports = computed(() => {
    const o = this.org();
    const title = nameMap(o.positions, (p) => p.title);
    return o.employeeRecords
      .filter((e) => e.managerId === this.employee().id)
      .map((e) => ({ id: e.id, name: fullName(e), title: title(e.positionId) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
}
