import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import {
  EmployeeBackground,
  EmployeeBackgroundUpdate,
  OWN_BACKGROUND_MESSAGE,
  WorkExperience,
} from '../../../core/models/employee-background.models';
import { ADMIN_ROLE_NAME } from '../../../core/models/settings.models';
import { CurrentUserService } from '../../../core/services/current-user.service';
import { EmployeeBackgroundDataService } from '../../../core/services/data/employee-background-data.service';
import { EmployeeDataService } from '../../../core/services/data/employee-data.service';
import { PermissionService } from '../../../core/services/permission.service';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { buildBackgroundSections } from './employee-background.config';
import {
  BackgroundForm,
  applyBackgroundErrors,
  backgroundFromForm,
  buildBackgroundForm,
  buildBackgroundRow,
  refillBackgroundForm,
} from './employee-background.form';
import { EmployeeFormPageComponent } from './employee-form-page.component';
import { EmployeeFormComponent } from './employee-form.component';

const SECTIONS = buildBackgroundSections();

const OLDER_JOB: WorkExperience = {
  id: null,
  companyName: 'Older Sample Co.',
  jobTitle: 'Clerk',
  startDate: '2010-01-01',
  endDate: '2012-12-31',
  responsibilities: '',
  reasonForLeaving: '',
};

const NEWER_JOB: WorkExperience = {
  id: null,
  companyName: 'Newer Sample Co.',
  jobTitle: 'Officer',
  startDate: '2013-01-01',
  endDate: '2015-12-31',
  responsibilities: '',
  reasonForLeaving: '',
};

/** What the API answers to a save: the jobs sorted newest first, each with its new id. */
function sortedLikeTheApi(
  employeeId: number,
  request: EmployeeBackgroundUpdate,
): EmployeeBackground {
  const ids = new Map([
    [OLDER_JOB.companyName, 21],
    [NEWER_JOB.companyName, 22],
  ]);
  return {
    ...request,
    employeeId,
    workExperience: request.workExperience
      .map((job) => ({ ...job, id: job.id ?? ids.get(job.companyName) ?? null }))
      .sort((a, b) => b.startDate.localeCompare(a.startDate)),
    checkInPermissions: [],
    version: 'v2',
  };
}

/** [company, id] of each work experience row, in form order. */
function jobIds(form: BackgroundForm): unknown[][] {
  return form.controls.workExperience.getRawValue().map((r) => [r['companyName'], r['id']]);
}

const BACKGROUND: EmployeeBackground = {
  employeeId: 3,
  family: [
    {
      id: 11,
      name: 'Sample Spouse',
      relationship: 'Spouse',
      dateOfBirth: null,
      occupation: '',
      phone: '',
      isDependent: true,
    },
  ],
  workExperience: [],
  qualifications: [
    {
      id: 12,
      type: 'Degree',
      name: 'B.Sc. (sample)',
      institution: 'Sample State University',
      fieldOfStudy: '',
      yearCompleted: 2012,
      grade: '',
    },
  ],
  checkInPermissions: [],
  version: 'v1',
};

