import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { CurrentUserService } from '../../core/services/current-user.service';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { DashboardComponent } from './dashboard.component';

describe('DashboardComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        provideRouter([]),
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    }).compileComponents();
  });

  it('renders the greeting, the key figures and every card from mock data', async () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 20));
    fixture.detectChanges();
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toMatch(/Good (morning|afternoon|evening), Su/);
    expect(el.querySelectorAll('.kpi')).toHaveLength(5);
    expect(el.textContent).toContain('Employees');
    expect(el.querySelector('app-attention-card')?.textContent).toContain('Needs your attention');
    expect(el.querySelector('app-attendance-card')?.textContent).toContain('present');
    expect(el.querySelector('app-payroll-summary-card')?.textContent).toContain('Net pay');
    expect(el.querySelectorAll('app-pending-leaves-card .row').length).toBe(5);
    expect(el.querySelector('app-upcoming-events-card')?.textContent).toContain('Coming up');
    expect(el.querySelector('app-quick-access-card a')).not.toBeNull();
  });
});

describe('DashboardComponent key figure links', () => {
  async function kpiHrefs(permissions: string[]): Promise<(string | null)[]> {
    const current = signal({
      id: 1,
      employeeId: null,
      displayName: 'Test User',
      email: 'test@example.test',
      jobTitle: '',
      roles: ['Tester'],
      permissions,
    });
    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        provideRouter([]),
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
        { provide: CurrentUserService, useValue: { current } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(DashboardComponent);
    for (let i = 0; i < 3; i++) {
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 20));
      fixture.detectChanges();
    }
    const kpis = (fixture.nativeElement as HTMLElement).querySelectorAll('.kpi');
    return [...kpis].slice(0, 4).map((kpi) => kpi.getAttribute('href'));
  }

  it('links a figure only to a page the role may open', async () => {
    // An employee: own attendance and leave, no employee list.
    expect(await kpiHrefs(['attendance:View', 'leave:View'])).toEqual([
      null,
      '/attendance/overview',
      '/leave/calendar',
      '/attendance/records',
    ]);
    TestBed.resetTestingModule();
    expect((await kpiHrefs(['employees:View']))[0]).toBe('/employees/list');
  });
});
