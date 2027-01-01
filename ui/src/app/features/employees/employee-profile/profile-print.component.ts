import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Employee, fullName } from '../../../core/models/employee.models';
import { EmployeeDocumentDataService } from '../../../core/services/data/employee-extras-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { hasBankAccount, paymentMethodLabel } from '../../../core/utilities/payment-method';
import { formatTenure, todayIso, yearsBetween } from '../../../shared/utilities/date.util';
import { OrgLookups, nameMap } from '../../organization/organization-lookups';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';

/** The mark shown on a printed profile when the company has no logo of its own. */
const DEFAULT_LOGO = 'brand/apex-core-logo-light.svg';

/**
 * Print layout of an employee profile. It shows what the profile screen shows to this user: the
 * personal and bank sections only with `employees:ViewSensitive` / `employees:ViewBank`, and the
 * document list only with `employees:ViewSensitive`. Hidden data is never fetched or printed. The
 * account number is always masked.
 */
@Component({
  selector: 'app-profile-print',
  imports: [AppDatePipe],
  template: `
    @let e = employee();
    <header class="top">
      <div class="top__brand">
        <img class="top__logo" [src]="logoSrc()" alt="" />
        <div>
          <p class="top__org">{{ names().company(e.companyId) }}</p>
          <p class="top__product">{{ names().branch(e.branchId) }}</p>
        </div>
      </div>
      <div class="top__doc">
        <p class="top__kind">Employee profile</p>
        <p class="top__date">Printed on {{ today | appDate }}</p>
      </div>
    </header>

    <section class="identity" aria-label="Employee">
      @if (e.photoUrl) {
        <img class="identity__photo" [src]="e.photoUrl" alt="" />
      } @else {
        <span class="identity__photo identity__photo--initials" aria-hidden="true">{{
          initials()
        }}</span>
      }
      <div class="identity__text">
        <p class="identity__name">{{ name() }}</p>
        <p class="identity__role">
          {{ names().position(e.positionId) }} · {{ names().department(e.departmentId) }}
        </p>
        <p class="identity__meta">
          <span class="chip">{{ e.employeeCode }}</span>
          <span class="chip chip--status">{{ e.employmentStatus }}</span>
          <span class="chip">{{ e.employmentType }}</span>
        </p>
      </div>
    </section>

    <section class="block" aria-label="Employment">
      <h2>Employment</h2>
      <dl>
        <div>
          <dt>Employee code</dt>
          <dd>{{ e.employeeCode }}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>{{ e.employmentStatus }}</dd>
        </div>
        <div>
          <dt>Employment type</dt>
          <dd>{{ e.employmentType }}</dd>
        </div>
        <div>
          <dt>Joining date</dt>
          <dd>{{ e.joiningDate | appDate }} · {{ tenure() }}</dd>
        </div>
        @if (e.exitDate) {
          <div>
            <dt>Exit date</dt>
            <dd>{{ e.exitDate | appDate }}</dd>
          </div>
        }
        <div>
          <dt>Company</dt>
          <dd>{{ names().company(e.companyId) }}</dd>
        </div>
        <div>
          <dt>Branch</dt>
          <dd>{{ names().branch(e.branchId) }}</dd>
        </div>
        <div>
          <dt>Department</dt>
          <dd>{{ names().department(e.departmentId) }}</dd>
        </div>
        <div>
          <dt>Section</dt>
          <dd>{{ names().section(e.sectionId) }}</dd>
        </div>
        <div>
          <dt>Position</dt>
          <dd>{{ names().position(e.positionId) }}</dd>
        </div>
        <div>
          <dt>Job grade</dt>
          <dd>{{ names().grade(e.jobGradeId) }}</dd>
        </div>
        <div>
          <dt>Reporting manager</dt>
          <dd>{{ names().person(e.managerId) }}</dd>
        </div>
        <div>
          <dt>Work email</dt>
          <dd>{{ e.workEmail }}</dd>
        </div>
        <div>
          <dt>Salary payment</dt>
          <dd>{{ methodLabel() }}</dd>
        </div>
      </dl>
    </section>

    @if (canSensitive()) {
      <section class="block" aria-label="Personal information">
        <h2>Personal information</h2>
        <dl>
          <div>
            <dt>Gender</dt>
            <dd>{{ e.gender }}</dd>
          </div>
          <div>
            <dt>Date of birth</dt>
            <dd>{{ e.dateOfBirth | appDate }} ({{ age() }} yrs)</dd>
          </div>
          <div>
            <dt>Marital status</dt>
            <dd>{{ e.maritalStatus }}</dd>
          </div>
          <div>
            <dt>Nationality</dt>
            <dd>{{ e.nationality }}</dd>
          </div>
          <div>
            <dt>National ID / passport</dt>
            <dd>{{ e.nationalId }}</dd>
          </div>
          <div>
            <dt>Personal email</dt>
            <dd>{{ e.personalEmail || '—' }}</dd>
          </div>
          <div>
            <dt>Mobile phone</dt>
            <dd>{{ e.phone }}</dd>
          </div>
          <div>
            <dt>Alternate phone</dt>
            <dd>{{ e.alternatePhone || '—' }}</dd>
          </div>
          <div>
            <dt>Address</dt>
            <dd>{{ address() }}</dd>
          </div>
          <div>
            <dt>Emergency contact</dt>
            <dd>
              {{ e.emergencyContact.name }} ({{ e.emergencyContact.relationship }}) ·
              {{ e.emergencyContact.phone }}
            </dd>
          </div>
        </dl>
      </section>
    }

    @if (canBank()) {
      <section class="block" aria-label="Bank information">
        <h2>Bank information</h2>
        @if (hasAccount()) {
          <dl>
            <div>
              <dt>Bank</dt>
              <dd>{{ e.bank.bankName }}</dd>
            </div>
            <div>
              <dt>Branch</dt>
              <dd>{{ e.bank.branchName || '—' }}</dd>
            </div>
            <div>
              <dt>Account holder</dt>
              <dd>{{ e.bank.accountName }}</dd>
            </div>
            <div>
              <dt>Account number</dt>
              <dd>{{ maskedAccount() }}</dd>
            </div>
          </dl>
        } @else {
          <p>No bank account on file.</p>
        }
      </section>
    }

    @if (canSensitive() && documents.hasValue() ? documents.value() : undefined; as docs) {
      <section class="block" aria-label="Documents">
        <h2>Documents</h2>
        @if (docs.items.length) {
          <table class="print-table">
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">Title</th>
                <th scope="col">File</th>
                <th scope="col">Uploaded</th>
                <th scope="col">Expires</th>
              </tr>
            </thead>
            <tbody>
              @for (d of docs.items; track d.id) {
                <tr>
                  <td>{{ d.type }}</td>
                  <td>{{ d.title }}</td>
                  <td>{{ d.fileName }}</td>
                  <td>{{ d.uploadedOn | appDate }}</td>
                  <td>{{ d.expiryDate ? (d.expiryDate | appDate) : '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
        } @else {
          <p>No documents on file.</p>
        }
      </section>
    }

    <p class="note">Sample data only. This document is generated by a demonstration system.</p>
  `,
  styles: `
    :host {
      display: block;
      font-size: 11.5px;
      line-height: 1.4;
      color: #29272a;
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }
    p {
      margin: 0;
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin: 0 0 16px;
      padding: 0 0 12px;
      border-bottom: 3px solid #edb436;
    }
    .top__brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .top__logo {
      width: auto;
      max-width: 120px;
      height: 42px;
      object-fit: contain;
    }
    .top__org {
      font-size: 14px;
      font-weight: 700;
    }
    .top__product {
      margin-top: 1px;
      font-size: 11px;
      font-weight: 600;
      color: #c18812;
    }
    .top__doc {
      text-align: right;
    }
    .top__kind {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: #c18812;
    }
    .top__date {
      font-size: 10.5px;
      color: #6b665d;
    }
    .identity {
      display: flex;
      align-items: center;
      gap: 18px;
      margin: 0 0 20px;
      padding: 16px 18px;
      border: 1px solid #ecd9a6;
      border-left: 6px solid #edb436;
      border-radius: 8px;
      background: #fbf6e8;
      break-inside: avoid;
    }
    .identity__photo {
      flex: none;
      width: 72px;
      height: 72px;
      border-radius: 50%;
      object-fit: cover;
      border: 3px solid #fff;
      box-shadow: 0 0 0 2px #edb436 !important;
    }
    .identity__photo--initials {
      display: flex;
      align-items: center;
      justify-content: center;
      background: #edb436;
      color: #302101;
      font-size: 26px;
      font-weight: 700;
    }
    .identity__name {
      font-size: 22px;
      font-weight: 700;
      line-height: 1.2;
    }
    .identity__role {
      margin-top: 2px;
      font-size: 12.5px;
      color: #4a463f;
    }
    .identity__meta {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }
    .chip {
      padding: 2px 10px;
      border: 1px solid #c18812;
      border-radius: 999px;
      background: #fff;
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.04em;
    }
    .chip--status {
      background: #302101;
      border-color: #302101;
      color: #fff;
    }
    .block {
      margin: 0 0 16px;
      break-inside: avoid;
    }
    h2 {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 8px;
      padding-bottom: 5px;
      border-bottom: 1px solid #ecd9a6;
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #302101;
    }
    h2::before {
      content: '';
      width: 8px;
      height: 8px;
      border-radius: 2px;
      background: #edb436;
    }
    dl {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0 28px;
      margin: 0;
    }
    dl > div {
      padding: 5px 0;
      border-bottom: 1px solid #f0ebdf;
      break-inside: avoid;
    }
    dt {
      font-size: 9px;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #8a8376;
    }
    dd {
      margin: 1px 0 0;
      font-weight: 600;
    }
    .print-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 10.5px;
    }
    .print-table th {
      padding: 5px 8px;
      border: 0;
      background: #f6e9c3;
      color: #302101;
      font-size: 9px;
      letter-spacing: 0.08em;
      text-align: left;
      text-transform: uppercase;
    }
    .print-table td {
      padding: 5px 8px;
      border: 0;
      border-bottom: 1px solid #f0ebdf;
    }
    .note {
      margin: 18px 0 0;
      padding-top: 8px;
      border-top: 1px solid #ecd9a6;
      font-size: 9.5px;
      color: #8a8376;
    }
  `,
})
export class ProfilePrintComponent {
  readonly employee = input.required<Employee>();
  readonly org = input.required<OrgLookups>();
  /** Emitted once everything shown is loaded, so the host can open the print dialog. */
  readonly ready = output<void>();

