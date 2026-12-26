import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/features/leave/presentation/widgets/leave_request_tile.dart';
import 'package:hr_employee_app/features/team/domain/team.dart';
import 'package:hr_employee_app/features/team/presentation/team_request_screen.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'support/e2e_app.dart';
import 'support/request_days.dart';

/// A manager's decisions, on the emulator against the local `HR` database.
/// These tests WRITE: back up first, then run the whole file with
/// `--dart-define=HRMS_E2E_ALLOW_WRITES=1`. They build on each other.
///
/// Two people take part, and a person signs both in by hand:
/// 1. an employee (or the session saved on the emulator) asks and signs out;
/// 2. that employee's manager signs in, decides and signs out;
/// 3. the employee signs in again and reads the decisions.
///
/// Only requests whose reason starts with `TST-` are ever decided. Corrections
/// and overtime are only rejected: an approved one would change attendance and
/// pay for good. Approved leave is cancelled again at the end.
void main() {
  prepareBinding();

  final String run = 'TST-${DateFormat('MMddHHmmss').format(DateTime.now())}';
  final String approvedReason = '$run to approve';
  final String rejectedReason = '$run to reject';
  final String remarks = '$run not this week';

  // What the first test hands to the others.
  String? employeeCode;
  Json? toApprove;
  Json? toReject;
  bool isManagerSignedIn = false;
  bool isDecided = false;

  // [needs] is checked first: without it nobody is asked to sign in.
  void journey(
    String name,
    Future<void> Function(E2eApp app) body, {
    void Function()? needs,
  }) {
    testWidgets(name, (WidgetTester tester) async {
      needs?.call();
      final E2eApp app = await E2eApp.open(
        tester,
        allowWrites: true,
        signInPatience: _signInPatience,
      );
      await body(app);
      await app.close();
    }, timeout: const Timeout(Duration(minutes: 20)));
  }

  void requests() {
    if (employeeCode == null || toApprove == null || toReject == null) {
      fail('MOB-TM-01 did not send the requests: run the whole file.');
    }
  }

  void manager() {
    requests();
    if (!isManagerSignedIn) {
      fail('Not run: the manager did not sign in (see MOB-TM-02).');
    }
  }

  void decisions() {
    requests();
    if (!isDecided) {
      fail('Not run: the manager did not finish (see MOB-TM-02 to 05).');
    }
  }

  journey('MOB-TM-01 an employee asks, then signs out', (app) async {
    // The session of an earlier run may be the manager's.
    if ((await app.getObject(ApiEndpoints.teamSummary))['canApproveLeave'] ==
        true) {
      await _signOut(app);
      debugPrint('E2E: first, sign in as the EMPLOYEE who asks.');
      await app.waitForSignIn(_signInPatience);
    }
    final Json me = await app.getObject(ApiEndpoints.myProfile);
    if (me['reportingManagerName'] == null) {
      fail('The signed-in employee has no manager. Use another employee.');
    }
    await _withdrawOldRequests(app);

    final Json type = (await app.getList(ApiEndpoints.leaveTypes))
        .firstWhere((Json t) => t['code'] == 'CL');
    Future<Json> apply(String reason) async {
      final List<Json> all = await app.getAll(ApiEndpoints.leaveRequests);
      final DateTime? day = await freeWorkingDay(app, all);
      if (day == null) {
        fail('No free working day is left this year.');
      }
      final int status = await app.send(
        'POST',
        ApiEndpoints.leaveRequests,
        <String, dynamic>{
          'leaveTypeId': type['id'],
          'startDate': dateText(day),
          'endDate': dateText(day),
          'dayPortion': 'FullDay',
          'reason': reason,
        },
      );
      expect(status, 201);
      return (await app.getAll(ApiEndpoints.leaveRequests))
          .singleWhere((Json r) => r['reason'] == reason);
    }

    toApprove = await apply(approvedReason);
    toReject = await apply(rejectedReason);

    // One of each waiting is enough; an earlier run may have left them.
    await _askOnce(app, ApiEndpoints.attendanceAdjustments, <String, dynamic>{
      'requestedCheckIn': '09:00:00',
      'requestedCheckOut': '18:00:00',
      'reason': '$run forgot to punch',
    });
    await _askOnce(app, ApiEndpoints.overtime, <String, dynamic>{
      'startTime': '20:00:00',
      'endTime': '21:00:00',
      'reason': '$run month end',
    });

    employeeCode = '${me['employeeId']}';
    await _signOut(app);
    debugPrint('E2E: next, sign in as the MANAGER of that employee.');
  });

  journey(
    'MOB-TM-02 the manager sees the team, not themselves',
    needs: requests,
    (app) async {
      final Json me = await app.getObject(ApiEndpoints.myProfile);
      final Json summary = await app.getObject(ApiEndpoints.teamSummary);
      if (summary['canApproveLeave'] != true ||
          summary['canApproveAttendance'] != true) {
        fail('The person signed in may not approve leave and attendance.');
      }
      final List<Json> waiting = await _waiting(app, TeamRequestKind.leave);
      for (final Json sent in <Json>[toApprove!, toReject!]) {
        if (!waiting.any((Json r) => '${r['id']}' == '${sent['id']}')) {
          fail('The person signed in is not the manager of that employee.');
        }
      }
      expect(summary['pendingLeave'], waiting.length);
      for (final TeamRequestKind kind in TeamRequestKind.values) {
        final bool hasOwn = (await _waiting(
          app,
          kind,
        )).any((Json r) => r['employeeCode'] == me['employeeId']);
        expect(
          hasOwn,
          isFalse,
          reason: 'Own ${kind.wire} request in the list.',
        );
      }
      isManagerSignedIn = true;
    },
  );

  journey('MOB-TM-03 the manager approves a leave request', needs: manager, (
    app,
  ) async {
    final Json row = await _open(app, TeamRequestKind.leave, toApprove!['id']);
    await app.shows('the reason', approvedReason);
    await app.tapText('Approve');
    await app.waitFor('the question', find.text('Approve this request?'));
    await app.tap('the confirmation', _inDialog('Approve'));
    await app.waitForMessage('Approved.');
    await _expectGone(app, TeamRequestKind.leave, row);
  });

  journey('MOB-TM-04 the manager rejects one, with a reason', needs: manager, (
    app,
  ) async {
    final Json row = await _open(app, TeamRequestKind.leave, toReject!['id']);
    await _reject(app, remarks, checkReason: true);
    await _expectGone(app, TeamRequestKind.leave, row);
  });

  journey('MOB-TM-05 a correction and overtime are rejected', needs: manager, (
    app,
  ) async {
    for (final TeamRequestKind kind in <TeamRequestKind>[
      TeamRequestKind.adjustment,
      TeamRequestKind.overtime,
    ]) {
      final List<Json> ours = <Json>[
        for (final Json r in await _waiting(app, kind))
          if (r['employeeCode'] == employeeCode && _isTest(r)) r,
      ];
      expect(ours, isNotEmpty, reason: 'No TST- ${kind.wire} is waiting.');
      for (final Json r in ours) {
        final Json row = await _open(app, kind, r['id']);
        await _reject(app, remarks);
        await _expectGone(app, kind, row);
      }
    }
    isDecided = true;
    await _signOut(app);
    debugPrint('E2E: last, sign in as the EMPLOYEE again.');
  });

  journey('MOB-TM-06 the employee reads the decisions', needs: decisions, (
    app,
  ) async {
    final Json me = await app.getObject(ApiEndpoints.myProfile);
    if (me['employeeId'] != employeeCode) {
      fail('Sign in as the employee who asked in MOB-TM-01.');
    }
    Future<Json> request(Json sent) =>
        app.getObject(ApiEndpoints.leaveRequestById('${sent['id']}'));

    expect((await request(toApprove!))['status'], 'Approved');
    final Json rejected = await request(toReject!);
    expect(rejected['status'], 'Rejected');
    expect(rejected['decisionRemark'], remarks);

    await app.openTab('Leave');
    await app.tapText('See all');
    await app.tap(
      'the rejected request',
      find.byWidgetPredicate(
        (Widget w) =>
            w is LeaveRequestRow && w.request.id == '${toReject!['id']}',
      ),
    );
    await app.waitFor('the detail', find.text(rejectedReason));
    await app.reveal(
      "the manager's remark",
      find.textContaining(remarks, findRichText: true),
    );

    for (final String path in <String>[
      ApiEndpoints.attendanceAdjustments,
      ApiEndpoints.overtime,
    ]) {
      final List<Json> decided = <Json>[
        for (final Json r in await app.getAll(path))
          if (r['remarks'] == remarks) r,
      ];
      expect(decided, isNotEmpty);
      expect(decided.every((Json r) => r['status'] == 'Rejected'), isTrue);
    }

    // The approved day is given back.
    expect(
      await app.send(
        'POST',
        ApiEndpoints.cancelLeaveRequest('${toApprove!['id']}'),
      ),
      200,
    );
    expect((await request(toApprove!))['status'], 'Cancelled');
  });
}

