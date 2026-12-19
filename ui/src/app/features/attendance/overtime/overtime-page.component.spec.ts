import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { AuthService } from '../../../core/services/auth.service';
import { OvertimeDataService } from '../../../core/services/data/attendance-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { OvertimePageComponent } from './overtime-page.component';
import { overtimeBar, overtimeMinutes } from './overtime-utils';

async function settle(fixture: ComponentFixture<unknown>, rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 15));
    fixture.detectChanges();
  }
}

async function renderPage() {
  TestBed.configureTestingModule({
    imports: [MatDialogModule],
    providers: [
      provideRouter([]),
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      // The toast closes at once, so its Undo / timeout result arrives within the test.
      { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
    ],
  });
  const fixture = TestBed.createComponent(OvertimePageComponent);
  await settle(fixture);
  const el = fixture.nativeElement as HTMLElement;
  // "Waiting" beside the title: the pending entries.
  const pendingCount = () =>
    Number(
      [...el.querySelectorAll('.summary__item')]
        .find((i) => i.querySelector('.summary__label')?.textContent?.trim() === 'Waiting')
        ?.querySelector('.summary__value')
        ?.textContent?.trim(),
    );
  return { fixture, el, pendingCount };
}

describe('OvertimePageComponent', () => {
  afterEach(() => TestBed.inject(MatSnackBar).dismiss());

  it('opens on Pending, with the counts beside the title', async () => {
    const { el, pendingCount } = await renderPage();
    expect(el.querySelector('app-filter-chips')?.textContent).toContain('Status:');
    expect(el.querySelector('app-filter-chips')?.textContent).toContain('Pending');
    expect(el.querySelectorAll('.summary__item')).toHaveLength(4);
    const shown = Math.min(pendingCount(), 10); // first page
    expect(el.querySelector('app-list-pager .pager__range')?.textContent).toContain(
      String(pendingCount()),
    );
    expect(el.querySelectorAll('tr.ot-row')).toHaveLength(shown);
    // Every pending row can be decided, except the signed-in user's own (nobody approves their own).
    const me = TestBed.inject(AuthService).session()?.displayName;
    const undecidable = Array.from(el.querySelectorAll('tr.ot-row'))
      .filter((row) => !row.querySelector('.decide__approve'))
      .map((row) => row.querySelector('.who__name')?.textContent?.trim());
    expect(undecidable.every((name) => name === me)).toBe(true);
    expect(el.querySelectorAll('tr.ot-row .decide__approve').length).toBeGreaterThan(0);
  });

  it('shows an approval at once and can undo it before anything is sent', async () => {
    const { fixture, el, pendingCount } = await renderPage();
    const decide = vi.spyOn(TestBed.inject(OvertimeDataService), 'decide');
    const before = pendingCount();

    el.querySelector<HTMLButtonElement>('tr.ot-row .decide__approve')!.click();
    await settle(fixture, 2);
    expect(pendingCount()).toBe(before - 1);

    const undo = document.querySelector<HTMLButtonElement>('.mat-mdc-snack-bar-action');
    expect(undo?.textContent).toContain('Undo');
    undo!.click();
    await settle(fixture, 4);
    expect(pendingCount()).toBe(before);
    expect(decide).not.toHaveBeenCalled();
  });

  it('sends the approval when the Undo window closes', async () => {
    const { fixture, el, pendingCount } = await renderPage();
    const decide = vi.spyOn(TestBed.inject(OvertimeDataService), 'decide');
    const before = pendingCount();

    el.querySelector<HTMLButtonElement>('tr.ot-row .decide__approve')!.click();
    await settle(fixture, 2);
    TestBed.inject(MatSnackBar).dismiss();
    await settle(fixture, 4);
    expect(decide).toHaveBeenCalledWith(expect.any(Number), 'Approved', '');
    expect(pendingCount()).toBe(before - 1);
  });

  it('needs remarks to reject', async () => {
    const { fixture, el } = await renderPage();
    el.querySelector<HTMLButtonElement>('tr.ot-row .decide__reject')!.click();
    await settle(fixture, 2);
    const dialog = document.querySelector('app-overtime-details-dialog') as HTMLElement;
    const reject = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Reject'),
    )!;
    reject.click();
    await settle(fixture, 2);
    expect(dialog.textContent).toContain('Add a reason so the employee knows why.');
  });
});

describe('overtime helpers', () => {
  it('counts minutes, rolling past midnight', () => {
    expect(overtimeMinutes('18:00', '19:39')).toBe(99);
    expect(overtimeMinutes('22:00', '01:00')).toBe(180);
    expect(overtimeMinutes('', '19:00')).toBe(0);
  });

  it('places the overtime after the shift on one bar', () => {
    const bar = overtimeBar('18:00', '20:00', { startTime: '09:00', endTime: '18:00' });
    expect(bar.caption).toBe('Overtime after shift end');
    expect(bar.shift).toEqual({ left: 0, width: (9 / 11) * 100 });
    expect(bar.overtime.left).toBeCloseTo((9 / 11) * 100);
    expect(bar.overtime.width).toBeCloseTo((2 / 11) * 100);
  });

  it('keeps morning overtime next to a night shift that ended that morning', () => {
    const bar = overtimeBar('06:00', '08:00', { startTime: '22:00', endTime: '06:00' });
    expect(bar.caption).toBe('Overtime after shift end');
    expect(bar.overtime.left).toBeCloseTo(80);
  });

  it('shows only the overtime when the shift is unknown', () => {
    expect(overtimeBar('18:00', '20:00', null)).toEqual({
      shift: null,
      overtime: { left: 0, width: 100 },
      caption: '',
    });
  });
});
