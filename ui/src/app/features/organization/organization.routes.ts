import { Type } from '@angular/core';
import { ResolveFn, Route, Routes } from '@angular/router';
import { permissionGuard } from '../../core/guards/permission.guard';
import { unsavedChangesGuard } from '../../core/guards/unsaved-changes.guard';
import {
  DepartmentDataService,
  JobGradeDataService,
  PositionDataService,
  SectionDataService,
} from '../../core/services/data/organization-data.services';
import { branchNameResolver } from './branches/branch-name.resolver';
import { companyNameResolver } from './companies/company-name.resolver';
import { recordNameResolver } from './record-name.resolver';

type LoadComponent = () => Promise<Type<unknown>>;

/**
 * The routes of an organization record type: the list, `new` (add page), `:id` (detail page,
 * named after the record in the breadcrumb and title) and `:id/edit` (edit page).
 */
function recordRoutes(r: {
  path: string;
  plural: string;
  singular: string;
  name: ResolveFn<string>;
  list: LoadComponent;
  detail: LoadComponent;
  form: LoadComponent;
}): Route {
  return {
    path: r.path,
    data: { breadcrumb: r.plural },
    children: [
      { path: '', title: r.plural, loadComponent: r.list },
      {
        path: 'new',
        title: `Add ${r.singular}`,
        data: { breadcrumb: `Add ${r.singular.toLowerCase()}`, permission: 'organization:Create' },
        canActivate: [permissionGuard],
        canDeactivate: [unsavedChangesGuard],
        loadComponent: r.form,
      },
      {
        path: ':id',
        // The record's name is the breadcrumb; re-read after an edit.
        resolve: { breadcrumb: r.name },
        runGuardsAndResolvers: 'always',
        children: [
          { path: '', title: r.name, loadComponent: r.detail },
          {
            path: 'edit',
            title: `Edit ${r.singular}`,
            data: { breadcrumb: 'Edit', permission: 'organization:Edit' },
            canActivate: [permissionGuard],
            canDeactivate: [unsavedChangesGuard],
            loadComponent: r.form,
          },
        ],
      },
    ],
  };
}

export const ORGANIZATION_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'companies' },
  {
    path: 'overview',
    title: 'Organization',
    data: { module: 'organization' },
    loadComponent: () =>
      import('../module-overview/module-overview.component').then((m) => m.ModuleOverviewComponent),
  },
  {
    path: 'companies',
    data: { breadcrumb: 'Companies' },
    children: [
      {
        path: '',
        title: 'Companies',
        loadComponent: () =>
          import('./companies/companies-page.component').then((m) => m.CompaniesPageComponent),
      },
      {
        path: 'new',
        title: 'Add Company',
        data: { breadcrumb: 'Add company', permission: 'organization:Create' },
        canActivate: [permissionGuard],
        canDeactivate: [unsavedChangesGuard],
        loadComponent: () =>
          import('./companies/company-edit.component').then((m) => m.CompanyEditComponent),
      },
      {
        path: ':id',
        // The company's name is both the breadcrumb and the title; re-read after an edit.
        resolve: { breadcrumb: companyNameResolver },
        runGuardsAndResolvers: 'always',
        children: [
          {
            path: '',
            title: companyNameResolver,
            loadComponent: () =>
              import('./companies/company-detail.component').then((m) => m.CompanyDetailComponent),
          },
          {
            path: 'edit',
            title: 'Edit Company',
            data: { breadcrumb: 'Edit', permission: 'organization:Edit' },
            canActivate: [permissionGuard],
            canDeactivate: [unsavedChangesGuard],
            loadComponent: () =>
              import('./companies/company-edit.component').then((m) => m.CompanyEditComponent),
          },
        ],
      },
    ],
  },
  {
    path: 'branches',
    data: { breadcrumb: 'Branches' },
    children: [
      {
        path: '',
        title: 'Branches',
        loadComponent: () =>
          import('./branches/branches-page.component').then((m) => m.BranchesPageComponent),
      },
      {
        path: 'new',
        title: 'Add Branch',
        data: { breadcrumb: 'Add branch', permission: 'organization:Create' },
        canActivate: [permissionGuard],
        canDeactivate: [unsavedChangesGuard],
        loadComponent: () =>
          import('./branches/branch-form-page.component').then((m) => m.BranchFormPageComponent),
      },
      {
        path: ':id',
        // The branch's name is the breadcrumb; re-read after an edit.
        resolve: { breadcrumb: branchNameResolver },
        runGuardsAndResolvers: 'always',
        children: [
          {
            path: '',
            title: branchNameResolver,
            loadComponent: () =>
              import('./branches/branch-detail.component').then((m) => m.BranchDetailComponent),
          },
          {
            path: 'edit',
            title: 'Edit Branch',
            data: { breadcrumb: 'Edit', permission: 'organization:Edit' },
            canActivate: [permissionGuard],
            canDeactivate: [unsavedChangesGuard],
            loadComponent: () =>
              import('./branches/branch-form-page.component').then(
                (m) => m.BranchFormPageComponent,
              ),
          },
        ],
      },
    ],
  },
  recordRoutes({
    path: 'departments',
    plural: 'Departments',
    singular: 'Department',
    name: recordNameResolver(DepartmentDataService, (d) => d.name, 'Department'),
    list: () =>
      import('./departments/departments-page.component').then((m) => m.DepartmentsPageComponent),
    detail: () =>
      import('./departments/department-detail.component').then((m) => m.DepartmentDetailComponent),
    form: () =>
      import('./departments/department-form.component').then((m) => m.DepartmentFormComponent),
  }),
  recordRoutes({
    path: 'sections',
    plural: 'Sections',
    singular: 'Section',
    name: recordNameResolver(SectionDataService, (x) => x.name, 'Section'),
    list: () => import('./sections/sections-page.component').then((m) => m.SectionsPageComponent),
    detail: () =>
      import('./sections/section-detail.component').then((m) => m.SectionDetailComponent),
    form: () => import('./sections/section-form.component').then((m) => m.SectionFormComponent),
  }),
  recordRoutes({
    path: 'positions',
    plural: 'Positions',
    singular: 'Position',
    name: recordNameResolver(PositionDataService, (p) => p.title, 'Position'),
    list: () =>
      import('./positions/positions-page.component').then((m) => m.PositionsPageComponent),
    detail: () =>
      import('./positions/position-detail.component').then((m) => m.PositionDetailComponent),
    form: () => import('./positions/position-form.component').then((m) => m.PositionFormComponent),
  }),
  recordRoutes({
    path: 'job-grades',
    plural: 'Job Grades',
    singular: 'Job grade',
    name: recordNameResolver(JobGradeDataService, (g) => `${g.code} · ${g.name}`, 'Job grade'),
    list: () =>
      import('./job-grades/job-grades-page.component').then((m) => m.JobGradesPageComponent),
    detail: () =>
      import('./job-grades/job-grade-detail.component').then((m) => m.JobGradeDetailComponent),
    form: () =>
      import('./job-grades/job-grade-form.component').then((m) => m.JobGradeFormComponent),
  }),
  {
    path: 'reporting-structure',
    title: 'Reporting Structure',
    data: { breadcrumb: 'Reporting Structure' },
    loadComponent: () =>
      import('./reporting-structure/reporting-structure.component').then(
        (m) => m.ReportingStructureComponent,
      ),
  },
];
