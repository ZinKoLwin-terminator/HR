import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Observable, Subject, of } from 'rxjs';
import { AppNotification } from '../core/models/activity.models';
import { AuthService } from '../core/services/auth.service';
import { CurrentUser } from '../core/services/current-user.service';
import { NotificationDataService } from '../core/services/data/activity-data.service';
import { ShellActionsService } from './shell-actions.service';

function user(id: number): CurrentUser {
  return { id, employeeId: id, displayName: `User ${id}`, email: '', jobTitle: '', roles: [] };
}

function notification(id: number, title: string): AppNotification {
  return {
    id,
    title,
    message: '',
    icon: 'info',
    link: null,
    timestamp: '2026-12-21T00:00:00.000Z',
    read: false,
  };
}

describe('ShellActionsService notifications', () => {
  const session = signal<CurrentUser | null>(null);
  const getNotifications = vi.fn<() => Observable<AppNotification[]>>();
  let service: ShellActionsService;

  /** Lets the resource see the changed session and settle. */
  async function settle(): Promise<void> {
    TestBed.tick();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  }

  const titles = () => service.notificationList().map((n) => n.title);

  beforeEach(async () => {
    session.set(user(1));
    getNotifications.mockReset();
    getNotifications.mockImplementation(() =>
      of([notification(session()!.id, `For user ${session()!.id}`)]),
    );
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { session } },
        { provide: NotificationDataService, useValue: { getNotifications } },
      ],
    });
    service = TestBed.inject(ShellActionsService);
    await settle();
  });

  it('shows the next person their own list after a sign-out and sign-in in the same tab', async () => {
    expect(titles()).toEqual(['For user 1']);

    session.set(null);
    await settle();
    session.set(user(2));
    await settle();

    expect(titles()).toEqual(['For user 2']);
    expect(service.unreadCount()).toBe(1);
  });

  it('drops the list at sign-out and asks for nothing while nobody is signed in', async () => {
    session.set(null);
    await settle();

    expect(titles()).toEqual([]);
    expect(service.unreadCount()).toBe(0);
    expect(getNotifications).toHaveBeenCalledTimes(1);
  });

  it('shows nothing of the previous person while the new list is still loading', async () => {
    const pending = new Subject<AppNotification[]>();
    getNotifications.mockReturnValue(pending);

    session.set(user(2));
    await settle();

    expect(titles()).toEqual([]);
  });

  it('ignores an answer for the previous person that arrives after the switch', async () => {
    const late = new Subject<AppNotification[]>();
    getNotifications.mockReturnValueOnce(late);
    session.set(user(2));
    await settle();
    session.set(user(3));
    await settle();

    late.next([notification(9, 'Late, for user 2')]);
    await settle();

    expect(titles()).toEqual(['For user 3']);
  });
});
