import { Browser, expect, Locator, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  chooseFilter,
  commandSent,
  dialog,
  findRow,
  flow,
  loaded,
  openSelect,
  requireWrites,
  RUN_ID,
  rows,
  step,
} from './helpers';
import { SESSION_FILE } from './session';

/**
 * Announcements on the real system (UI → API → local database), signed in as Su Myat Noe (EMP002,
 * HR Administrator). Every announcement of a run has the run id in its title and is for one person
 * only: Su Myat Noe herself (so she gets the notification and reads it under My Announcements) or
 * Hnin Ei Phyu (EMP006, who has no sign-in account, so nobody is notified). Nothing is ever
 * published for everybody.
 *
 * ANN-RS-01 publishes one for Su Myat Noe, reads and confirms it; ANN-RS-02 pins, unpins and
 * withdraws it. ANN-RS-03 checks the form rules and publishes one for EMP006, then withdraws it.
 * ANN-RS-04 (files) and ANN-RS-05 (scheduling) delete their drafts. ANN-RS-06 waits for the
 * background publisher and for an expiry (real clock, about three minutes) and withdraws both. A
 * published announcement cannot be deleted (only withdrawn), so four withdrawn announcements of
 * each run stay.
 *
 * A safety net (afterAll) deletes this run's drafts, takes a scheduled one back to draft and deletes
 * it, and withdraws a published one, if a test stopped half-way.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 20.
 */

const ME = { code: 'EMP002', name: 'Su Myat Noe' };
const OTHER = { code: 'EMP006', name: 'Hnin Ei Phyu' };
const TITLE = {
  notice: `RS Notice ${RUN_ID}`,
  scope: `RS Other person ${RUN_ID}`,
  files: `RS Files ${RUN_ID}`,
  later: `RS Later ${RUN_ID}`,
};
const SUMMARY = `Fictional test announcement ${RUN_ID}.`;
const BODY = `Line one of a fictional notice.\nLine two, ${RUN_ID}.`;

/** Tiny generated files: a minimal PDF and a 1×1 PNG. Fictional content only. */
const PDF = Buffer.from(
  `%PDF-1.4\n% fictional ${RUN_ID}\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n` +
    '2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const FILE_HINT = 'Allowed: PDF, PNG or JPEG, up to 10 MB each, at most 5 files.';

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

interface AnnouncementDto {
  id: number;
  title: string;
  summary: string;
  state: string;
  isPinned: boolean;
  requiresAck: boolean;
  publishAt: string | null;
  publishedBy: string | null;
  audience: { kind: string; id: number; name: string | null }[];
  files: { id: number; fileName: string; isCover: boolean; sizeBytes: number }[];
  recipientCount: number;
  readCount: number;
  acknowledgedCount: number;
  rowVersion: string;
}
interface ListItem {
  id: number;
  title: string;
  state: string;
  rowVersion: string;
}
interface Paged<T> {
  items: T[];
  total: number;
}
interface NotificationDto {
  id: number;
  title: string;
  message: string;
  icon: string;
  link: string | null;
  read: boolean;
}
interface MyAnnouncementDto {
  id: number;
  title: string;
  readAt: string | null;
  acknowledgedAt: string | null;
  files: { id: number; fileName: string }[];
}

/** Calls the API from inside the signed-in app: preconditions, refusals and the safety net. */
async function api<T = unknown>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: T; text: string }> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const xsrf = decodeURIComponent(
        /(?:^|; )XSRF-TOKEN=([^;]*)/.exec(document.cookie)?.[1] ?? '',
      );
      const response = await fetch(path, {
        method,
        headers: { 'content-type': 'application/json', 'X-XSRF-TOKEN': xsrf },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      return {
        status: response.status,
        json: (response.ok && text ? JSON.parse(text) : null) as never,
        text,
      };
    },
    { method, path, body },
  );
}

/** Sends a file to the API as the screen does (multipart: file, rowVersion, cover). */
async function uploadFile(
  page: Page,
  id: number,
  rowVersion: string,
  file: { name: string; type: string; base64: string },
  cover: boolean,
): Promise<{ status: number; text: string }> {
  return page.evaluate(
    async ({ id, rowVersion, file, cover }) => {
      const xsrf = decodeURIComponent(
        /(?:^|; )XSRF-TOKEN=([^;]*)/.exec(document.cookie)?.[1] ?? '',
      );
      const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
      const form = new FormData();
      form.append('rowVersion', rowVersion);
      form.append('cover', String(cover));
      form.append('file', new Blob([bytes], { type: file.type }), file.name);
      const response = await fetch(`/api/announcements/${id}/files`, {
        method: 'POST',
        headers: { 'X-XSRF-TOKEN': xsrf },
        body: form,
      });
      return { status: response.status, text: await response.text() };
    },
    { id, rowVersion, file, cover },
  );
}

const detail = async (page: Page, id: number) =>
  (await api<AnnouncementDto>(page, 'GET', `/api/announcements/${id}`)).json;

/** This run's announcements (the run id is in every title). */
async function ofThisRun(page: Page): Promise<ListItem[]> {
  const found = await api<Paged<ListItem>>(
    page,
    'GET',
    `/api/announcements/query?pageIndex=0&pageSize=100&search=${encodeURIComponent(RUN_ID)}`,
  );
  return found.json?.items ?? [];
}

/** The signed-in user's notifications about one announcement. */
async function notificationsAbout(page: Page, id: number): Promise<NotificationDto[]> {
  const all = await api<Paged<NotificationDto>>(
    page,
    'GET',
    '/api/notifications/query?pageIndex=0&pageSize=200',
  );
  return (all.json?.items ?? []).filter((n) => n.link === `/my/announcements/${id}`);
}

async function employeeId(page: Page, code: string): Promise<number> {
  const found = await api<Paged<{ id: number; employeeCode: string }>>(
    page,
    'GET',
    `/api/employees/lookup?pageIndex=0&pageSize=20&search=${code}`,
  );
  const employee = found.json?.items.find((e) => e.employeeCode === code);
  if (!employee) throw new Error(`Employee ${code} not found`);
  return employee.id;
}

/** A date and time as a `datetime-local` value, in the browser's (and this machine's) time zone. */
const localInput = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` +
  `T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Days from today at a given hour, local time. */
const daysFromNow = (days: number, hour: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d;
};

/** Records the requests the screen sends to an API path, to prove that nothing was sent. */
function trackPosts(page: Page, pattern: RegExp): string[] {
  const sent: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== 'GET' && pattern.test(path)) sent.push(`${request.method()} ${path}`);
  });
  return sent;
}

