# Screens

41 PNGs, 1170 x 2532 (390 x 844 at 3x — iPhone 14 Pro / Pixel 8 class).

Rendered from the **running app**: the real `HrEmployeeApp`, the real router
and the real widgets, driven through every route. Only three things a
headless renderer cannot provide were substituted — platform storage, device
info and the GPS.

The orange **"Sample data — not from the HR system"** banner appears in every
shot because that is genuinely what the app shows while `USE_MOCK_DATA=true`.
No backend contract has been agreed yet, so the figures are invented. The
banner is not a watermark added for these images; it is part of the UI.

Grouped into one folder per feature (`01-auth/`, `02-dashboard/` …).

| # | File | Screen |
|---|---|---|
| 01 | `01-auth/01-splash.png` | Splash, shown while the stored session is read |
| 02 | `01-auth/02-login.png` | Sign in — employee ID or email, remember me, demo shortcut |
| 03 | `01-auth/03-forgot-password.png` | Request a reset link |
| 04 | `01-auth/04-reset-password.png` | Set a new password from an emailed link |
| 05 | `02-dashboard/05-dashboard.png` | Home, before check-in |
| 06 | `02-dashboard/06-dashboard-checked-in.png` | Home, after check-in — late badge, check-out action |
| 07 | `03-attendance/07-attendance.png` | Punch panel, monthly summary, paginated history |
| 08 | `03-attendance/08-attendance-detail.png` | One day: times, late/early flags, recorded location |
| 09 | `04-leave/09-leave-balances.png` | Leave → Balances tab |
| 09b | `04-leave/09b-leave-types-sheet.png` | All leave types sheet |
| 10 | `04-leave/10-leave-requests.png` | Leave → Requests tab, status filter |
| 11 | `04-leave/11-apply-leave.png` | Apply for leave — type, duration, dates, attachments |
| 12 | `04-leave/12-leave-detail-pending.png` | Pending request, withdrawable |
| 13 | `04-leave/13-leave-detail-approved.png` | Approved request with decision and attachment |
| 14 | `05-payslip/14-payslip-masked.png` | Payslip list, amounts masked (the default) |
| 15 | `05-payslip/15-payslip-revealed.png` | Payslip list, amounts revealed |
| 16 | `05-payslip/16-payslip-detail.png` | Earnings, deductions, net pay |
| 17 | `06-profile/17-profile.png` | Employee record, HR-controlled fields read-only |
| 18 | `06-profile/18-edit-profile.png` | The self-editable fields only |
| 19 | `06-profile/19-change-password.png` | Change password |
| 20 | `07-notifications/20-notifications.png` | Inbox, unread filter, mark all read |
| 21 | `07-notifications/21-notification-detail.png` | One notification with a deep link |
| 22 | `08-announcements/22-announcements.png` | Announcements list |
| 23 | `08-announcements/23-announcement-detail.png` | One announcement, acknowledge |
| 24 | `09-fines/24-my-fines.png` | My fines |
| 25 | `10-workday/25-work-requests.png` | Attendance adjustment and overtime requests |
| 26 | `10-workday/26-schedule.png` | My work schedule |
| 27 | `11-documents/27-documents.png` | My documents |
| 28 | `12-grievance/28-my-grievances.png` | My grievances |
| 29 | `12-grievance/29-new-grievance.png` | Raise a grievance |
| 30 | `12-grievance/30-grievance-detail.png` | Submitted grievance, messages with HR |
| 31 | `12-grievance/31-edit-grievance.png` | Edit a draft grievance |
| 32 | `13-performance/32-my-scorecards.png` | My KPI scorecards |
| 33 | `13-performance/33-scorecard-detail.png` | Enter KPI results |
| 34 | `14-team/34-team.png` | My team (managers) |
| 35 | `14-team/35-team-leave-requests.png` | Team leave requests to approve |
| 36 | `14-team/36-team-adjustment-requests.png` | Team attendance corrections |
| 37 | `14-team/37-team-overtime-requests.png` | Team overtime requests |
| 38 | `14-team/38-team-attendance.png` | Team attendance for a day |
| 39 | `14-team/39-team-leave.png` | Team leave calendar |
| 40 | `14-team/40-team-reviews.png` | KPI reviews to do |

## Regenerating

```bash
flutter test test/screenshots --update-goldens --run-skipped
```

The harness is `test/screenshots/app_screenshots_test.dart`. It is tagged
`screenshots` and skipped by the normal `flutter test` run, so a deliberate
UI change does not fail the build — regenerating is an explicit action.
