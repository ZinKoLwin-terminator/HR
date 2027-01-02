import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/l10n/strings_my.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/features/leave/presentation/widgets/leave_balance_tile.dart';
import 'package:hr_employee_app/features/leave/presentation/widgets/leave_request_tile.dart';
import 'package:hr_employee_app/features/leave/presentation/widgets/unpaid_days.dart';
import 'package:hr_employee_app/features/team/domain/team.dart';
import 'package:hr_employee_app/features/team/presentation/team_leave_detail_screen.dart';
import 'package:material_ui/material_ui.dart';
import 'package:package_info_plus/package_info_plus.dart';

import 'support/e2e_app.dart';
import 'support/request_days.dart';
import 'support/request_forms.dart';
import 'support/team_requests.dart';

/// The sandwich rule on the phone: leave on a Friday and on the Monday after
/// it, asked for in two requests, becomes unpaid.
///
/// Start it with `tool/run-sandwich-test.sh` only, which makes a fictional
/// company with the rule on, a manager and an employee in the throwaway
/// database `HR_IntegrationTests`, and removes everything again. The local
/// `HR` database and the app installed on the emulator stay as they are
/// ("End-to-end tests on the emulator" in `README.md`).
const String _employee = String.fromEnvironment('SANDWICH_EMPLOYEE');
const String _employeePassword = String.fromEnvironment(
  'SANDWICH_EMPLOYEE_PASSWORD',
);
const String _manager = String.fromEnvironment('SANDWICH_MANAGER');
const String _managerPassword = String.fromEnvironment(
  'SANDWICH_MANAGER_PASSWORD',
);
const String _friday = String.fromEnvironment('SANDWICH_FRIDAY');

const String _bothSides =
    'There is leave on both sides of a holiday or weekend.';
const List<String> _unpaidDay = <String>[
  'Leave around days off',
  _bothSides,
  'Unpaid',
];

