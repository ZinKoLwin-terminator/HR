# Announcements: reference

What HR tells the employees, who it is for, and who read it. The API (`api/src/Apex.Hrms.Domain/Announcements`,
`api/src/Apex.Hrms.Application/Announcements`) is the authority; the demo mock
(`ui/src/app/mock-services/announcements/announcement-mock.services.ts`) imitates the rules in the browser and protects
nothing.

## 1. Tables (schema `ann`)

| Table | Holds |
| --- | --- |
| `Announcement` | Title, summary, plain-text body, category, priority, pin, "ask people to confirm", everybody or not, status, publish and expiry times (UTC), who published it |
| `Audience` | One target per row (exactly one of company, branch, department, employee). Rows are alternatives. Empty when the announcement is for everybody. Removed with the announcement |
| `Attachment` | File metadata: name, type, size, SHA-256, a server-made 32-character storage key, cover flag. The file itself is in the API's file folder. Removed with a deleted draft |
| `Receipt` | Per user: when they first opened it and when they confirmed it. One row per user and announcement |

Notifications use the existing `app.Notification` table: icon `campaign`, link `/my/announcements/{id}`, title and summary
of the announcement.

## 2. Life of an announcement

```
Draft ──Publish now──────────▶ Published ──Withdraw──▶ Withdrawn (final)
  │                               ▲
  └──Publish at a later time──▶ Scheduled ──(publisher, when due)
                                  │
                                  └──Back to draft──▶ Draft
```

- **Expired** is not a status: a Published announcement past its expiry is listed as Expired and no longer shown to
  employees. It can still be pinned, unpinned or withdrawn.
- Only a **draft** can be changed, deleted, or have files added or removed (`Only a draft can be changed.`,
  `Only a draft can be deleted. Withdraw a published announcement instead.`). After publishing, only pin, unpin and
  withdraw remain.
- **Publish** takes an optional time. No time, or a time that has passed: Published now. A future time: Scheduled. The
  expiry must be after the start (`The announcement would already have expired. Change its expiry first.`).
- **Publishing now** saves the status and one notification per recipient together, so nobody is notified about an
  announcement that was not published. A scheduled announcement notifies nobody until the publisher publishes it.
- **Back to draft** (`unschedule`) applies to a Scheduled one only and clears who scheduled it.
- **Pin / Unpin** and **Withdraw** apply to a Published one only.

## 3. Fields

| Field | Rule |
| --- | --- |
| Title | Required, at most 120 (the length of a notification title) |
| Summary | Required, at most 300. Shown in lists and in the notification |
| Message | Required, at most 10,000. Plain text, never HTML |
| Category | `General` (default), `Policy`, `Event`, `Holiday`, `Safety` |
| Priority | `Normal` (default), `Important`, `Urgent` |
| Pin on top | Pinned announcements come first for the employees |
| Ask people to confirm they read it | Turns on the "I have read it" confirmation |
| Who is it for | Everybody, or chosen companies, branches, departments and people: 1 to 200 targets (`Choose who the announcement is for.`, `Choose at most 200 targets.`). Each must still exist (`Some of the chosen targets no longer exist. Choose them again.`); repeats are dropped |
| Expires | Optional date and time. Empty: never |

Wrong fields are reported together. Texts are trimmed before they are checked.

## 4. Who it is for

Two questions with slightly different answers:

**Who is notified, and counted** (`Recipients`): accounts that can sign in (account Active, role Active). For everybody:
every such account whose employee, if it has one, has no exit date; accounts without an employee record are included. For
chosen targets: accounts whose employee has no exit date and whose company, branch, department or own record is a
target. This is worked out when the announcement is published (notifications) and again whenever HR opens it (recipient,
read and confirmed counts, and the readers list), so the counts cover the people it is for **now**.

**Who can read it** (`/api/me/announcements`): a Published, unexpired announcement that is for everybody, or whose
targets include the caller's current company, branch, department or employee record. Someone who joins a targeted
department later can read it (but was not notified). An account without an employee record sees only the announcements
for everybody. Anything else is "not found" (404).

## 5. Files

- At most **5** per announcement; PDF, PNG or JPEG, **recognised by content**, not by name; at most **10 MB** each
  (`Allowed files are PDF, PNG and JPEG, up to 10 MB.`).
- At most one **cover** picture, which must be PNG or JPEG (`A cover must be a PNG or JPEG picture.`,
  `The announcement already has a cover. Remove it before adding another.`).
- Only on a draft. The upload is refused before the body is read when the announcement does not exist or is not a draft.
- Stored under a server-made key in `Announcement:FileFolder` (the web API and the mobile API must point at the same
  folder). A file whose row fails to save is removed again; deleting a draft removes its files.
- Rate limit: 10 uploads a minute per account (`Announcement:FileUploadsPerMinute`); a refusal is 429.
- HR downloads with `announcements:View`; an employee downloads only files of announcements they can read.
- **Not scanned for malware** yet (see [MALWARE-SCAN-PLAN.md](../MALWARE-SCAN-PLAN.md)).

The form adds files only after the draft has been saved once (on the Edit page).

## 6. Reading and confirming

- The employee's list is pinned first, then newest first, and can show unread ones only. The list leaves the message out;
  opening one returns it.
- **Read** (`POST /api/me/announcements/{id}/read`): records the first read only, and marks the caller's unread
  notification about it as read. Repeating it changes nothing.
- **Confirm** (`POST .../acknowledge`, "I have read it"): only when the announcement asks for it
  (`This announcement does not need to be acknowledged.`); it records the read too. The first confirmation is kept.
- The screen marks an announcement read when it is opened.

## 7. The scheduled publisher

