import { Component, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Employee } from '../../../../core/models/employee.models';
import { PermissionService } from '../../../../core/services/permission.service';
import {
  hasBankAccount,
  paymentMethodLabel,
  paymentMethodNote,
} from '../../../../core/utilities/payment-method';
import { todayIso, yearsBetween } from '../../../../shared/utilities/date.util';
import { AppDatePipe } from '../../../../shared/pipes/app-date.pipe';

@Component({
  selector: 'app-profile-overview-tab',
  imports: [AppDatePipe, MatButtonModule, MatIconModule],
  template: `
    @let e = employee();
    <div class="p-grid">
      @if (canSensitive()) {
        <section class="p-card" aria-labelledby="ov-personal">
          <div class="p-card__head"><h2 id="ov-personal">Personal information</h2></div>
          <dl class="kv p-card__body">
            <div>
              <dt>Full name</dt>
              <dd>{{ e.firstName }} {{ e.lastName }}</dd>
            </div>
            <div>
              <dt>Gender</dt>
              <dd>{{ e.gender }}</dd>
            </div>
            <div>
              <dt>Date of birth</dt>
              <dd>
                {{ e.dateOfBirth | appDate }}<span class="kv-sub">{{ age() }} yrs</span>
              </dd>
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
          </dl>
        </section>
      }

      <section class="p-card" aria-labelledby="ov-contact">
        <div class="p-card__head"><h2 id="ov-contact">Contact details</h2></div>
        <dl class="kv p-card__body">
          <div class="p-wide">
            <dt>Work email</dt>
            <dd>
              <a [href]="'mailto:' + e.workEmail">{{ e.workEmail }}</a>
            </dd>
          </div>
          @if (canSensitive()) {
            <div>
              <dt>Personal email</dt>
              <dd>
                @if (e.personalEmail) {
                  <a [href]="'mailto:' + e.personalEmail">{{ e.personalEmail }}</a>
                } @else {
                  <span class="kv-empty">Not set</span>
                }
              </dd>
            </div>
            <div>
              <dt>Mobile phone</dt>
              <dd>
                <a [href]="'tel:' + e.phone">{{ e.phone }}</a>
              </dd>
            </div>
            <div>
              <dt>Alternate phone</dt>
              <dd>
                @if (e.alternatePhone) {
                  <a [href]="'tel:' + e.alternatePhone">{{ e.alternatePhone }}</a>
                } @else {
                  <span class="kv-empty">Not set</span>
                }
              </dd>
            </div>
          }
        </dl>
      </section>

      @if (canSensitive()) {
        <section class="p-card" aria-labelledby="ov-address">
          <div class="p-card__head"><h2 id="ov-address">Address</h2></div>
          <dl class="kv p-card__body">
            <div class="p-wide">
              <dt>Address</dt>
              <dd>
                {{ e.address.line1 }}
                @if (e.address.line2) {
                  <br />{{ e.address.line2 }}
                }
              </dd>
            </div>
            <div>
              <dt>City</dt>
              <dd>{{ e.address.city }}</dd>
            </div>
            <div>
              <dt>State / region</dt>
              <dd>
                @if (e.address.state) {
                  {{ e.address.state }}
                } @else {
                  <span class="kv-empty">Not set</span>
                }
              </dd>
            </div>
            <div>
              <dt>Postal code</dt>
              <dd>
                @if (e.address.postalCode) {
                  {{ e.address.postalCode }}
                } @else {
                  <span class="kv-empty">Not set</span>
                }
              </dd>
            </div>
            <div>
              <dt>Country</dt>
              <dd>{{ e.address.country }}</dd>
            </div>
          </dl>
        </section>

        <section class="p-card" aria-labelledby="ov-emergency">
          <div class="p-card__head">
            <h2 id="ov-emergency">Emergency contact</h2>
            <a
              mat-stroked-button
              class="small-btn"
              [href]="'tel:' + e.emergencyContact.phone"
              [attr.aria-label]="'Call ' + e.emergencyContact.name"
            >
              <mat-icon>call</mat-icon>Call
            </a>
          </div>
          <dl class="kv p-card__body">
            <div>
              <dt>Name</dt>
              <dd>{{ e.emergencyContact.name }}</dd>
            </div>
            <div>
              <dt>Relationship</dt>
              <dd>{{ e.emergencyContact.relationship }}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>
                <a [href]="'tel:' + e.emergencyContact.phone">{{ e.emergencyContact.phone }}</a>
              </dd>
            </div>
          </dl>
        </section>
      }

      <!-- How salary is paid: the method with employees:View, the account only with ViewBank. -->
      <section class="p-card p-wide" aria-labelledby="ov-pay">
        <div class="p-card__head">
          <div>
            <h2 id="ov-pay">Salary payment</h2>
            <p>Sample data only. No real banking details are stored or used.</p>
          </div>
          @if (canBank() && hasAccount()) {
            <button
              mat-stroked-button
              class="small-btn"
              type="button"
              (click)="reveal.set(!reveal())"
              [attr.aria-pressed]="reveal()"
            >
              <mat-icon>{{ reveal() ? 'visibility_off' : 'visibility' }}</mat-icon>
              {{ reveal() ? 'Hide' : 'Show' }} account number
            </button>
          }
        </div>
        <dl class="kv kv--four p-card__body">
          <div class="p-wide">
            <dt>Payment method</dt>
            <dd>
              {{ methodLabel() }}
              @if (paymentNote(); as note) {
                <span class="kv-sub">{{ note }}</span>
              }
            </dd>
          </div>
          @if (canBank() && hasAccount()) {
            <div>
              <dt>Bank</dt>
              <dd>{{ e.bank.bankName }}</dd>
            </div>
            <div>
              <dt>Branch</dt>
              <dd>
                @if (e.bank.branchName) {
                  {{ e.bank.branchName }}
                } @else {
                  <span class="kv-empty">Not set</span>
                }
              </dd>
            </div>
            <div>
              <dt>Account holder</dt>
              <dd>{{ e.bank.accountName }}</dd>
            </div>
            <div>
              <dt>Account number</dt>
              <dd class="mono">{{ accountNumber() }}</dd>
            </div>
          }
        </dl>
      </section>
    </div>
  `,
  styleUrl: './profile-tab.scss',
  styles: `
    // Compact outlined button in a card header ("Call", "Show account number").
    .small-btn {
      --mat-button-outlined-container-height: 30px;
      --mat-button-outlined-horizontal-padding: 10px;
      font-size: 12px;
    }
    .small-btn mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .kv--four {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .mono {
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.02em;
    }
    @media (max-width: 899.98px) {
      .kv--four {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
  `,
})
export class ProfileOverviewTabComponent {
  readonly employee = input.required<Employee>();
  protected readonly reveal = signal(false);
  private readonly permissions = inject(PermissionService);
  /** Personal data and bank details need their own keys (UX only; the server enforces). */
  protected readonly canSensitive = computed(() => this.permissions.can('employees:ViewSensitive'));
  protected readonly canBank = computed(() => this.permissions.can('employees:ViewBank'));
  protected readonly age = computed(() => yearsBetween(this.employee().dateOfBirth, todayIso()));
  protected readonly hasAccount = computed(() => hasBankAccount(this.employee().bank));
  protected readonly methodLabel = computed(() =>
    paymentMethodLabel(this.employee().paymentMethod),
  );
  /** Says whether an account is on file only to a user who may see bank details. */
  protected readonly paymentNote = computed(() =>
    paymentMethodNote(this.employee().paymentMethod, this.canBank() ? this.hasAccount() : null),
  );
  protected readonly accountNumber = computed(() => {
    const number = this.employee().bank.accountNumber;
    return this.reveal() ? number : `•••• •••• ${number.slice(-4)}`;
  });
}
