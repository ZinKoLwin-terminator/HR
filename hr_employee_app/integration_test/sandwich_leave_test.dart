import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/features/leave/presentation/widgets/leave_request_tile.dart';
import 'package:hr_employee_app/features/leave/presentation/widgets/unpaid_days.dart';
import 'package:hr_employee_app/features/team/domain/team.dart';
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

    Future<void> signIn(E2eApp app, String code, String password) async {
      await app.typeInto('Employee ID or email', code);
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
    await app.tapText('Submit request');
    await app.waitForMessage('Leave request submitted.');
    final Object? fridayId = (await requestOn(app, friday))['id'];
    final Object? mondayId = (await requestOn(app, monday))['id'];
    await app.signOut();

    // --- The manager approves: the Friday has no effect on pay, the Monday
    // makes both days unpaid. ---
    await signIn(app, _manager, _managerPassword);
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
    await approveOpenRequest(app);
    await expectDecided(app, TeamRequestKind.leave, row);
    await app.signOut();

    // --- The employee reads it in the request. ---
    await signIn(app, _employee, _employeePassword);
    expect(await outcomesOn(app, friday), <String>['$_friday Unpaid']);
    expect(await outcomesOn(app, monday), <String>[
      '${dateText(monday)} Unpaid',
    ]);
    await openRequest(app, friday);
    await app.shows('the outcome', 'Unpaid');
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
    await app.signOut();
    await app.close();
  }, timeout: const Timeout(Duration(minutes: 10)));
}