describe('employee background form helpers', () => {
  it('turns the lists into FormArrays and back, keeping ids and the version', () => {
    const form = buildBackgroundForm(SECTIONS, BACKGROUND);
    expect(form.controls.family.length).toBe(1);
    form.controls.family.push(
      buildBackgroundRow(SECTIONS[0], { name: '  Sample Child ', relationship: 'Child' }),
    );
    const result = backgroundFromForm(form, SECTIONS, 'v1');
    expect(result.family).toEqual([
      BACKGROUND.family[0],
      {
        id: null,
        name: 'Sample Child',
        relationship: 'Child',
        dateOfBirth: null,
        occupation: '',
        phone: '',
        isDependent: false,
      },
    ]);
    expect(result.qualifications).toEqual(BACKGROUND.qualifications);
    expect(result.workExperience).toEqual([]);
    expect(result.version).toBe('v1');
  });

  it('checks the date range of a work experience row', () => {
    const row = buildBackgroundRow(SECTIONS[1], {
      companyName: 'Example Co.',
      jobTitle: 'Clerk',
      startDate: '2015-01-01',
      endDate: '2014-01-01',
    });
    expect(row.controls['endDate'].errors).toHaveProperty('dateRange');
    row.controls['endDate'].setValue('2016-01-01');
    expect(row.valid).toBe(true);
  });

  it('builds disabled rows for a read-only role', () => {
    const form = buildBackgroundForm(SECTIONS, BACKGROUND, true);
    expect(form.controls.family.at(0).disabled).toBe(true);
    expect(form.invalid).toBe(false);
  });

  it('rebuilds the rows from a saved background in its order, in the same form group', () => {
    const form = buildBackgroundForm(SECTIONS, BACKGROUND);
    form.controls.workExperience.push(buildBackgroundRow(SECTIONS[1], { ...OLDER_JOB }));
    form.controls.workExperience.push(buildBackgroundRow(SECTIONS[1], { ...NEWER_JOB }));
    form.markAsDirty();
    const events: unknown[] = [];
    form.events.subscribe((event) => events.push(event));

    const saved = sortedLikeTheApi(3, backgroundFromForm(form, SECTIONS, 'v1'));
    refillBackgroundForm(form, SECTIONS, saved);

    expect(events.length).toBeGreaterThan(0); // subscribers to the group hear about it
    expect(form.controls.workExperience.parent).toBe(form);
    expect(jobIds(form)).toEqual([
      [NEWER_JOB.companyName, 22],
      [OLDER_JOB.companyName, 21],
    ]);
    expect(form.controls.family.at(0).controls['id'].value).toBe(11);
    expect(form.dirty).toBe(false);
  });

  it('puts server errors on the row fields and returns the rest', () => {
    const form: BackgroundForm = buildBackgroundForm(SECTIONS, BACKGROUND);
    const rest = applyBackgroundErrors(form, {
      'family.0.name': 'Name is required.',
      family: 'Add at most 20 family members.',
    });
    expect(form.get('family.0.name')?.errors).toEqual({ server: 'Name is required.' });
    expect(rest).toEqual(['Add at most 20 family members.']);
  });
});

