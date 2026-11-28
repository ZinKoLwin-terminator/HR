import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { By } from '@angular/platform-browser';
import { Route, Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes as APP_ROUTES } from '../../app.routes';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { NAVIGATION, visibleNavigation } from '../../core/constants/navigation';
import { permissionGuard } from '../../core/guards/permission.guard';
import { CurrentUser, CurrentUserService } from '../../core/services/current-user.service';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { weightIsOff } from './assignments/assignment-view';
import { KpiCategoriesPageComponent } from './categories/kpi-categories-page.component';
import { PERFORMANCE_ROUTES } from './performance.routes';

describe('KPI assignments list', () => {
  it('highlights a total weight that is not exactly 100', () => {
    expect([60, 99.99, 100, 100.01].map((totalWeight) => weightIsOff({ totalWeight }))).toEqual([
      true,
      true,
      false,
      true,
    ]);
  });
});

describe('Performance routes and navigation', () => {
  const setupScreens = ['assignments', 'templates', 'categories', 'periods', 'rating-bands'];

  it('guards every setup screen with kpi-setup:View', () => {
    for (const path of setupScreens) {
      const route = PERFORMANCE_ROUTES.find((r) => r.path === path) as Route;
      expect(route.data?.['permission']).toBe('kpi-setup:View');
      expect(route.canActivate).toContain(permissionGuard);
      expect(route.title ?? route.children?.[0].title).toBeTruthy();
    }
  });

  it('lazily loads the module under /performance without a module-wide key', () => {
    const shell = APP_ROUTES.find((r) => r.path === '')!;
    const performance = shell.children!.find((r) => r.path === 'performance')!;
    expect(performance.loadChildren).toBeDefined();
    // Each screen names its key, so My KPIs (kpi:View) can join later without kpi-setup.
    expect(performance.data?.['permission']).toBeUndefined();
  });

  it('shows the setup entries only to a role that holds kpi-setup:View', () => {
    const labels = (held: string[]) =>
      visibleNavigation(NAVIGATION, (k) => held.includes(k)).flatMap((i) => [
        i.label,
        ...(i.children ?? []).map((c) => c.label),
      ]);
    const group = NAVIGATION.find((i) => i.label === 'Performance')!;
    expect(group.permission).toBe('kpi-setup:View');
    expect(group.children?.map((c) => c.label)).toEqual([
      'Dashboard',
      'My KPIs',
      'Reviews',
      'Reports',
      'Assignments',
      'Templates',
      'Categories',
      'Evaluation Periods',
      'Rating Bands',
    ]);
    expect(group.children?.slice(4).map((c) => c.route)).toEqual(
      setupScreens.map((s) => `/performance/${s}`),
    );
    expect(labels(['kpi-setup:View'])).toContain('Performance');
    expect(labels(['kpi-setup:View'])).toContain('Evaluation Periods');
    expect(labels(['kpi-setup:View'])).not.toContain('My KPIs');
    expect(labels(['kpi-setup:View'])).not.toContain('Reports');
    // The starter Employee role (kpi:View and kpi:Create): the group with My KPIs only.
    const employee = labels(['kpi:View', 'kpi:Create', 'dashboard:View']);
    expect(employee).toContain('Performance');
    expect(employee).toContain('Dashboard');
    expect(employee).toContain('My KPIs');
    expect(employee).toContain('Reports');
    expect(employee).not.toContain('Reviews');
    expect(employee).not.toContain('Assignments');
    expect(employee).not.toContain('Evaluation Periods');
  });
});

describe('Performance setup permission gating', () => {
  function user(permissions?: string[]): CurrentUser {
    return {
      id: 1,
      employeeId: null,
      displayName: 'Test User',
      email: 'test@example.test',
      jobTitle: '',
      roles: ['Tester'],
      permissions,
    };
  }

  async function open(permissions?: string[]) {
    TestBed.configureTestingModule({
      imports: [MatDialogModule],
      providers: [
        provideRouter([
          {
            path: 'performance',
            children: [
              {
                path: 'categories',
                data: { permission: 'kpi-setup:View' },
                canActivate: [permissionGuard],
                component: KpiCategoriesPageComponent,
              },
            ],
          },
          { path: 'forbidden', children: [] },
        ]),
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
        { provide: CurrentUserService, useValue: { current: signal(user(permissions)) } },
      ],
    });
    const harness = await RouterTestingHarness.create('/performance/categories');
    for (let i = 0; i < 6; i++) {
      await harness.fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 15));
      harness.detectChanges();
    }
    return harness;
  }

  const pageText = (harness: RouterTestingHarness) =>
    (harness.routeNativeElement as HTMLElement).textContent ?? '';
  const editButtons = (harness: RouterTestingHarness) =>
    harness.fixture.debugElement.queryAll(By.css('button[aria-label^="Edit "]'));

  it('shows Add and the Edit buttons to a role that holds every key', async () => {
    const harness = await open([
      'kpi-setup:View',
      'kpi-setup:Create',
      'kpi-setup:Edit',
      'kpi-setup:Delete',
    ]);
    expect(pageText(harness)).toContain('Add category');
    expect(editButtons(harness).length).toBeGreaterThan(0);
  });

  it('hides Add and Edit from a role that can only view, and still lists the categories', async () => {
    const harness = await open(['kpi-setup:View']);
    expect(pageText(harness)).not.toContain('Add category');
    expect(editButtons(harness).length).toBe(0);
    expect(harness.fixture.debugElement.queryAll(By.css('tr.row')).length).toBeGreaterThan(0);
  });

  it('sends a role without kpi-setup:View to /forbidden', async () => {
    await open(['kpi:View', 'kpi:Create']);
    expect(TestBed.inject(Router).url).toBe('/forbidden');
  });
});
