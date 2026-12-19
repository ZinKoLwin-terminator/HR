import { Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router } from '@angular/router';
import { catchError, forkJoin, of } from 'rxjs';
import { AppUser, Role } from '../../../core/models/settings.models';
import { SERVER_SESSION } from '../../../core/services/auth.service';
import {
  RoleDataService,
  UserDataService,
} from '../../../core/services/data/settings-data.services';
import { CrudPageComponent } from '../../../shared/components/crud/crud-page.component';
import { CrudPageConfig } from '../../../shared/components/crud/crud.models';
import { STATUS_OPTIONS } from '../../organization/organization-lookups';
import { safeValue } from '../../../shared/utilities/resource-value';

/** Roles and how many users hold each. Permissions are edited on the Permissions screen. */
@Component({
  selector: 'app-roles-page',
  imports: [CrudPageComponent, MatProgressBarModule],
  template: `
    @if (config(); as cfg) {
      <app-crud-page [config]="cfg" (changed)="lookups.reload()" />
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading roles" />
    }
  `,
})
export class RolesPageComponent {
  private readonly roles = inject(RoleDataService);
  private readonly usersApi = inject(UserDataService);
  private readonly router = inject(Router);
  private readonly apiMode = inject(SERVER_SESSION);
  protected readonly lookups = rxResource({
    // Each falls back to an empty list, so the list below always renders (with its own error).
    stream: () =>
      forkJoin({
        roles: this.roles.getAll().pipe(catchError(() => of([] as Role[]))),
        users: this.usersApi.getAll().pipe(catchError(() => of([] as AppUser[]))),
      }),
  });

  protected readonly config = computed<CrudPageConfig<Role> | null>(() => {
    const l = safeValue(this.lookups);
    if (!l) {
      return null;
    }
    const members = (r: Role) => l.users.filter((u) => u.roleId === r.id).length;
    return {
      title: 'Roles',
      description: this.apiMode
        ? 'Roles group users. Built-in roles cannot be renamed or deleted. Only HR Administrators can manage roles.'
        : 'Roles group users. Built-in roles cannot be renamed or deleted. Demo only: roles are not enforced.',
      entityLabel: 'Role',
      workspace: { plural: 'roles', hints: { total: 'Built-in and custom roles' } },
      service: this.roles,
      hasStatus: false,
      searchLabel: 'Search roles',
      defaultSort: { active: 'name', direction: 'asc' },
      filters: [{ key: 'status', label: 'Status', options: STATUS_OPTIONS }],
      nameOf: (r) => r.name,
      canDelete: (r) => !r.isSystem && members(r) === 0,
      extraActions: [
        {
          id: 'permissions',
          permission: 'View',
          label: 'Edit permissions',
          icon: 'tune',
          silent: true,
          run: (r) => {
            this.router.navigate(['/settings/permissions'], { queryParams: { role: r.id } });
            return of(null);
          },
          successMessage: () => '',
        },
      ],
      columns: [
        { key: 'name', header: 'Role', sortable: true },
        { key: 'description', header: 'Description', hideBelow: 'md' },
        {
          key: 'type',
          header: 'Type',
          hideBelow: 'sm',
          value: (r) => (r.isSystem ? 'Built-in' : 'Custom'),
        },
        {
          key: 'users',
          header: 'Users',
          type: 'number',
          align: 'end',
          value: members,
        },
        { key: 'status', header: 'Status', type: 'status', sortable: true },
      ],
      newItem: () => ({ status: 'Active' }),
      fields: [
        { key: 'name', label: 'Role name', type: 'text', required: true, maxLength: 40 },
        {
          key: 'status',
          label: 'Status',
          type: 'select',
          required: true,
          options: () => STATUS_OPTIONS,
        },
        {
          key: 'description',
          label: 'Description',
          type: 'textarea',
          maxLength: 200,
          fullWidth: true,
        },
      ],
    };
  });
}