  private readonly permissions = inject(PermissionService);
  protected readonly today = new Date();
  private readonly documentsApi = inject(EmployeeDocumentDataService);

  protected readonly canSensitive = computed(() => this.permissions.can('employees:ViewSensitive'));
  protected readonly canBank = computed(() => this.permissions.can('employees:ViewBank'));

  /** Metadata only, and only when the Documents tab is available to this user. */
  protected readonly documents = rxResource({
    params: () => (this.canSensitive() ? { id: this.employee().id } : undefined),
    stream: ({ params }) =>
      this.documentsApi.query({
        pageIndex: 0,
        pageSize: 200,
        filters: { employeeId: params.id },
        sort: { active: 'uploadedOn', direction: 'desc' },
      }),
  });

  /** The logo of the employee's company; the APEX mark without one, or when the picture cannot be loaded. */
  private readonly companyLogo = computed(
    () => this.org().companies.find((c) => c.id === this.employee().companyId)?.logoUrl || null,
  );
  private readonly logoFailed = signal(false);
  protected readonly logoSrc = computed(() =>
    this.logoFailed() ? DEFAULT_LOGO : (this.companyLogo() ?? DEFAULT_LOGO),
  );
  /** False while the company logo is still loading: the print dialog waits for it. */
  private readonly logoSettled = signal(false);