async function choose(page: Page, label: string, option: string) {
  await openSelect(page.getByRole('combobox', { name: label }));
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Chooses "Chosen groups or people" and adds one person through the picker. */
async function addPerson(page: Page, person: { code: string; name: string }) {
  await page.getByRole('radio', { name: 'Chosen groups or people' }).check();
  await page.getByRole('combobox', { name: 'Add a person' }).fill(person.code);
  await page.getByRole('option', { name: new RegExp(`^${person.code} · ${person.name}`) }).click();
  await expect(page.getByRole('list', { name: 'Chosen' })).toContainText(
    `Employee: ${person.name} (${person.code})`,
  );
}

/** Opens the new form once its organisation lookup has loaded. */
async function openNewForm(page: Page) {
  await page.goto('/announcements/new');
  await loaded(page);
  await expect(page.getByRole('heading', { name: 'New announcement' })).toBeVisible();
}

/** Fills the texts of the form. */
async function fillTexts(page: Page, title: string) {
  await page.getByRole('textbox', { name: 'Title' }).fill(title);
  await page.getByRole('textbox', { name: 'Summary' }).fill(SUMMARY);
  await page.getByRole('textbox', { name: 'Message' }).fill(BODY);
}

/** Saves a new draft on the screen and returns its id (the edit page opens). */
async function saveNewDraft(page: Page): Promise<number> {
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Draft saved. Publish it from its page.')).toBeVisible();
  await expect(page).toHaveURL(/\/announcements\/\d+\/edit$/);
  await loaded(page);
  await expect(page.getByRole('heading', { name: 'Edit announcement' })).toBeVisible();
  return Number(/\/announcements\/(\d+)\/edit/.exec(page.url())![1]);
}

/** Creates a draft for one person through the API (a precondition, not the flow under test). */
async function createDraft(
  page: Page,
  title: string,
  targetCode: string,
  changes: Record<string, unknown> = {},
): Promise<AnnouncementDto> {
  const created = await api<AnnouncementDto>(page, 'POST', '/api/announcements', {
    title,
    summary: SUMMARY,
    body: BODY,
    category: 'General',
    priority: 'Normal',
    isPinned: false,
    requiresAck: false,
    appliesToAll: false,
    audience: [{ kind: 'Employee', id: await employeeId(page, targetCode) }],
    expiresAt: null,
    ...changes,
  });
  expect(created.status, created.text).toBe(201);
  return created.json;
}

/** Opens an announcement's page and waits for it. */
async function openDetail(page: Page, id: number, title: string) {
  await page.goto(`/announcements/${id}`);
  await loaded(page);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible({
    timeout: 15_000,
  });
}

const stateBadge = (page: Page) => page.locator('.facts app-status-badge');

/** Adds a file through the screen's own file chooser ("Add file" or "Add cover picture"). */
async function pickFile(
  page: Page,
  button: 'Add file' | 'Add cover picture',
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: button }).click();
  await (await chooser).setFiles(file);
}

const fileChip = (page: Page, name: string): Locator => page.locator('li.chip', { hasText: name });

/** Confirms the dialog of an action ("Publish now?", "Withdraw ...", "Delete this draft?"). */
async function confirmIn(box: Locator, title: string, button: string) {
  await expect(box).toContainText(title);
  await box.getByRole('button', { name: button, exact: true }).click();
  await expect(box).toHaveCount(0);
}

/** Set by ANN-RS-01, used by ANN-RS-02. */
let published: { id: number; title: string } | undefined;

