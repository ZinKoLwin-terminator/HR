import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { AnnouncementInput } from '../../core/models/announcement.models';
import { AppError } from '../../core/models/common.models';
import {
  AnnouncementDataService,
  MyAnnouncementDataService,
} from '../../core/services/data/announcement-data.services';
import { NotificationDataService } from '../../core/services/data/activity-data.service';
import {
  announcementErrors,
  announcementFileProblem,
  fromLocalInput,
  toLocalInput,
} from '../../core/utilities/announcements';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';

const input = (changes: Partial<AnnouncementInput> = {}): AnnouncementInput => ({
  title: '  Office closed ',
  summary: 'Closed on Friday.',
  body: 'Line one\nLine two',
  category: 'Holiday',
  priority: 'Important',
  isPinned: false,
  requiresAck: true,
  appliesToAll: true,
  audience: [],
  expiresAt: null,
  ...changes,
});

async function failure(promise: Promise<unknown>): Promise<AppError> {
  return promise.then(
    () => {
      throw new Error('Expected an error');
    },
    (error: unknown) => error as AppError,
  );
}

describe('announcements in the demo', () => {
  let hr: AnnouncementDataService;
  let mine: MyAnnouncementDataService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    });
    hr = TestBed.inject(AnnouncementDataService);
    mine = TestBed.inject(MyAnnouncementDataService);
  });

  it('keeps a draft from the employee until it is published, then notifies', async () => {
    const draft = await firstValueFrom(hr.create(input()));
    expect(draft.title).toBe('Office closed');
    expect(draft.state).toBe('Draft');
    const before = (
      await firstValueFrom(mine.query({ pageIndex: 0, pageSize: 50, unreadOnly: false }))
    ).items;
    expect(before.some((a) => a.id === draft.id)).toBe(false);

    const published = await firstValueFrom(hr.publish(draft.id, null));
    expect(published.state).toBe('Published');
    const after = await firstValueFrom(
      mine.query({ pageIndex: 0, pageSize: 50, unreadOnly: true }),
    );
    expect(after.items.some((a) => a.id === draft.id && a.body === '')).toBe(true);
    const bell = await firstValueFrom(TestBed.inject(NotificationDataService).getNotifications());
    expect(bell.some((n) => n.link === `/my/announcements/${draft.id}`)).toBe(true);

    expect((await failure(firstValueFrom(hr.update(draft.id, input())))).code).toBe('Conflict');
    expect((await failure(firstValueFrom(hr.delete(draft.id)))).code).toBe('Conflict');
  });

  it('records the read and the confirmation once', async () => {
    const a = await firstValueFrom(hr.publish((await firstValueFrom(hr.create(input()))).id, null));
    await firstValueFrom(mine.markRead(a.id));
    await firstValueFrom(mine.acknowledge(a.id));
    const read = await firstValueFrom(mine.getById(a.id));
    expect(read.readAt).not.toBeNull();
    expect(read.acknowledgedAt).not.toBeNull();
    expect((await firstValueFrom(hr.getById(a.id))).acknowledgedCount).toBe(1);
    const unread = await firstValueFrom(
      mine.query({ pageIndex: 0, pageSize: 50, unreadOnly: true }),
    );
    expect(unread.items.some((x) => x.id === a.id)).toBe(false);
  });

  it('schedules for later, withdraws, and hides what is not for everybody', async () => {
    const later = new Date(Date.now() + 3_600_000).toISOString();
    const scheduled = await firstValueFrom(
      hr.publish((await firstValueFrom(hr.create(input()))).id, later),
    );
    expect(scheduled.state).toBe('Scheduled');
    expect((await firstValueFrom(hr.unschedule(scheduled.id))).state).toBe('Draft');

    const published = await firstValueFrom(hr.publish(scheduled.id, null));
    expect((await firstValueFrom(hr.withdraw(published.id))).state).toBe('Withdrawn');
    expect((await failure(firstValueFrom(mine.getById(published.id)))).code).toBe('NotFound');

    const nobody = await firstValueFrom(
      hr.create(
        input({ appliesToAll: false, audience: [{ kind: 'Employee', id: 99_999, name: 'X' }] }),
      ),
    );
    await firstValueFrom(hr.publish(nobody.id, null));
    expect((await failure(firstValueFrom(mine.getById(nobody.id)))).code).toBe('NotFound');
  });

  it('checks the fields and the files', () => {
    expect(Object.keys(announcementErrors(input({ title: ' ', appliesToAll: false })))).toEqual([
      'title',
      'audience',
    ]);
    expect(announcementFileProblem({ size: 10, type: 'application/pdf' }, true, [])).toBe(
      'A cover must be a PNG or JPEG picture.',
    );
    expect(announcementFileProblem({ size: 10, type: 'text/html' }, false, [])).toMatch(/Allowed/);
    expect(announcementFileProblem({ size: 10, type: 'image/png' }, false, [])).toBeNull();
    const iso = '2026-12-02T03:30:00.000Z';
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso);
    expect(fromLocalInput('')).toBeNull();
  });
});