describe('employee form background sections', () => {
  async function settle(fixture: ComponentFixture<unknown>, rounds = 6) {
    for (let i = 0; i < rounds; i++) {
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 15));
      fixture.detectChanges();
    }
    await fixture.whenStable();
  }

  function configure(granted?: (key: string) => boolean) {
    TestBed.configureTestingModule({
      imports: [MatDialogModule],
      providers: [
        provideRouter([]),
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
        ...(granted
          ? [
              {
                provide: PermissionService,
                useValue: {
                  restricted: signal(true),
                  can: granted,
                  canIn: (m: string, a: string) => granted(`${m}:${a}`),
                  canAny: (keys: string[]) => keys.some(granted),
                },
              },
            ]
          : []),
      ],
    });
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  }

  async function openForm(id?: string) {
    const fixture = TestBed.createComponent(EmployeeFormPageComponent);
    if (id) fixture.componentRef.setInput('id', id);
    await settle(fixture);
    const form = fixture.debugElement.query(By.directive(EmployeeFormComponent));
    const internals = form.componentInstance as unknown as {
      backgroundForm: BackgroundForm;
      submit(): void;
      hasUnsavedChanges(): boolean;
    };
    return { fixture, internals, el: fixture.nativeElement as HTMLElement };
  }

  it('shows each row as a fieldset and saves added rows with the employee', async () => {
    configure();
    const api = TestBed.inject(EmployeeBackgroundDataService);
    const before = await firstValueFrom(api.get(3));
    const { fixture, internals, el } = await openForm('3');

    const family = el.querySelector('#sec-family')!;
    expect(family.querySelector('legend')?.textContent?.trim()).toBe('Family member 1');
    expect(
      family.querySelector(`button[aria-label="Remove family member 1: ${before.family[0].name}"]`),
    ).not.toBeNull();

    const add = [...family.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Add family member'),
    )!;
    add.click();
    await settle(fixture, 2);
    expect(internals.hasUnsavedChanges()).toBe(true);
    expect(family.querySelectorAll('fieldset')).toHaveLength(before.family.length + 1);
    expect(family.querySelector('.bg-live')?.textContent).toContain(
      `Family member ${before.family.length + 1} added.`,
    );
    // Focus moves to the first field of the new row.
    const added = family.querySelectorAll('fieldset')[before.family.length];
    expect(added.contains(document.activeElement)).toBe(true);

    const row = internals.backgroundForm.controls.family.at(before.family.length);
    row.patchValue({ name: 'Sample Cousin', relationship: 'Other' });
    internals.submit();
    await settle(fixture);

    const after = await firstValueFrom(api.get(3));
    expect(after.family.map((f) => f.name)).toEqual([
      ...before.family.map((f) => f.name),
      'Sample Cousin',
    ]);
    expect(after.version).not.toBe(before.version);
  }, 30_000); // the first test of the file renders the whole form cold: slow on a busy machine

  it('blocks the save while a background row is invalid', async () => {
    configure();
    const { fixture, internals, el } = await openForm('3');
    const before = await firstValueFrom(TestBed.inject(EmployeeBackgroundDataService).get(3));
    internals.backgroundForm.controls.workExperience.push(buildBackgroundRow(SECTIONS[1]));
    internals.submit();
    await settle(fixture, 2);
    expect(el.querySelector('.form-banner')?.textContent).toContain('your attention');
    expect(await firstValueFrom(TestBed.inject(EmployeeBackgroundDataService).get(3))).toEqual(
      before,
    );
  });

  it('gives each row its own id when the server returns the rows in another order', async () => {
    configure();
    const save = vi
      .spyOn(TestBed.inject(EmployeeBackgroundDataService), 'save')
      .mockImplementation((employeeId, request) => of(sortedLikeTheApi(employeeId, request)));
    const { fixture, internals, el } = await openForm('3');
    const rows = internals.backgroundForm.controls.workExperience;
    rows.clear();
    rows.push(buildBackgroundRow(SECTIONS[1], { ...OLDER_JOB }));
    rows.push(buildBackgroundRow(SECTIONS[1], { ...NEWER_JOB }));
    rows.markAsDirty();
    await settle(fixture, 2);

    internals.submit();
    await settle(fixture);

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][1].workExperience.map((job) => job.companyName)).toEqual([
      OLDER_JOB.companyName,
      NEWER_JOB.companyName,
    ]);
    // Each row carries the id the server gave its own content, not the id at its old position.
    expect(jobIds(internals.backgroundForm)).toEqual([
      [NEWER_JOB.companyName, 22],
      [OLDER_JOB.companyName, 21],
    ]);
    expect(internals.backgroundForm.dirty).toBe(false);
    // The rebuilt rows are rendered in the saved order.
    const section = el.querySelector('#sec-work-experience')!;
    expect(section.querySelectorAll('fieldset')).toHaveLength(2);
    expect(
      section.querySelector(
        `button[aria-label="Remove work experience 1: ${NEWER_JOB.companyName}"]`,
      ),
    ).not.toBeNull();
    expect(
      section.querySelector(
        `button[aria-label="Remove work experience 2: ${OLDER_JOB.companyName}"]`,
      ),
    ).not.toBeNull();
  });

  it('is read-only without employees:EditSensitive', async () => {
    configure((key) => key !== 'employees:EditSensitive');
    const { el, internals } = await openForm('3');
    expect(el.querySelector('#sec-family')).not.toBeNull();
    expect(el.textContent).toContain('Your role can view this but not change it.');
    expect(el.querySelector('#sec-family button[aria-label^="Remove"]')).toBeNull();
    expect(internals.backgroundForm.controls.family.at(0).disabled).toBe(true);
  });

  it('is read-only on the signed-in user own record and never saves it, whatever the role', async () => {
    configure();
    const user = TestBed.inject(CurrentUserService);
    const session = user.current();
    vi.spyOn(user, 'current').mockReturnValue({
      ...session,
      employeeId: 3,
      roles: [ADMIN_ROLE_NAME],
    });
    const update = vi.spyOn(TestBed.inject(EmployeeDataService), 'update');
    const save = vi.spyOn(TestBed.inject(EmployeeBackgroundDataService), 'save');
    const { fixture, el, internals } = await openForm('3');

    const family = el.querySelector('#sec-family')!;
    expect(family.textContent).toContain(OWN_BACKGROUND_MESSAGE);
    expect(el.querySelector('#sec-qualifications')?.textContent).toContain(OWN_BACKGROUND_MESSAGE);
    expect(el.textContent).not.toContain('Your role can view this but not change it.');
    expect(family.querySelector('button[aria-label^="Remove"]')).toBeNull();
    expect(
      [...family.querySelectorAll('button')].some((b) => b.textContent?.includes('Add family')),
    ).toBe(false);
    expect(internals.backgroundForm.controls.family.at(0).disabled).toBe(true);

    // Even with the background marked changed, saving the employee sends no background.
    internals.backgroundForm.markAsDirty();
    internals.submit();
    await settle(fixture);
    expect(update).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });

  it('is left out without employees:ViewSensitive', async () => {
    configure((key) => key !== 'employees:ViewSensitive' && key !== 'employees:EditSensitive');
    const get = vi.spyOn(TestBed.inject(EmployeeBackgroundDataService), 'get');
    const { el } = await openForm('3');
    expect(el.querySelector('#sec-family')).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });
});