void main() {
  prepareBinding();

  testWidgets('MOB-SW-01 leave around a weekend becomes unpaid', (
    WidgetTester tester,
  ) async {
    if (_employee.isEmpty || _manager.isEmpty || _friday.isEmpty) {
      fail('Start this test with tool/run-sandwich-test.sh.');
    }
    // Before the app opens: with the ordinary name this would be somebody's
    // own session.
    final PackageInfo package = await PackageInfo.fromPlatform();
    if (!package.packageName.endsWith('.leavertest')) {
      fail('This build replaced the ordinary app. Its session is untouched.');
    }

    final DateTime friday = DateTime.parse(_friday);
    final DateTime monday = DateTime(friday.year, friday.month, friday.day + 3);
    final Finder notice = find.byType(UnpaidDaysNotice);
    final Finder list = find.byType(UnpaidDaysList);

    Future<void> hold(int seconds) async {
      final Stopwatch clock = Stopwatch()..start();
      while (clock.elapsed.inSeconds < seconds) {
        await tester.pump(const Duration(milliseconds: 100));
      }
    }

    /// Leaves the screen still for a moment: the script takes a picture.
    Future<void> mark(String name) async {
      debugPrint('E2E-MARK $name');
      await hold(3);
    }

    /// The open page in Burmese: every text of [english] is translated within
    /// [part] and its English is gone. Text that does not fit fails the test.
    Future<void> inBurmese(
      E2eApp app,
      String name,
      Finder part,
      List<String> english, {
      String outcome = '',
    }) async {
      await app.useLanguage(AppLanguage.myanmar);
      await app.reveal('the part about unpaid days', part);
      for (final String text in english) {
        expect(stringsMy[text], isNotNull, reason: 'Not translated: "$text".');
        await app.showsPart(
          'the Burmese for "$text"',
          translate(AppLanguage.myanmar, text, <Object>[outcome]),
          within: part,
        );
        expect(
          find.descendant(
            of: part,
            matching: find.text(
              translate(AppLanguage.english, text, <Object>[outcome]),
            ),
          ),
          findsNothing,
        );
      }
      await mark('$name-my');
      await app.useLanguage(AppLanguage.english);
    }

    /// The whole page in Burmese, with [english] as a sample of its texts.
    Future<void> pageInBurmese(
      E2eApp app,
      String name,
      List<String> english,
    ) async {
      await app.useLanguage(AppLanguage.myanmar);
      for (final String text in english) {
        await app.waitFor(
          'the Burmese for "$text"',
          find.text(stringsMy[text]!),
        );
      }
      await mark('$name-my');
      await app.useLanguage(AppLanguage.english);
    }

    Future<void> signIn(E2eApp app, String code, String password) async {
      await app.typeInto('Employee ID, phone or email', code);
      await app.typeInto('Password', password);
      await app.tapText('Sign in');
      await app.waitFor('the dashboard', find.text('Leave left'));
      await app.goHome();
    }

    /// The employee's request for a day, as the server has it.
    Future<Json> requestOn(E2eApp app, DateTime day) async =>
        (await app.getAll(ApiEndpoints.leaveRequests))
            .singleWhere((Json r) => r['startDate'] == dateText(day));

    Future<List<String>> outcomesOn(E2eApp app, DateTime day) async => <String>[
      for (final Json d in asRows((await requestOn(app, day))['unpaidDays']))
        '${d['date']} ${d['outcome']}',
    ];

    /// Both days are named in the warning that is on the screen.
    Future<void> namesBothDays(E2eApp app) async {
      await app.reveal('the warning', notice);
      for (final DateTime day in <DateTime>[friday, monday]) {
        await app.showsPart(
          'an unpaid day',
          DateFormatter.weekdayDayMonth(day),
          within: notice,
        );
      }
    }

    /// The waiting days of the one leave type, on the leave page.
    Future<void> pendingDays(E2eApp app, double days) async {
      await app.openTab('Leave');
      final Finder tile = find.byType(LeaveTypeTile);
      await app.waitFor('the leave type', tile);
      expect(tester.widget<LeaveTypeTile>(tile).balance.pendingDays, days);
    }

    Future<void> openRequest(E2eApp app, DateTime day) async {
      final Object? id = (await requestOn(app, day))['id'];
      await app.openTab('Leave');
      await app.tap(
        'the request',
        find.byWidgetPredicate(
          (Widget w) => w is LeaveRequestRow && w.request.id == '$id',
        ),
      );
      await app.waitFor('the unpaid days', find.byType(UnpaidDaysList));
      await app.reveal('the unpaid days', find.text('Leave around days off'));
    }

    // --- The employee asks: no warning for the Friday alone, then one that
    // names both days. ---
    E2eApp app = await E2eApp.open(
      tester,
      needsSignIn: false,
      allowWrites: true,
    );
    expect(app.isAtLogin, isTrue, reason: 'A session was already saved.');
    await signIn(app, _employee, _employeePassword);
    final Json type = (await app.getList(ApiEndpoints.leaveTypes)).first;

    await fillLeaveForm(
      app,
      type: type,
      day: friday,
      reason: 'TST- sandwich Friday',
    );
    await hold(3);
    expect(notice, findsNothing);
    await app.tapText('Submit request');
    await app.waitForMessage('Leave request submitted.');

    await fillLeaveForm(
      app,
      type: type,
      day: monday,
      reason: 'TST- sandwich Monday',
    );
    await app.waitFor(
      'the warning',
      find.text('May become unpaid if this is approved'),
    );
    await namesBothDays(app);
    await mark('warned');
    await inBurmese(app, 'warned', notice, <String>[
      'May become unpaid if this is approved',
      _bothSides,
    ]);
    await app.tapText('Submit request');
    await app.waitForMessage('Leave request submitted.');
    final Object? fridayId = (await requestOn(app, friday))['id'];
    final Object? mondayId = (await requestOn(app, monday))['id'];
    await pendingDays(app, 2);
    await app.signOut();

    // --- The manager approves: the Friday has no effect on pay, the Monday
    // makes both days unpaid. ---
    await signIn(app, _manager, _managerPassword);
    // The employee's waiting days are not the manager's.
    await pendingDays(app, 0);
    await app.goHome();
    Json row = await openTeamRequest(app, TeamRequestKind.leave, fridayId);
    await hold(3);
    expect(notice, findsNothing);
    await approveOpenRequest(app);
    await expectDecided(app, TeamRequestKind.leave, row);

    row = await openTeamRequest(app, TeamRequestKind.leave, mondayId);
    await app.waitFor(
      'the warning',
      find.text('Will become unpaid when you approve'),
    );
    await namesBothDays(app);
    await mark('approver');
    await inBurmese(app, 'approver', notice, <String>[
      'Will become unpaid when you approve',
      _bothSides,
    ]);
    await approveOpenRequest(app);
    await expectDecided(app, TeamRequestKind.leave, row);

    // The team's leave has the same day for the manager.
    await app.goHome();
    await app.openService('Team leave');
    if (friday.month != DateTime.now().month) {
      await app.tap('the next month', find.byIcon(Icons.chevron_right_rounded));
    }
    await app.tap(
      'the Friday',
      find.descendant(
        of: find.byType(AppCard),
        matching: find.textContaining(DateFormatter.dayMonthYear(friday)),
      ),
    );
    await app.waitFor('the leave', find.byType(TeamLeaveDetailScreen));
    await app.reveal('the unpaid days', list);
    await app.shows('the outcome', 'Unpaid', within: list);
    await mark('team');
    await inBurmese(app, 'team', list, _unpaidDay);
    await app.signOut();

    // --- The employee reads it in the request. ---
    await signIn(app, _employee, _employeePassword);
    expect(await outcomesOn(app, friday), <String>['$_friday Unpaid']);
    expect(await outcomesOn(app, monday), <String>[
      '${dateText(monday)} Unpaid',
    ]);
    // The pages around it in Burmese: the overview, all requests, the types.
    // Approved since the sign-out, and unpaid days do not use the balance.
    await pendingDays(app, 0);
    await app.waitFor('the requests', find.byType(LeaveRequestRow));
    await pageInBurmese(app, 'leave', <String>['Your leave types', 'Apply']);
    await app.tap('all types', find.textContaining('View all'));
    await pageInBurmese(app, 'types', <String>[
      'Days left this year. Tap a type to apply.',
    ]);
    await tester.tapAt(const Offset(40, 40)); // closes the sheet
    await app.settle();
    await app.tapText('See all');
    await app.waitFor('the year', find.text('My requests'));
    expect(
      find.descendant(
        of: find.byType(LeaveRequestRow),
        matching: find.text('Unpaid'),
      ),
      findsNWidgets(2),
      reason: 'The list marks both days as unpaid.',
    );
    await mark('requests');
    await pageInBurmese(app, 'requests', <String>['My requests', 'All']);
    await app.goHome();

    await openRequest(app, friday);
    await app.shows('the outcome', 'Unpaid', within: list);
    await inBurmese(app, 'unpaid', list, _unpaidDay);
    // HR keeps the Friday paid now, on the web.
    await mark('unpaid');
    final Stopwatch clock = Stopwatch()..start();
    while ((await outcomesOn(app, friday)).single != '$_friday Waived') {
      if (clock.elapsed > const Duration(seconds: 60)) {
        fail('Waited 60s for HR to keep the day paid.');
      }
      await hold(1);
    }
    await tester.pumpWidget(const SizedBox());

    // --- Opened again, the app shows the decision and its reason. ---
    app = await E2eApp.open(tester, needsSignIn: false, allowWrites: true);
    expect(app.isAtLogin, isFalse, reason: 'The session is kept.');
    await openRequest(app, friday);
    await app.shows('the outcome', 'Kept paid: Family emergency');
    await mark('kept-paid');
    await inBurmese(app, 'kept-paid', list, <String>[
      'Leave around days off',
      _bothSides,
      'Kept paid: {0}',
    ], outcome: 'Family emergency');
    await app.signOut();
    await app.close();
  }, timeout: const Timeout(Duration(minutes: 10)));
}
