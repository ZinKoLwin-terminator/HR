import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormArray, FormGroup } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { RotationPattern } from '../../../core/models/attendance.models';
import { CurrentUser, CurrentUserService } from '../../../core/services/current-user.service';
import { RotationPatternDataService } from '../../../core/services/data/attendance-data.services';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { MOCK_SHIFTS } from '../../../mock-data/attendance/shifts.mock';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { todayIso } from '../../../shared/utilities/date.util';
import {
  RotationPatternDialogComponent,
  RotationPatternDialogData,
} from './rotation-pattern-dialog.component';
import { copyCode, copyName, previewWeeks } from './rotation-pattern-utils';
import { RotationPatternsPageComponent } from './rotation-patterns-page.component';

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

async function settle(fixture: ComponentFixture<unknown>, rounds = 4) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 15));
    fixture.detectChanges();
  }
}

const providers = (permissions?: string[]) => [
  provideRouter([]),
  provideMockDataServices(),
  { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
  { provide: CurrentUserService, useValue: { current: signal(user(permissions)) } },
  {
    provide: ActivatedRoute,
    useValue: { snapshot: { data: { permission: 'attendance:View' }, parent: null } },
  },
];

describe('RotationPatternsPageComponent', { timeout: 15_000 }, () => {
  function setup(permissions?: string[]) {
    TestBed.configureTestingModule({
      imports: [MatDialogModule],
      providers: [
        ...providers(permissions),
        { provide: UiNotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    });
    return TestBed.createComponent(RotationPatternsPageComponent);
  }

  it('lists the patterns with steps, cycle, status and in use', async () => {
    const fixture = setup();
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Rotation patterns');
    const rows = [...el.querySelectorAll<HTMLElement>('tr.pattern-row')].map((r) =>
      (r.textContent ?? '').replace(/\s+/g, ' '),
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('4ON2OFF');
    expect(rows[0]).toContain('SUP 4d');
    expect(rows[0]).toContain('Off 2d');
    expect(rows[0]).toContain('6 days');
    expect(rows[0]).toContain('Not used');
    expect(rows[1]).toContain('7A7B');
    expect(rows[1]).toContain('14 days');
  });

  it('offers Add pattern and the actions only with attendance:Edit', async () => {
    const shown = async (permissions: string[]) => {
      const fixture = setup(permissions);
      await settle(fixture);
      const el = fixture.nativeElement as HTMLElement;
      return {
        add: (el.textContent ?? '').includes('Add pattern'),
        menu: !!el.querySelector('button[aria-label="Actions for 7A7B"]'),
      };
    };
    expect(await shown(['attendance:View'])).toEqual({ add: false, menu: false });
    TestBed.resetTestingModule();
    expect(await shown(['attendance:View', 'attendance:Edit'])).toEqual({ add: true, menu: true });
  });

  it('deactivates and activates through a status-only change, and filters by status', async () => {
    const fixture = setup();
    await settle(fixture);
    const page = fixture.componentInstance as unknown as {
      setStatus(p: RotationPattern, s: RotationPattern['status']): void;
      status: { set(v: string): void };
      all(): RotationPattern[];
    };
    const api = TestBed.inject(RotationPatternDataService);
    const update = vi.spyOn(api, 'update');
    const target = page.all().find((p) => p.code === '7A7B')!;
    page.setStatus(target, 'Inactive');
    await settle(fixture);
    expect(update).toHaveBeenCalledWith(target.id, { status: 'Inactive' });
    page.status.set('Inactive');
    await settle(fixture, 2);
    const rows = (fixture.nativeElement as HTMLElement).querySelectorAll('tr.pattern-row');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('7A7B');
  });
});

describe('RotationPatternDialogComponent', { timeout: 15_000 }, () => {
  interface Internals {
    form: FormGroup;
    steps: FormArray<FormGroup>;
    preview(): { shift: { code: string } | null; isAnchor: boolean }[][];
    previewAnchor: { set(v: string): void };
    addStep(): void;
    removeStep(i: number): void;
    moveStep(i: number, offset: -1 | 1): void;
    copy(): void;
    submit(): void;
  }

  async function open(data: Partial<RotationPatternDialogData>) {
    const close = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        ...providers(),
        { provide: MatDialogRef, useValue: { close } },
        { provide: MAT_DIALOG_DATA, useValue: { pattern: null, shifts: MOCK_SHIFTS, ...data } },
      ],
    });
    const fixture = TestBed.createComponent(RotationPatternDialogComponent);
    await settle(fixture, 2);
    return {
      fixture,
      close,
      dialog: fixture.componentInstance as unknown as Internals,
      el: fixture.nativeElement as HTMLElement,
    };
  }

  it('edits steps (add, reorder, remove), previews four weeks and creates the pattern', async () => {
    const { fixture, dialog, close, el } = await open({});
    dialog.form.patchValue({ code: '2X1OFF', name: 'Two then off' });
    dialog.steps.at(0).patchValue({ shiftId: 'off', days: 1 });
    dialog.addStep();
    dialog.steps.at(1).patchValue({ shiftId: 2, days: 2 });
    // Off first, then WH-AM: move WH-AM up so the cycle starts with work.
    dialog.moveStep(1, -1);
    expect(dialog.steps.getRawValue().map((s) => s['shiftId'])).toEqual([2, 'off']);
    dialog.previewAnchor.set('2027-01-04'); // a Monday
    await settle(fixture, 2);

    const weeks = dialog.preview();
    expect(weeks).toHaveLength(4);
    expect(weeks[0].map((c) => c.shift?.code ?? 'Off')).toEqual([
      'WH-AM',
      'WH-AM',
      'Off',
      'WH-AM',
      'WH-AM',
      'Off',
      'WH-AM',
    ]);
    expect(weeks[0][0].isAnchor).toBe(true);
    expect(el.querySelectorAll('table.preview tbody tr')).toHaveLength(4);
    expect(el.textContent).toContain('Cycle: 3 days');
    // Keyboard reordering has labelled buttons.
    expect(el.querySelector('button[aria-label="Move step 2 up"]')).not.toBeNull();

    dialog.submit();
    await settle(fixture, 2);
    const saved = close.mock.calls[0][0].saved as RotationPattern;
    expect(saved).toMatchObject({ code: '2X1OFF', cycleDays: 3 });
    expect(saved.steps).toEqual([
      { sequence: 1, shiftId: 2, days: 2 },
      { sequence: 2, shiftId: null, days: 1 },
    ]);
  });

  it('asks for at least one working step and shows the server field errors', async () => {
    const { fixture, dialog, close, el } = await open({});
    dialog.form.patchValue({ code: '7A7B', name: 'Duplicate' });
    dialog.steps.at(0).patchValue({ shiftId: 'off', days: 2 });
    dialog.submit();
    await settle(fixture, 2);
    expect(close).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Add at least one working step.');

    dialog.steps.at(0).patchValue({ shiftId: 1, days: 2 });
    dialog.submit();
    await settle(fixture, 2);
    expect(close).not.toHaveBeenCalled();
    expect(dialog.form.controls['code'].errors).toEqual({ server: 'This code is already used.' });
  });

  it('locks the steps of a pattern in use and offers a copy instead', async () => {
    const used: RotationPattern = {
      id: 2,
      code: '4ON2OFF',
      name: 'Four on, two off',
      color: '#8a4fd1',
      status: 'Active',
      steps: [
        { sequence: 1, shiftId: 4, days: 4 },
        { sequence: 2, shiftId: null, days: 2 },
      ],
      cycleDays: 6,
      inUse: true,
    };
    const { fixture, dialog, close, el } = await open({ pattern: used });
    expect(dialog.steps.disabled).toBe(true);
    expect(el.textContent).toContain('This pattern is in use, so its steps cannot change.');
    expect(el.querySelector('button[aria-label="Move step 1 down"]')).toBeNull();
    dialog.copy();
    expect(close).toHaveBeenCalledWith({ copy: used });

    // A new name still saves, with the same steps.
    dialog.form.patchValue({ name: 'Renamed' });
    dialog.submit();
    await settle(fixture, 2);
    expect(close.mock.calls[1][0].saved).toMatchObject({ name: 'Renamed', cycleDays: 6 });
  });
});

describe('rotation pattern helpers', () => {
  it('suggests a free copy code and a copy name within the limits', () => {
    expect(copyCode('7A7B', ['7A7B', '7a7b-2'])).toBe('7A7B-3');
    expect(copyCode('X'.repeat(20), [])).toBe(`${'X'.repeat(18)}-2`);
    expect(copyName('n'.repeat(60))).toHaveLength(60);
    expect(copyName('Four on')).toBe('Four on (copy)');
  });

  it('builds the preview with the resolver from the Monday of the cycle start', () => {
    const weeks = previewWeeks(
      [
        { sequence: 1, shiftId: 1, days: 1 },
        { sequence: 2, shiftId: null, days: 1 },
      ],
      '2027-01-06', // a Wednesday
      [{ id: 1, code: 'A', name: 'A', color: '#000000', workDays: [1] }],
    );
    // Monday and Tuesday count backwards from Wednesday's day 1.
    expect(weeks[0].map((c) => c.shift?.code ?? 'Off')).toEqual([
      'A',
      'Off',
      'A',
      'Off',
      'A',
      'Off',
      'A',
    ]);
    expect(weeks[0][2].isAnchor).toBe(true);
    expect(previewWeeks([], todayIso(), [])).toEqual([]);
  });
});