`AnnouncementPublisher`, a background service of the **web** API only (never the mobile API): 10 seconds after start and
then every minute it publishes the Scheduled announcements that are due, one at a time, each in its own transaction. The
status moves only if the row is still Scheduled and due, and its notifications are saved with it, so a second run or a
second server never notifies anybody twice. Who scheduled it stays its publisher. A failure is logged (exception type and
SQL error number only) and the next run tries again. `Announcement:PublisherEnabled = false` switches it off.

## 8. Permissions and roles

Module `announcements`: View, Create, Edit, Delete, Approve. Reading one's own announcements needs no grant.

| Action | Permission |
| --- | --- |
| HR list, detail, readers, file download | `announcements:View` |
| New draft | `announcements:Create` |
| Edit a draft, add or remove files | `announcements:Edit` |
| Delete a draft | `announcements:Delete` |
| Publish, schedule, back to draft, pin, unpin, withdraw | `announcements:Approve` |

Starter grants: HR Administrator everything; HR Officer View, Create, Edit, Delete, Approve; other roles none.

## 9. Screens

| Screen | Route | Permission | Purpose |
| --- | --- | --- | --- |
| Announcements | `/announcements` | `announcements:View` | State (Draft, Scheduled, Published, Expired, Withdrawn) and category filters, search in title and summary; read and confirmed counts |
| New announcement | `/announcements/new` | `announcements:Create` | The form (section 3) |
| Announcement | `/announcements/:id` | `announcements:View` | Preview as employees see it; Edit, Delete, Publish now, Schedule ("Or publish later") for a draft; Back to draft for a scheduled one; Pin / Unpin and Withdraw once published; who read it (Read, Not read, Confirmed, Not confirmed; name search) |
| Edit announcement | `/announcements/:id/edit` | `announcements:Edit` | The form plus files and cover |
| My Announcements | `/my/announcements`, `/my/announcements/:id` | Signed in | All or Unread; the announcement with its files and "I have read it" |
| Dashboard card | `/dashboard` | `dashboard:View` | The latest three for the user, unread ones marked, "See all" |

The schedule time is entered in the browser's time zone and stored in UTC.

## 10. API

| Route | Permission | |
| --- | --- | --- |
| `GET /api/announcements/query` | `announcements:View` | Filters `state`, `category`; `search`; sort `title` or `publishAt` (default newest first) |
| `GET /api/announcements/{id}`, `/{id}/readers` | `announcements:View` | Readers filter `state`: `Read`, `Unread`, `Acknowledged`, `NotAcknowledged`; `search` by name |
| `POST /api/announcements` | `announcements:Create` | `{ title, summary, body, category, priority, isPinned, requiresAck, appliesToAll, audience[{ kind, id }], expiresAt }` |
| `PUT /api/announcements/{id}` | `announcements:Edit` | Same body plus `rowVersion` |
| `DELETE /api/announcements/{id}` | `announcements:Delete` | `{ rowVersion }` |
| `POST /api/announcements/{id}/publish` | `announcements:Approve` | `{ rowVersion, publishAt? }` |
| `POST /api/announcements/{id}/unschedule`, `/withdraw` | `announcements:Approve` | `{ rowVersion }` |
| `POST /api/announcements/{id}/pin` | `announcements:Approve` | `{ rowVersion, isPinned }` |
| `POST /api/announcements/{id}/files` | `announcements:Edit` | Multipart: `file`, `rowVersion`, `cover` (`true` for the cover). Rate limited |
| `GET /api/announcements/files/{fileId}` | `announcements:View` | Download |
| `DELETE /api/announcements/files/{fileId}` | `announcements:Edit` | `{ rowVersion }` of the announcement |
| `GET /api/me/announcements`, `/{id}` | Signed in | `pageIndex, pageSize, unreadOnly` |
| `POST /api/me/announcements/{id}/read`, `/{id}/acknowledge` | Signed in | |
| `GET /api/me/announcements/files/{fileId}` | Signed in | Only files of announcements the caller can read |
| `/api/v1/announcements` (list, `/unread-count`, `/{id}`, `/{id}/read`, `/{id}/acknowledge`, `/files/{fileId}`) | Mobile API, signed in | The same rules |

`kind` is `Company`, `Branch`, `Department` or `Employee`. HR JSON has `state` (with Expired), `recipientCount`,
`readCount`, `acknowledgedCount`, `files[]` and `rowVersion`.

## 11. Edge cases

- The HR **list** counts every receipt of an announcement; the **detail** counts only receipts of its current recipients.
  After people leave or move, the two can differ.
- An employee with an exit date set (even one still in the future) gets no notification and is not counted, but can still
  read the announcements for them while their account is active.
- An account without an employee record is notified about and can read announcements for everybody only.
- Withdrawing or expiring hides the announcement from employees; notifications already sent stay in their bell, and
  opening the link then says the announcement is not available.
- The receipts of a withdrawn announcement stay (there is no delete after publishing).

## 12. What the demo mock does differently

- Announcements and receipts live in the browser and start with fictional samples. Permissions are not enforced and
  there are no row versions.
- **No background publisher:** a scheduled announcement counts as published once its time passes, but **nobody is
  notified** about it. Publishing now notifies through the demo's bell.
- File contents are kept in memory only: after a reload a download fails (`The file is not kept in the demo after a
  reload.`). The type check uses the browser's file type, not the content, and there is no rate limit.
- Opening or confirming an announcement does not mark its notification read.
- The readers list has no department names.

Not built yet: push notifications to phones (no push provider is chosen), translations of the text, malware scanning of
the files. Tests: [TESTING.md](../TESTING.md), "Fines, announcements and check-in location".