const Duration _signInPatience = Duration(minutes: 15);

bool _isTest(Json request) => '${request['reason']}'.startsWith('TST-');

Future<List<Json>> _waiting(E2eApp app, TeamRequestKind kind) =>
    app.getList(ApiEndpoints.teamRequests(kind.wire));

/// Withdraws what an earlier, broken run left waiting or approved.
Future<void> _withdrawOldRequests(E2eApp app) async {
  for (final Json r in await app.getAll(ApiEndpoints.leaveRequests)) {
    if (_isTest(r) &&
        const <String>['Pending', 'Approved'].contains(r['status'])) {
      final int status = await app.send(
        'POST',
        ApiEndpoints.cancelLeaveRequest('${r['id']}'),
      );
      debugPrint('E2E: old TST- leave request withdrawn: $status');
    }
  }
}

/// Asks for a worked day of this month, unless a `TST-` request waits already.
Future<void> _askOnce(E2eApp app, String path, Json body) async {
  final List<Json> earlier = await app.getAll(path);
  if (earlier.any((Json r) => _isTest(r) && r['status'] == 'Pending')) {
    return;
  }
  final DateTime? day = await workedDay(app, taken: datesOf(earlier));
  if (day == null) {
    fail('No worked day of this month is free for a request.');
  }
  expect(
    await app.send('POST', path, <String, dynamic>{
      'date': dateText(day),
      ...body,
    }),
    201,
  );
}