  protected readonly name = computed(() => fullName(this.employee()));
  protected readonly initials = computed(() => {
    const e = this.employee();
    return `${e.firstName.charAt(0)}${e.lastName.charAt(0)}`.toUpperCase();
  });
  protected readonly tenure = computed(() => {
    const e = this.employee();
    return formatTenure(e.joiningDate, e.exitDate ?? todayIso());
  });
  protected readonly age = computed(() => yearsBetween(this.employee().dateOfBirth, todayIso()));
  protected readonly names = computed(() => {
    const o = this.org();
    return {
      company: nameMap(o.companies, (c) => c.name),
      branch: nameMap(o.branches, (b) => b.name),
      department: nameMap(o.departments, (d) => d.name),
      section: nameMap(o.sections, (s) => s.name),
      position: nameMap(o.positions, (p) => p.title),
      grade: nameMap(o.grades, (g) => `${g.code} · ${g.name}`),
      person: nameMap(o.employees, (p) => p.displayName),
    };
  });
  protected readonly address = computed(() => {
    const a = this.employee().address;
    const place = [a.city, a.state].filter(Boolean).join(', ');
    return [a.line1, a.line2, [place, a.postalCode].filter(Boolean).join(' '), a.country]
      .filter(Boolean)
      .join(', ');
  });
  protected readonly methodLabel = computed(() =>
    paymentMethodLabel(this.employee().paymentMethod),
  );
  protected readonly hasAccount = computed(() => hasBankAccount(this.employee().bank));
  protected readonly maskedAccount = computed(
    () => `•••• •••• ${this.employee().bank.accountNumber.slice(-4)}`,
  );

  private announced = false;

  constructor() {
    // Load the company logo before the dialog opens: a picture that is still loading would print blank.
    effect(() => {
      const url = this.companyLogo();
      if (!url) {
        this.logoSettled.set(true);
        return;
      }
      const image = new Image();
      image.onload = () => this.logoSettled.set(true);
      image.onerror = () => {
        this.logoFailed.set(true);
        this.logoSettled.set(true);
      };
      image.src = url;
    });
    effect(() => {
      if (!this.announced && !this.documents.isLoading() && this.logoSettled()) {
        this.announced = true;
        this.ready.emit();
      }
    });
  }
}