test(
  'ANN-RS-01: HR writes a draft for one person, publishes it, and she reads and confirms it',
  flow(
    'ANN-RS-01',
    'HR writes an announcement for one chosen person (Su Myat Noe herself) that asks people to ' +
      'confirm it, saves it as a draft and adds a small PDF (ANN-04, ANN-05). The draft is not ' +
      'readable by the employee yet. HR publishes it after a confirmation that names the number of ' +
      'people (ANN-09): she gets one notification that the bell shows, and the announcement is in ' +
      'her My Announcements as new (ANN-11). Opening it records the read and marks the ' +
      'notification read; the file downloads (ANN-12); "I have read it" records the confirmation ' +
      'once (ANN-13). HR then sees 1 of 1 read, 1 confirmed and her name among the readers, and ' +
      'the list shows the counts (ANN-22).',
  ),
  async ({ page }) => {
    let id = 0;
    const fileName = `rs-notice-${RUN_ID}.pdf`;

    await step('HR writes the draft for one person and saves it (ANN-04)', async () => {
      await openNewForm(page);
      await expect(page.getByText('Files can be added after the draft is saved.')).toBeVisible();
      await fillTexts(page, TITLE.notice);
      await choose(page, 'Category', 'Policy');
      await choose(page, 'Priority', 'Important');
      await page.getByRole('checkbox', { name: 'Ask people to confirm they read it' }).check();
      await addPerson(page, ME);
      id = await saveNewDraft(page);
    });

    await step('HR adds a small PDF to the saved draft (ANN-05)', async () => {
      const answer = page.waitForResponse(
        (r) =>
          r.request().method() === 'POST' && r.url().endsWith(`/api/announcements/${id}/files`),
      );
      await pickFile(page, 'Add file', {
        name: fileName,
        mimeType: 'application/pdf',
        buffer: PDF,
      });
      expect((await answer).status()).toBe(200);
      await expect(fileChip(page, fileName)).toContainText('1 KB');
    });

    await step('The draft waits for publishing and the employee cannot read it yet', async () => {
      await page.getByRole('link', { name: 'Cancel', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/announcements/${id}$`));
      await loaded(page);
      await expect(page.getByRole('heading', { name: TITLE.notice, level: 1 })).toBeVisible();
      await expect(stateBadge(page)).toContainText('Draft');
      await expect(page.getByText(`For Employee: ${ME.name} (${ME.code})`)).toBeVisible();
      await expect(page.getByText('0 of 1 read')).toBeVisible();
      await expect(page.getByRole('region', { name: 'Who has read it' })).toHaveCount(0);
      const mine = await api(page, 'GET', `/api/me/announcements/${id}`);
      expect(mine.status, 'a draft is not readable').toBe(404);
      expect(await notificationsAbout(page, id)).toEqual([]);
    });

    await step(
      'HR publishes it after the confirmation and one person is notified (ANN-09)',
      async () => {
        await page.getByRole('button', { name: 'Publish now' }).click();
        await expect(dialog(page)).toContainText(
          '1 people will see it and get a notification. It cannot be changed afterwards, only withdrawn.',
        );
        const sent = commandSent(page, 'publish');
        await confirmIn(dialog(page), 'Publish now?', 'Publish');
        expect((await sent).status()).toBe(200);
        await expect(page.getByText('Published. People have been notified.')).toBeVisible();
        await expect(stateBadge(page)).toContainText('Published');
        await expect(page.locator('.facts')).toContainText(`by ${ME.name}`);
        published = { id, title: TITLE.notice };

        const notes = await notificationsAbout(page, id);
        expect(notes).toHaveLength(1);
        expect(notes[0]).toMatchObject({
          title: TITLE.notice,
          message: SUMMARY,
          icon: 'campaign',
          read: false,
        });
      },
    );

    await step('The bell shows her the unread notification', async () => {
      await page.goto('/dashboard');
      await loaded(page);
      const unread = (
        await api<Paged<NotificationDto>>(
          page,
          'GET',
          '/api/notifications/query?pageIndex=0&pageSize=200&unreadOnly=true',
        )
      ).json.total;
      const bell = page.getByRole('button', { name: /^Notifications, \d+ unread$/ });
      await expect(bell).toHaveAttribute('aria-label', `Notifications, ${unread} unread`);
      await bell.click();
      await expect(
        page.getByRole('menu').locator('.notification.unread', { hasText: TITLE.notice }),
      ).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
    });

    await step('She finds it under My Announcements as new and unconfirmed (ANN-11)', async () => {
      await page.goto('/my/announcements');
      await loaded(page);
      // The All / Unread buttons became the Show select of the Filter drawer.
      await chooseFilter(page, 'Show', 'Unread');
      await loaded(page);
      // The list became a table.
      const item = page
        .getByRole('table', { name: 'Announcements' })
        .getByRole('row')
        .filter({ hasText: TITLE.notice });
      await expect(item).toHaveCount(1);
      await expect(item).toContainText('New');
      await expect(item).toContainText('Please confirm');
      await expect(item).toContainText('Important');
      await expect(item).toContainText(SUMMARY);
    });

    await step('Opening it records the read and marks her notification read (ANN-12)', async () => {
      const read = commandSent(page, 'read');
      await page.getByRole('link', { name: TITLE.notice }).click();
      expect((await read).status()).toBe(204);
      await expect(page.getByRole('heading', { name: TITLE.notice })).toBeVisible();
      await expect(page.getByText('Line two,')).toBeVisible();
      const mine = await api<MyAnnouncementDto>(page, 'GET', `/api/me/announcements/${id}`);
      expect(mine.json.readAt).not.toBeNull();
      expect(mine.json.acknowledgedAt).toBeNull();
      const notes = await notificationsAbout(page, id);
      expect(notes.map((n) => n.read)).toEqual([true]);
    });

    await step('She downloads the file of the announcement (ANN-12)', async () => {
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: `Download ${fileName}` }).click();
      expect((await download).suggestedFilename()).toBe(fileName);
    });

    await step('She confirms that she has read it, once (ANN-13)', async () => {
      await expect(page.getByText('HR asks you to confirm that you have read this.')).toBeVisible();
      const sent = commandSent(page, 'acknowledge');
      await page.getByRole('button', { name: 'I have read it' }).click();
      expect((await sent).status()).toBe(204);
      await expect(page.getByText('Thank you. Your confirmation was recorded.')).toBeVisible();
      await expect(page.getByText('You confirmed it on')).toBeVisible();
      const first = (await api<MyAnnouncementDto>(page, 'GET', `/api/me/announcements/${id}`)).json
        .acknowledgedAt;
      const again = await api(page, 'POST', `/api/me/announcements/${id}/acknowledge`);
      expect(again.status, again.text).toBe(204);
      const second = (await api<MyAnnouncementDto>(page, 'GET', `/api/me/announcements/${id}`)).json
        .acknowledgedAt;
      expect(second, 'the first confirmation is kept').toBe(first);
    });

    await step(
      'HR sees 1 of 1 read, 1 confirmed and her among the readers (ANN-12, ANN-13)',
      async () => {
        await openDetail(page, id, TITLE.notice);
        await expect(page.getByText('1 of 1 read')).toBeVisible();
        await expect(page.getByText('1 confirmed')).toBeVisible();
        const readers = page.getByRole('region', { name: 'Who has read it' });
        await expect(rows(page)).toHaveCount(1);
        await expect(readers.locator('tbody tr').first()).toContainText(ME.name);
        await expect(readers.locator('tbody tr').first()).toContainText(ME.code);
        await readers
          .getByRole('combobox', { name: 'Show' })
          .selectOption({ label: 'Not confirmed' });
        await expect(readers.getByText('Nobody here.')).toBeVisible();
        await readers.getByRole('combobox', { name: 'Show' }).selectOption({ label: 'Confirmed' });
        await expect(readers.locator('tbody tr').first()).toContainText(ME.name);
      },
    );

    await step('The list shows the announcement with its counts (ANN-22)', async () => {
      await page.goto('/announcements');
      await loaded(page);
      const row = await findRow(page, /Search announcements/, TITLE.notice);
      await expect(row).toContainText('1 group(s)');
      await expect(row).toContainText('1 confirmed');
      await expect(row).toContainText('Published');
      await expect(row.locator('td.num')).toContainText('1');
    });
  },
);

/** The published announcement of ANN-RS-01, or a new one published through the API. */
async function ensurePublished(page: Page): Promise<{ id: number; title: string }> {
  if (published && (await detail(page, published.id))?.state === 'Published') return published;
  const draft = await createDraft(page, TITLE.notice, ME.code, { requiresAck: true });
  const done = await api<AnnouncementDto>(page, 'POST', `/api/announcements/${draft.id}/publish`, {
    rowVersion: draft.rowVersion,
  });
  expect(done.status, done.text).toBe(200);
  published = { id: draft.id, title: TITLE.notice };
  return published;
}

test(
  'ANN-RS-02: a published announcement is locked; HR pins it, unpins it and withdraws it',
  flow(
    'ANN-RS-02',
    'Once published, an announcement cannot be edited, deleted, published again or given files ' +
      '(ANN-15): the page offers only Pin and Withdraw, and the API refuses the rest with 409. HR ' +
      'pins it (it is pinned in My Announcements) and unpins it (ANN-16), then withdraws it after ' +
      'a confirmation, where Cancel keeps it (ANN-17). A withdrawn announcement is hidden from ' +
      'the employee ("not available"), keeps its receipts, and cannot be withdrawn or pinned again ' +
      '(ANN-14, ANN-17).',
  ),
  async ({ page }) => {
    await page.goto('/announcements');
    await loaded(page);
    const { id, title } = await ensurePublished(page);
    let before: AnnouncementDto;

    await step(
      'The page offers only Pin and Withdraw, and the edit page refuses (ANN-15)',
      async () => {
        await openDetail(page, id, title);
        await expect(stateBadge(page)).toContainText('Published');
        await expect(page.getByRole('button', { name: 'Pin', exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Withdraw', exact: true })).toBeVisible();
        await expect(page.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Publish now' })).toHaveCount(0);
        await expect(page.getByLabel('Or publish later')).toHaveCount(0);
        await page.goto(`/announcements/${id}/edit`);
        await loaded(page);
        await expect(page.getByText('Only a draft can be changed.')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0);
      },
    );

    await step(
      'The API refuses changing, deleting, publishing again and adding a file (ANN-15)',
      async () => {
        before = await detail(page, id);
        const changed = await api(page, 'PUT', `/api/announcements/${id}`, {
          title: `${title} changed`,
          summary: SUMMARY,
          body: BODY,
          category: 'General',
          priority: 'Normal',
          isPinned: false,
          requiresAck: true,
          appliesToAll: false,
          audience: before.audience.map((t) => ({ kind: t.kind, id: t.id })),
          expiresAt: null,
          rowVersion: before.rowVersion,
        });
        expect(changed.status, changed.text).toBe(409);
        expect(changed.text).toContain('Only a draft can be changed.');
        const deleted = await api(page, 'DELETE', `/api/announcements/${id}`, {
          rowVersion: before.rowVersion,
        });
        expect(deleted.status, deleted.text).toBe(409);
        expect(deleted.text).toContain(
          'Only a draft can be deleted. Withdraw a published announcement instead.',
        );
        const again = await api(page, 'POST', `/api/announcements/${id}/publish`, {
          rowVersion: before.rowVersion,
        });
        expect(again.status, again.text).toBe(409);
        expect(again.text).toContain('Only a draft can be published.');
        const file = await uploadFile(
          page,
          id,
          before.rowVersion,
          {
            name: `rs-late-${RUN_ID}.pdf`,
            type: 'application/pdf',
            base64: PDF.toString('base64'),
          },
          false,
        );
        expect(file.status, file.text).toBe(409);
        expect(file.text).toContain('Only a draft can be changed.');
        const after = await detail(page, id);
        expect(after.title).toBe(title);
        expect(after.files.length).toBe(before.files.length);
        expect(after.rowVersion, 'nothing was saved').toBe(before.rowVersion);
      },
    );

    await step(
      'HR pins it on top, the employee sees the pin, and HR unpins it (ANN-16)',
      async () => {
        await openDetail(page, id, title);
        await page.getByRole('button', { name: 'Pin', exact: true }).click();
        await expect(page.getByText('Pinned on top.')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Unpin', exact: true })).toBeVisible();
        expect((await detail(page, id)).isPinned).toBe(true);

        await page.goto('/my/announcements');
        await loaded(page);
        const item = page
          .getByRole('table', { name: 'Announcements' })
          .getByRole('row')
          .filter({ hasText: title });
        await expect(item.getByLabel('Pinned')).toBeVisible();

        await openDetail(page, id, title);
        await page.getByRole('button', { name: 'Unpin', exact: true }).click();
        await expect(page.getByText('Unpinned.')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Pin', exact: true })).toBeVisible();
        expect((await detail(page, id)).isPinned).toBe(false);
      },
    );

    await step('Cancel in the withdraw confirmation keeps it published (ANN-17)', async () => {
      await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
      await expect(alertDialog(page)).toContainText('Withdraw this announcement?');
      await expect(alertDialog(page)).toContainText(
        `"${title}" will no longer be shown to anybody. This cannot be undone.`,
      );
      await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(alertDialog(page)).toHaveCount(0);
      await expect(stateBadge(page)).toContainText('Published');
      expect((await detail(page, id)).state).toBe('Published');
    });

    await step('HR withdraws it after the confirmation (ANN-17)', async () => {
      const sent = commandSent(page, 'withdraw');
      await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
      await confirmIn(alertDialog(page), 'Withdraw this announcement?', 'Withdraw');
      expect((await sent).status()).toBe(200);
      await expect(page.getByText('Withdrawn.', { exact: true })).toBeVisible();
      await expect(stateBadge(page)).toContainText('Withdrawn');
      await expect(page.getByRole('button', { name: 'Withdraw', exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^(Pin|Unpin)$/ })).toHaveCount(0);
    });

    await step('The employee no longer sees it; its receipts stay (ANN-14, ANN-17)', async () => {
      const mine = await api(page, 'GET', `/api/me/announcements/${id}`);
      expect(mine.status, mine.text).toBe(404);
      const list = await api<Paged<{ id: number }>>(
        page,
        'GET',
        '/api/me/announcements?pageIndex=0&pageSize=100',
      );
      expect(list.json.items.map((a) => a.id)).not.toContain(id);
      await page.goto(`/my/announcements/${id}`);
      await expect(page.getByText('This announcement is not available')).toBeVisible({
        timeout: 15_000,
      });
      const after = await detail(page, id);
      expect(after.readCount).toBe(before.readCount);
      expect(after.acknowledgedCount).toBe(before.acknowledgedCount);
    });

    await step('Withdrawing or pinning it again is refused (ANN-17)', async () => {
      const current = await detail(page, id);
      const again = await api(page, 'POST', `/api/announcements/${id}/withdraw`, {
        rowVersion: current.rowVersion,
      });
      expect(again.status, again.text).toBe(409);
      expect(again.text).toContain('Only a published announcement can be withdrawn.');
      const pin = await api(page, 'POST', `/api/announcements/${id}/pin`, {
        rowVersion: current.rowVersion,
        isPinned: true,
      });
      expect(pin.status, pin.text).toBe(409);
      expect(pin.text).toContain('Only a published announcement can be pinned or unpinned.');
    });
  },
);

test(
  'ANN-RS-03: the form rules, a publish refused by its expiry, and one for somebody else',
  flow(
    'ANN-RS-03',
    'The form refuses an empty title, summary and message and an audience with nobody in it, ' +
      'without sending anything (ANN-01, ANN-03); the API refuses texts that are too long and a ' +
      'person that does not exist, and saves nothing (ANN-02, ANN-03). A draft for Hnin Ei Phyu ' +
      '(EMP006) whose expiry has passed cannot be published (ANN-10). Without the expiry it is ' +
      'published to the people it is for (she has no account, so nobody is notified) (ANN-09). ' +
      'Su Myat Noe is not in its audience, so it is not in her list and the API answers "not ' +
      'found" (ANN-14). HR withdraws it after the confirmation (ANN-17).',
  ),
  async ({ page }) => {
    let id = 0;
    const sent = trackPosts(page, /^\/api\/announcements/);

    await step(
      'An empty form is refused field by field, and nothing is sent (ANN-01)',
      async () => {
        await openNewForm(page);
        await page.getByRole('button', { name: 'Save draft' }).click();
        await expect(page.getByText('Title is required.')).toBeVisible();
        await expect(page.getByText('Summary is required.')).toBeVisible();
        await expect(page.getByText('Message is required.')).toBeVisible();
        expect(sent).toEqual([]);
      },
    );

    await step(
      'Chosen people with nobody chosen is refused, and nothing is sent (ANN-03)',
      async () => {
        await fillTexts(page, TITLE.scope);
        await page.getByRole('radio', { name: 'Chosen groups or people' }).check();
        await expect(page.getByText('Nobody chosen yet.')).toBeVisible();
        await page.getByRole('button', { name: 'Save draft' }).click();
        await expect(page.getByText('Choose who the announcement is for.')).toBeVisible();
        await expect(page.getByText('Title is required.')).toHaveCount(0);
        expect(sent).toEqual([]);
      },
    );

    await step(
      'The API refuses long texts and a person that does not exist (ANN-02, ANN-03)',
      async () => {
        const base = {
          title: TITLE.scope,
          summary: SUMMARY,
          body: BODY,
          category: 'General',
          priority: 'Normal',
          isPinned: false,
          requiresAck: false,
          appliesToAll: false,
          audience: [{ kind: 'Employee', id: await employeeId(page, OTHER.code) }],
          expiresAt: null,
        };
        const long = await api(page, 'POST', '/api/announcements', {
          ...base,
          title: `${RUN_ID} ${'x'.repeat(121)}`,
          summary: 'y'.repeat(301),
        });
        expect(long.status, long.text).toBe(400);
        expect(long.text).toContain('Title must be at most 120 characters.');
        expect(long.text).toContain('Summary must be at most 300 characters.');
        const missing = await api(page, 'POST', '/api/announcements', {
          ...base,
          audience: [{ kind: 'Employee', id: 2_000_000_000 }],
        });
        expect(missing.status, missing.text).toBe(400);
        expect(missing.text).toContain(
          'Some of the chosen targets no longer exist. Choose them again.',
        );
        expect(await ofThisRun(page).then((all) => all.map((a) => a.title))).not.toContain(
          TITLE.scope,
        );
      },
    );

    await step('HR saves a draft for Hnin Ei Phyu that expired yesterday', async () => {
      await page.getByRole('combobox', { name: 'Add a person' }).fill(OTHER.code);
      await page
        .getByRole('option', { name: new RegExp(`^${OTHER.code} · ${OTHER.name}`) })
        .click();
      await expect(page.getByRole('list', { name: 'Chosen' })).toContainText(
        `Employee: ${OTHER.name} (${OTHER.code})`,
      );
      await page.getByLabel('Expires').fill(localInput(daysFromNow(-1, 9)));
      id = await saveNewDraft(page);
    });

    await step('Publishing is refused because it would already have expired (ANN-10)', async () => {
      await openDetail(page, id, TITLE.scope);
      await expect(page.getByText(/Expires \d/)).toBeVisible();
      await page.getByRole('button', { name: 'Publish now' }).click();
      const answer = commandSent(page, 'publish');
      await confirmIn(dialog(page), 'Publish now?', 'Publish');
      expect((await answer).status()).toBe(400);
      await expect(
        page.getByText('The announcement would already have expired. Change its expiry first.'),
      ).toBeVisible();
      await expect(stateBadge(page)).toContainText('Draft');
      expect((await detail(page, id)).state).toBe('Draft');
      expect(await notificationsAbout(page, id)).toEqual([]);
    });

    await step(
      'HR removes the expiry and publishes it to the people it is for (ANN-09)',
      async () => {
        await page.getByRole('link', { name: 'Edit', exact: true }).click();
        await loaded(page);
        await expect(page.getByLabel('Expires')).not.toHaveValue('');
        await page.getByLabel('Expires').fill('');
        await page.getByRole('button', { name: 'Save draft' }).click();
        await expect(page.getByText('Draft saved. Publish it from its page.')).toBeVisible();
        await expect(page).toHaveURL(new RegExp(`/announcements/${id}$`));
        await loaded(page);
        await expect(page.getByText(/Expires \d/)).toHaveCount(0);
        const recipients = (await detail(page, id)).recipientCount;
        await page.getByRole('button', { name: 'Publish now' }).click();
        await expect(dialog(page)).toContainText(`${recipients} people will see it`);
        const answer = commandSent(page, 'publish');
        await confirmIn(dialog(page), 'Publish now?', 'Publish');
        expect((await answer).status()).toBe(200);
        await expect(page.getByText('Published. People have been notified.')).toBeVisible();
        await expect(stateBadge(page)).toContainText('Published');
      },
    );

    await step(
      'Su Myat Noe is not in its audience: she cannot see or confirm it (ANN-14)',
      async () => {
        expect(await notificationsAbout(page, id), 'she is not notified').toEqual([]);
        const mine = await api(page, 'GET', `/api/me/announcements/${id}`);
        expect(mine.status, mine.text).toBe(404);
        const confirm = await api(page, 'POST', `/api/me/announcements/${id}/acknowledge`);
        expect(confirm.status, confirm.text).toBe(404);
        await page.goto('/my/announcements');
        await loaded(page);
        await expect(page.getByRole('link', { name: TITLE.scope })).toHaveCount(0);
        await page.goto(`/my/announcements/${id}`);
        await expect(page.getByText('This announcement is not available')).toBeVisible({
          timeout: 15_000,
        });
      },
    );

    await step('HR withdraws it after the confirmation (ANN-17)', async () => {
      await openDetail(page, id, TITLE.scope);
      await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
      await confirmIn(alertDialog(page), 'Withdraw this announcement?', 'Withdraw');
      await expect(page.getByText('Withdrawn.', { exact: true })).toBeVisible();
      expect((await detail(page, id)).state).toBe('Withdrawn');
    });
  },
);

test(
  'ANN-RS-04: files of a draft, the unsaved-changes prompt, and deleting the draft with its files',
  flow(
    'ANN-RS-04',
    'On a saved draft HR adds files. A file that is not PDF, PNG or JPEG, or larger than 10 MB, is ' +
      'refused on the screen; a text file renamed .pdf is refused by the API, which checks the ' +
      'content; a PDF cannot be the cover and there is only one cover, also when the API is called ' +
      'directly (ANN-06). A small PDF and a PNG cover are added and the PDF removed again (ANN-05, ' +
      'ANN-07). With unsaved changes no file is added, and leaving asks "Discard unsaved changes?" ' +
      '(ANN-08). HR deletes the draft after a confirmation, where Cancel keeps it; its files are ' +
      'gone too (ANN-21).',
  ),
  async ({ page }) => {
    let id = 0;
    const pdfName = `rs-rules-${RUN_ID}.pdf`;
    const coverName = `rs-cover-${RUN_ID}.png`;
    const uploads = trackPosts(page, /\/files$/);

    await step('HR saves a draft for herself', async () => {
      await openNewForm(page);
      await fillTexts(page, TITLE.files);
      await addPerson(page, ME);
      id = await saveNewDraft(page);
      await expect(page.getByText('No files.')).toBeVisible();
    });

    await step(
      'The screen refuses a text file and one over 10 MB without sending them (ANN-06)',
      async () => {
        await pickFile(page, 'Add file', {
          name: `rs-notes-${RUN_ID}.txt`,
          mimeType: 'text/plain',
          buffer: Buffer.from(`Fictional notes ${RUN_ID}`),
        });
        await expect(page.getByText(FILE_HINT)).toBeVisible();
        await pickFile(page, 'Add file', {
          name: `rs-big-${RUN_ID}.pdf`,
          mimeType: 'application/pdf',
          buffer: Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024 + 1 - PDF.length, 0x20)]),
        });
        await expect(page.getByText(FILE_HINT).last()).toBeVisible();
        expect(uploads).toEqual([]);
        await expect(page.getByText('No files.')).toBeVisible();
      },
    );

    await step('The API refuses a text file named .pdf by its content (ANN-06)', async () => {
      const answer = page.waitForResponse((r) =>
        r.url().endsWith(`/api/announcements/${id}/files`),
      );
      await pickFile(page, 'Add file', {
        name: `rs-fake-${RUN_ID}.pdf`,
        mimeType: 'application/pdf',
        buffer: Buffer.from(`Not really a PDF ${RUN_ID}`),
      });
      expect((await answer).status()).toBe(400);
      await expect(
        page.getByText('Allowed files are PDF, PNG and JPEG, up to 10 MB.'),
      ).toBeVisible();
      await expect(page.getByText('No files.')).toBeVisible();
    });

    await step('HR adds a small PDF and a PNG cover (ANN-05)', async () => {
      let answer = page.waitForResponse((r) => r.url().endsWith(`/api/announcements/${id}/files`));
      await pickFile(page, 'Add file', { name: pdfName, mimeType: 'application/pdf', buffer: PDF });
      expect((await answer).status()).toBe(200);
      await expect(fileChip(page, pdfName)).toBeVisible();

      await pickFile(page, 'Add cover picture', {
        name: `rs-cover-${RUN_ID}.pdf`,
        mimeType: 'application/pdf',
        buffer: PDF,
      });
      await expect(page.getByText('A cover must be a PNG or JPEG picture.')).toBeVisible();

      answer = page.waitForResponse((r) => r.url().endsWith(`/api/announcements/${id}/files`));
      await pickFile(page, 'Add cover picture', {
        name: coverName,
        mimeType: 'image/png',
        buffer: PNG,
      });
      expect((await answer).status()).toBe(200);
      await expect(fileChip(page, coverName).getByLabel('Cover', { exact: true })).toBeVisible();
      const files = (await detail(page, id)).files;
      expect(files.map((f) => [f.fileName, f.isCover])).toEqual([
        [pdfName, false],
        [coverName, true],
      ]);
    });

    await step('A second cover is refused on the screen and by the API (ANN-06)', async () => {
      const before = uploads.length;
      await pickFile(page, 'Add cover picture', {
        name: `rs-cover2-${RUN_ID}.png`,
        mimeType: 'image/png',
        buffer: PNG,
      });
      await expect(
        page.getByText('The announcement already has a cover. Remove it before adding another.'),
      ).toBeVisible();
      expect(uploads.length, 'the screen sent nothing').toBe(before);
      const current = await detail(page, id);
      const direct = await uploadFile(
        page,
        id,
        current.rowVersion,
        { name: `rs-cover2-${RUN_ID}.png`, type: 'image/png', base64: PNG.toString('base64') },
        true,
      );
      expect(direct.status, direct.text).toBe(409);
      expect(direct.text).toContain(
        'The announcement already has a cover. Remove it before adding another.',
      );
      expect((await detail(page, id)).files).toHaveLength(2);
    });

    await step('HR removes the PDF; the cover stays (ANN-07)', async () => {
      // The API call above did not change the draft, so the screen's row version is still current.
      await page.getByRole('button', { name: `Remove ${pdfName}` }).click();
      await expect(fileChip(page, pdfName)).toHaveCount(0);
      await expect(fileChip(page, coverName)).toBeVisible();
      expect((await detail(page, id)).files.map((f) => f.fileName)).toEqual([coverName]);
    });

    await step(
      'With unsaved changes no file is added, and leaving asks first (ANN-08)',
      async () => {
        const before = uploads.length;
        await page.getByRole('textbox', { name: 'Title' }).fill(`${TITLE.files} changed`);
        await pickFile(page, 'Add file', {
          name: pdfName,
          mimeType: 'application/pdf',
          buffer: PDF,
        });
        await expect(page.getByText('Save the draft first, then add files.')).toBeVisible();
        expect(uploads.length, 'nothing was sent').toBe(before);

        await page.getByRole('link', { name: 'Cancel', exact: true }).click();
        await expect(alertDialog(page)).toContainText('Discard unsaved changes?');
        await alertDialog(page).getByRole('button', { name: 'Keep editing' }).click();
        await expect(alertDialog(page)).toHaveCount(0);
        await expect(page).toHaveURL(new RegExp(`/announcements/${id}/edit$`));
        await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue(
          `${TITLE.files} changed`,
        );

        await page.getByRole('link', { name: 'Cancel', exact: true }).click();
        await confirmIn(alertDialog(page), 'Discard unsaved changes?', 'Discard changes');
        await expect(page).toHaveURL(new RegExp(`/announcements/${id}$`));
        await loaded(page);
        await expect(page.getByRole('heading', { name: TITLE.files, level: 1 })).toBeVisible();
        expect((await detail(page, id)).title, 'the change was not saved').toBe(TITLE.files);
      },
    );

    await step(
      'HR deletes the draft after the confirmation; Cancel keeps it (ANN-21)',
      async () => {
        const coverId = (await detail(page, id)).files[0].id;
        await page.getByRole('button', { name: 'Delete', exact: true }).click();
        await expect(alertDialog(page)).toContainText('Delete this draft?');
        await expect(alertDialog(page)).toContainText(
          `"${TITLE.files}" and its files will be deleted.`,
        );
        await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(alertDialog(page)).toHaveCount(0);
        expect((await detail(page, id)).state).toBe('Draft');

        await page.getByRole('button', { name: 'Delete', exact: true }).click();
        await confirmIn(alertDialog(page), 'Delete this draft?', 'Delete');
        await expect(page.getByText('Draft deleted.')).toBeVisible();
        await expect(page).toHaveURL(/\/announcements$/);
        expect((await api(page, 'GET', `/api/announcements/${id}`)).status).toBe(404);
        expect((await api(page, 'GET', `/api/announcements/files/${coverId}`)).status).toBe(404);
      },
    );
  },
);

test(
  'ANN-RS-05: HR schedules a draft for later, then takes it back to a draft and deletes it',
  flow(
    'ANN-RS-05',
    'A draft for Su Myat Noe is scheduled. A time in the past is refused on the screen (ANN-18). ' +
      'With a time two days ahead it is Scheduled: nobody is notified, the employee cannot read it, ' +
      'it cannot be changed, deleted or given files, and the State filter finds it (ANN-18, ' +
      'ANN-14, ANN-22). Back to draft clears the time and the publisher (ANN-19), and HR deletes ' +
      'the draft after the confirmation (ANN-21). The background publisher is not waited for.',
  ),
  async ({ page }) => {
    await page.goto('/announcements');
    await loaded(page);
    const draft = await createDraft(page, TITLE.later, ME.code);
    const id = draft.id;
    const at = daysFromNow(2, 10);

    await step('A time in the past is refused, and nothing is sent (ANN-18)', async () => {
      await openDetail(page, id, TITLE.later);
      const sent = trackPosts(page, /\/publish$/);
      await page.getByLabel('Or publish later').fill(localInput(daysFromNow(-1, 10)));
      await page.getByRole('button', { name: 'Schedule', exact: true }).click();
      await expect(page.getByText('Choose a time in the future.')).toBeVisible();
      expect(sent).toEqual([]);
      await expect(stateBadge(page)).toContainText('Draft');
    });

    await step('HR schedules it two days ahead (ANN-18)', async () => {
      await page.getByLabel('Or publish later').fill(localInput(at));
      const answer = commandSent(page, 'publish');
      await page.getByRole('button', { name: 'Schedule', exact: true }).click();
      expect((await answer).status()).toBe(200);
      await expect(page.getByText('Scheduled. It goes out at the chosen time.')).toBeVisible();
      await expect(stateBadge(page)).toContainText('Scheduled');
      await expect(page.locator('.facts')).toContainText('Goes out');
      await expect(page.getByRole('button', { name: 'Back to draft' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Publish now' })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
      const saved = await detail(page, id);
      expect(saved.state).toBe('Scheduled');
      expect(new Date(saved.publishAt!).getTime()).toBe(at.getTime());
      expect(saved.publishedBy).toBe(ME.name);
    });

    await step(
      'Nobody is notified and the employee cannot read it yet (ANN-18, ANN-14)',
      async () => {
        expect(await notificationsAbout(page, id)).toEqual([]);
        expect((await api(page, 'GET', `/api/me/announcements/${id}`)).status).toBe(404);
      },
    );

    await step(
      'A scheduled announcement cannot be changed, deleted or given files (ANN-18)',
      async () => {
        const current = await detail(page, id);
        const changed = await api(page, 'PUT', `/api/announcements/${id}`, {
          title: `${TITLE.later} changed`,
          summary: SUMMARY,
          body: BODY,
          category: 'General',
          priority: 'Normal',
          isPinned: false,
          requiresAck: false,
          appliesToAll: false,
          audience: current.audience.map((t) => ({ kind: t.kind, id: t.id })),
          expiresAt: null,
          rowVersion: current.rowVersion,
        });
        expect(changed.status, changed.text).toBe(409);
        expect(changed.text).toContain('Only a draft can be changed.');
        const deleted = await api(page, 'DELETE', `/api/announcements/${id}`, {
          rowVersion: current.rowVersion,
        });
        expect(deleted.status, deleted.text).toBe(409);
        expect(deleted.text).toContain('Only a draft can be deleted.');
        const file = await uploadFile(
          page,
          id,
          current.rowVersion,
          {
            name: `rs-later-${RUN_ID}.pdf`,
            type: 'application/pdf',
            base64: PDF.toString('base64'),
          },
          false,
        );
        expect(file.status, file.text).toBe(409);
        expect((await detail(page, id)).rowVersion, 'nothing was saved').toBe(current.rowVersion);
      },
    );

    await step('The State filter of the list finds it as Scheduled (ANN-22)', async () => {
      await page.goto('/announcements');
      await loaded(page);
      // The State filter is a select in the Filter drawer.
      await chooseFilter(page, 'State', 'Scheduled');
      const row = await findRow(page, /Search announcements/, TITLE.later);
      await expect(row).toContainText('Scheduled');
      await chooseFilter(page, 'State', 'Draft');
      await expect(page.getByText('No announcements match.')).toBeVisible();
    });

    await step('HR takes it back to a draft (ANN-19)', async () => {
      await openDetail(page, id, TITLE.later);
      const answer = commandSent(page, 'unschedule');
      await page.getByRole('button', { name: 'Back to draft' }).click();
      expect((await answer).status()).toBe(200);
      await expect(page.getByText('Back to a draft.')).toBeVisible();
      await expect(stateBadge(page)).toContainText('Draft');
      await expect(page.locator('.facts')).not.toContainText('Goes out');
      const saved = await detail(page, id);
      expect(saved.state).toBe('Draft');
      expect(saved.publishAt).toBeNull();
      expect(saved.publishedBy).toBeNull();
    });

    await step('HR deletes the draft after the confirmation (ANN-21)', async () => {
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await confirmIn(alertDialog(page), 'Delete this draft?', 'Delete');
      await expect(page.getByText('Draft deleted.')).toBeVisible();
      expect((await api(page, 'GET', `/api/announcements/${id}`)).status).toBe(404);
      expect(await notificationsAbout(page, id)).toEqual([]);
    });
  },
);

// ANN-20, ANN-24
test(
  'ANN-RS-06: the publisher sends a due scheduled announcement once; an expired one is hidden but can still be pinned and withdrawn',
  flow(
    'ANN-RS-06',
    'HR schedules a draft for Su Myat Noe about two minutes ahead. The background publisher ' +
      '(every minute) publishes it when it falls due and notifies each recipient once, so she ' +
      'gets one notification and can read it (ANN-20). A second announcement for her is ' +
      'published now with an expiry two and a half minutes ahead: once the expiry passes, HR ' +
      'sees it as Expired (list and State filter), the employee no longer sees it, and HR can ' +
      'still pin it and withdraw it (ANN-24). Both are withdrawn at the end. The test waits for ' +
      'the real clock (about three minutes).',
  ),
  async ({ page }) => {
    test.setTimeout(10 * 60_000);
    const due = `RS Due ${RUN_ID}`;
    const expiring = `RS Expiring ${RUN_ID}`;
    await page.goto('/announcements');
    await loaded(page);
    const dueDraft = await createDraft(page, due, ME.code);
    const expiresAt = new Date(Date.now() + 150_000);
    const expiringDraft = await createDraft(page, expiring, ME.code, {
      expiresAt: expiresAt.toISOString(),
    });
    // The next whole minute plus one: one to two minutes ahead, never in the past at the click.
    const at = new Date();
    at.setSeconds(0, 0);
    at.setMinutes(at.getMinutes() + 2);

    await step('HR schedules the first one about two minutes ahead (ANN-20)', async () => {
      await openDetail(page, dueDraft.id, due);
      await page.getByLabel('Or publish later').fill(localInput(at));
      const answer = commandSent(page, 'publish');
      await page.getByRole('button', { name: 'Schedule', exact: true }).click();
      expect((await answer).status()).toBe(200);
      await expect(page.getByText('Scheduled. It goes out at the chosen time.')).toBeVisible();
      await expect(stateBadge(page)).toContainText('Scheduled');
      expect(await notificationsAbout(page, dueDraft.id)).toEqual([]);
    });

    await step('HR publishes the second one now; it shows its expiry (ANN-24)', async () => {
      await openDetail(page, expiringDraft.id, expiring);
      await expect(page.getByText(/Expires \d/)).toBeVisible();
      await page.getByRole('button', { name: 'Publish now' }).click();
      const answer = commandSent(page, 'publish');
      await confirmIn(dialog(page), 'Publish now?', 'Publish');
      expect((await answer).status()).toBe(200);
      await expect(page.getByText('Published. People have been notified.')).toBeVisible();
      await expect(stateBadge(page)).toContainText('Published');
      expect((await api(page, 'GET', `/api/me/announcements/${expiringDraft.id}`)).status).toBe(
        200,
      );
    });

    await step('The publisher publishes the due one and notifies her once (ANN-20)', async () => {
      await expect
        .poll(async () => (await detail(page, dueDraft.id)).state, {
          message: 'published by the background publisher',
          timeout: 4 * 60_000,
          intervals: [5_000],
        })
        .toBe('Published');
      const saved = await detail(page, dueDraft.id);
      expect(new Date(saved.publishAt!).getTime()).toBe(at.getTime());
      expect(saved.publishedBy).toBe(ME.name);
      const notes = await notificationsAbout(page, dueDraft.id);
      expect(notes).toHaveLength(1);
      expect(notes[0]).toMatchObject({ title: due, icon: 'campaign', read: false });
      const mine = await api(page, 'GET', `/api/me/announcements/${dueDraft.id}`);
      expect(mine.status, mine.text).toBe(200);
      await openDetail(page, dueDraft.id, due);
      await expect(stateBadge(page)).toContainText('Published');
    });

    await step('Once its expiry passes, HR sees the second one as Expired (ANN-24)', async () => {
      await expect
        .poll(async () => (await detail(page, expiringDraft.id)).state, {
          message: 'expired',
          timeout: 4 * 60_000,
          intervals: [5_000],
        })
        .toBe('Expired');
      await page.goto('/announcements');
      await loaded(page);
      await chooseFilter(page, 'State', 'Expired');
      const row = await findRow(page, /Search announcements/, expiring);
      await expect(row).toContainText('Expired');
    });

    await step('The employee no longer sees the expired one (ANN-24)', async () => {
      const mine = await api(page, 'GET', `/api/me/announcements/${expiringDraft.id}`);
      expect(mine.status, mine.text).toBe(404);
      const list = await api<Paged<{ id: number }>>(
        page,
        'GET',
        '/api/me/announcements?pageIndex=0&pageSize=100',
      );
      expect(list.json.items.map((a) => a.id)).not.toContain(expiringDraft.id);
      await page.goto(`/my/announcements/${expiringDraft.id}`);
      await expect(page.getByText('This announcement is not available')).toBeVisible({
        timeout: 15_000,
      });
    });

    await step('HR can still pin and withdraw the expired one (ANN-24)', async () => {
      await openDetail(page, expiringDraft.id, expiring);
      await expect(stateBadge(page)).toContainText('Expired');
      await page.getByRole('button', { name: 'Pin', exact: true }).click();
      await expect(page.getByText('Pinned on top.')).toBeVisible();
      expect((await detail(page, expiringDraft.id)).isPinned).toBe(true);
      const sent = commandSent(page, 'withdraw');
      await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
      await confirmIn(alertDialog(page), 'Withdraw this announcement?', 'Withdraw');
      expect((await sent).status()).toBe(200);
      await expect(page.getByText('Withdrawn.', { exact: true })).toBeVisible();
      expect((await detail(page, expiringDraft.id)).state).toBe('Withdrawn');
    });

    await step(
      'She still has one notification about the first one; HR withdraws it (ANN-20)',
      async () => {
        expect(await notificationsAbout(page, dueDraft.id)).toHaveLength(1);
        await openDetail(page, dueDraft.id, due);
        await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
        await confirmIn(alertDialog(page), 'Withdraw this announcement?', 'Withdraw');
        await expect(page.getByText('Withdrawn.', { exact: true })).toBeVisible();
        expect((await detail(page, dueDraft.id)).state).toBe('Withdrawn');
      },
    );
  },
);

test.afterAll(async ({ browser }, testInfo) => {
  if (process.env['HRMS_E2E_ALLOW_WRITES'] !== '1') return;
  await cleanUp(browser, String(testInfo.project.use.baseURL));
});

/** Deletes this run's drafts and scheduled announcements and withdraws its published ones. */
async function cleanUp(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ storageState: SESSION_FILE, baseURL });
  const page = await context.newPage();
  try {
    await blockWebFonts(page);
    await page.goto('/announcements');
    await loaded(page);
    for (const item of await ofThisRun(page)) {
      let current = await detail(page, item.id);
      if (!current) continue;
      if (current.state === 'Scheduled') {
        const back = await api<AnnouncementDto>(
          page,
          'POST',
          `/api/announcements/${item.id}/unschedule`,
          { rowVersion: current.rowVersion },
        );
        if (back.status !== 200) continue;
        current = back.json;
      }
      if (current.state === 'Draft') {
        await api(page, 'DELETE', `/api/announcements/${item.id}`, {
          rowVersion: current.rowVersion,
        });
      } else if (current.state === 'Published' || current.state === 'Expired') {
        await api(page, 'POST', `/api/announcements/${item.id}/withdraw`, {
          rowVersion: current.rowVersion,
        });
      }
    }
  } finally {
    await context.close();
  }
}
