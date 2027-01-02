import { Component, computed, inject } from '@angular/core';
import { PasswordResetRequest } from '../../../core/models/settings.models';
import { PasswordResetRequestDataService } from '../../../core/services/data/settings-data.services';
import { CrudPageComponent } from '../../../shared/components/crud/crud-page.component';
import { CrudPageConfig } from '../../../shared/components/crud/crud.models';

const STATUS_OPTIONS = ['Pending', 'Completed', 'Rejected'].map((s) => ({ value: s, label: s }));

/**
 * The "forgot password" requests people made from the web or mobile sign-in page. An administrator
 * sets a new password (and tells the person in private) or rejects the request. The list is read-only:
 * requests are made from the sign-in pages and are kept for the record.
 */
@Component({
  selector: 'app-password-reset-requests-page',
  imports: [CrudPageComponent],
  template: `<app-crud-page [config]="config()" />`,
})
export class PasswordResetRequestsPageComponent {
  private readonly requests = inject(PasswordResetRequestDataService);

  protected readonly config = computed<CrudPageConfig<PasswordResetRequest>>(() => ({
    title: 'Password Reset Requests',
    description:
      'People who forgot their password ask here. Set a new password and give it to them in person; it is never shown again.',
    entityLabel: 'Request',
    workspace: { plural: 'requests', compact: true },
    service: this.requests,
    hasStatus: false,
    canCreate: false,
    canEdit: () => false,
    canDelete: () => false,
    searchLabel: 'Search by employee code, phone or name',
    filters: [{ key: 'status', label: 'Status', options: STATUS_OPTIONS }],
    nameOf: (r) => r.displayName || r.requestedIdentifier,
    extraActions: [
      {
        id: 'set-password',
        label: 'Set new password',
        icon: 'password',
        visible: (r) => r.canReset,
        prompt: {
          title: 'Set a new password',
          message: (r) =>
            `New password for ${r.displayName} (${r.employeeCode}). Their open sessions end. Tell them the password in person.`,
          label: 'New password',
          required: true,
          confirmText: 'Set password',
          maxLength: 128,
          secret: true,
        },
        run: (r, password) => this.requests.complete(r.id, password),
        successMessage: (r) => `Password set for ${r.displayName}. Give it to them in person.`,
      },
      {
        id: 'reject',
        label: 'Reject',
        icon: 'block',
        destructive: true,
        visible: (r) => r.status === 'Pending',
        prompt: {
          title: 'Reject request?',
          message: (r) =>
            `Close the request from ${r.requestedIdentifier} without changing anything.`,
          label: 'Note (optional)',
          required: false,
          confirmText: 'Reject',
          maxLength: 300,
        },
        run: (r, note) => this.requests.reject(r.id, note),
        successMessage: () => 'Request rejected.',
      },
    ],
    columns: [
      {
        key: 'displayName',
        header: 'Employee',
        value: (r) => r.displayName || 'No matching account',
        subtitle: (r) => r.employeeCode || undefined,
      },
      {
        key: 'requestedIdentifier',
        header: 'Entered',
        nowrap: true,
        value: (r) =>
          `${r.requestedIdentifier} (${r.identifierType === 'Phone' ? 'phone' : 'code'})`,
      },
      { key: 'channel', header: 'From', hideBelow: 'md', nowrap: true },
      { key: 'requestedOn', header: 'Requested', nowrap: true },
      { key: 'status', header: 'Status', type: 'status' },
      { key: 'resolvedByName', header: 'Answered by', hideBelow: 'lg' },
    ],
    newItem: () => ({}),
    fields: [
      { key: 'displayName', label: 'Employee', type: 'text', detailsOnly: true },
      { key: 'employeeCode', label: 'Employee code', type: 'text', detailsOnly: true },
      { key: 'phone', label: 'Phone', type: 'text', detailsOnly: true },
      {
        key: 'requestedIdentifier',
        label: 'Entered by the person',
        type: 'text',
        detailsOnly: true,
      },
      { key: 'channel', label: 'Requested from', type: 'text', detailsOnly: true },
      { key: 'requestedOn', label: 'Requested on', type: 'text', detailsOnly: true },
      { key: 'resolvedOn', label: 'Answered on', type: 'text', detailsOnly: true },
      { key: 'status', label: 'Status', type: 'text', detailsOnly: true },
      { key: 'resolvedByName', label: 'Answered by', type: 'text', detailsOnly: true },
      { key: 'note', label: 'Note', type: 'text', detailsOnly: true },
    ],
  }));
}