/// Opens one waiting request from the Services page, as a manager does, and
/// makes sure it is the right one before anything is decided.
Future<Json> _open(E2eApp app, TeamRequestKind kind, Object? id) async {
  final Json row = (await _waiting(
    app,
    kind,
  )).firstWhere((Json r) => '${r['id']}' == '$id');
  if (!_isTest(row)) {
    fail('Not a test request.');
  }
  await app.goHome();
  await app.openService(switch (kind) {
    TeamRequestKind.leave => 'Leave requests',
    TeamRequestKind.adjustment => 'Attendance corrections',
    TeamRequestKind.overtime => 'Overtime requests',
  });

  final String day = DateFormatter.weekdayDayMonth(
    DateTime.parse('${row['startDate']}'),
  );
  final Finder card = find.byWidgetPredicate((Widget w) => w is AppCard);
  final Finder ofEmployee = find.ancestor(
    of: find.text('${row['employeeName']}'),
    matching: card,
  );
  await app.waitFor('the waiting requests', ofEmployee);
  await app.tap(
    'the request',
    find.descendant(of: ofEmployee, matching: find.textContaining(day)),
  );
  final Finder screen = find.byType(TeamRequestScreen);
  await app.waitFor('the request in full', screen);
  final TeamRequest shown = app.tester
      .widget<TeamRequestScreen>(screen)
      .request;
  if ('${shown.id}' != '$id') {
    fail('Another request opened. Nothing was decided.');
  }
  return row;
}

Finder _inDialog(String text) =>
    find.descendant(of: find.byType(AlertDialog), matching: find.text(text));

Future<void> _reject(
  E2eApp app,
  String remarks, {
  bool checkReason = false,
}) async {
  await app.tapText('Reject');
  await app.waitFor('the question', find.text('Reject this request?'));
  if (checkReason) {
    await app.tap('the confirmation', _inDialog('Reject'));
    await app.waitFor('the refusal', find.text('A reason is required.'));
  }
  await app.typeAt(
    'the reason',
    find.byKey(const ValueKey<String>('decision-remarks')),
    remarks,
  );
  await app.tap('the confirmation', _inDialog('Reject'));
  await app.waitForMessage('Rejected.');
}

/// A decided request leaves the list, and cannot be decided again.
Future<void> _expectGone(E2eApp app, TeamRequestKind kind, Json row) async {
  final bool isWaiting = (await _waiting(
    app,
    kind,
  )).any((Json r) => r['id'] == row['id']);
  expect(isWaiting, isFalse);
  expect(
    await app.send(
      'POST',
      ApiEndpoints.teamDecision(
        kind.wire,
        (row['id'] as num).toInt(),
        'approve',
      ),
      <String, dynamic>{'rowVersion': row['rowVersion']},
    ),
    409,
  );
}

Future<void> _signOut(E2eApp app) async {
  await app.goHome();
  await app.openTab('Profile');
  await app.tapText('Sign out');
  await app.waitFor('the question', find.text('Sign out?'));
  await app.tap('the confirmation', _inDialog('Sign out'));
  await app.waitFor('the login screen', find.text('Welcome back'));
}
