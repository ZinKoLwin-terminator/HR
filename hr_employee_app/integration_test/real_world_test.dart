import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/features/attendance/presentation/screens/attendance_detail_screen.dart';
import 'package:hr_employee_app/features/attendance/presentation/widgets/attendance_history_tile.dart';
import 'package:hr_employee_app/features/leave/presentation/widgets/leave_request_tile.dart';
import 'package:hr_employee_app/features/team/domain/team.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'support/e2e_app.dart';
import 'support/request_days.dart';
import 'support/request_forms.dart';
import 'support/team_requests.dart';

/// Real-world stories, on the emulator against the local `HR` database: what
/// happens after a manager says yes.
///
/// * `leave`: a day off is asked for, approved, and seen in the balance and
///   the schedule; at the end the plans change and it is given back.
/// * `forgot`: a check-out was forgotten; the approved correction repairs the
///   day for the employee and in the manager's team attendance.
/// * `overtime`: an evening's work is asked for and approved. Its pay is
///   worked out by payroll on the web, which these tests do not reach.
///
/// These tests WRITE, and unlike `team_flow_test.dart` they approve a
/// correction and overtime: one attendance record and an hour of overtime of
/// the employee stay changed. Back up first, then run the whole file with
/// `--dart-define=HRMS_E2E_ALLOW_WRITES=1`. The stories share two sign-ins by
/// hand: the employee (or the session saved on the emulator) asks, the manager
/// decides, the employee reads the outcome.
void main() {
  prepareBinding();

  final String run = 'TST-${DateFormat('MMddHHmmss').format(DateTime.now())}';

  // What each story hands to its next chapter; null until it got there.
  String? employeeCode;
  _Leave? leave;
  _Forgotten? forgotten;
  Json? overtime;
  final Set<TeamRequestKind> approved = <TeamRequestKind>{};
  bool isManagerDone = false;

  // [needs] is checked first: without it nobody is asked to sign in.
  void chapter(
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
    }, timeout: const Timeout(Duration(minutes: 40)));
  }

  void needsApproval(TeamRequestKind kind) {
    if (!isManagerDone || !approved.contains(kind)) {
      fail('Not run: the ${kind.wire} request was not approved.');
    }
  }

  // --- The employee asks ---------------------------------------------------

  chapter('MOB-RW-01 leave: the employee asks for a day off', (app) async {
    // The session of an earlier run may be the manager's.
    if ((await app.getObject(ApiEndpoints.teamSummary))['canApproveLeave'] ==
        true) {
      await app.signOut();
      debugPrint('E2E: first, sign in as the EMPLOYEE who asks.');
      await app.waitForSignIn(_signInPatience);
    }
    final Json me = await app.getObject(ApiEndpoints.myProfile);
    if (me['reportingManagerName'] == null) {
      fail('The signed-in employee has no manager. Use another employee.');
    }
    await withdrawOldRequests(app);
    employeeCode = '${me['employeeId']}';

    final Json type = (await app.getList(ApiEndpoints.leaveTypes))
        .firstWhere((Json t) => t['code'] == 'CL');
    final DateTime? day = await freeWorkingDay(
      app,
      await app.getAll(ApiEndpoints.leaveRequests),
    );
    if (day == null) {
      markTestSkipped('No free working day is left this year.');
      return;
    }
    final _Balance before = await _balance(app, type['id']);
    final String reason = '$run family matter';
    await applyForLeave(app, type: type, day: day, reason: reason);
    await app.waitForMessage('Leave request submitted.');

    // Waiting for the manager, the day is held but not used.
    expect(await _balance(app, type['id']), (
      pending: before.pending + 1,
      used: before.used,
      remaining: before.remaining - 1,
    ));
    leave = _Leave(
      type: type,
      day: day,
      before: before,
      request: (await app.getAll(ApiEndpoints.leaveRequests))
          .singleWhere((Json r) => r['reason'] == reason),
    );
  });

  chapter('MOB-RW-02 forgot: the employee asks for the missing check-out', (
    app,
  ) async {
    final Set<String> taken = datesOf(
      await app.getAll(ApiEndpoints.attendanceAdjustments),
    );
    final _Forgotten? day = await _forgottenDay(app, taken);
    if (day == null) {
      markTestSkipped('No worked day of this month is free for a correction.');
      return;
    }
    final String reason = '$run forgot to check out';
    await app.openService('Requests');
    await app.waitFor('the button', find.text('New attendance request'));
    await fillWorkRequest(
      app,
      day: day.date,
      to: ('Correct check-out', TimeOfDay.fromDateTime(day.checkOut)),
      reason: reason,
    );
    await app.waitForMessage('Request sent.');
    day.request = (await app.getAll(ApiEndpoints.attendanceAdjustments))
        .singleWhere((Json r) => r['reason'] == reason);

    // Asking changes nothing yet.
    expect((await _record(app, day.id))['checkOutAt'], day.oldCheckOut);
    forgotten = day;
  }, needs: () => _needsEmployee(employeeCode));

  chapter('MOB-RW-03 overtime: the employee asks for an evening', (app) async {
    final DateTime? day = await workedDay(
      app,
      taken: datesOf(await app.getAll(ApiEndpoints.overtime)),
    );
    if (day == null) {
      markTestSkipped('No worked day of this month is free for overtime.');
    } else {
      final String reason = '$run month end';
      await app.openService('Requests');
      await app.tapText('Overtime');
      await app.waitFor('the button', find.text('Request overtime'));
      await fillWorkRequest(
        app,
        day: day,
        from: ('Start time', const TimeOfDay(hour: 20, minute: 0)),
        to: ('End time', const TimeOfDay(hour: 21, minute: 0)),
        reason: reason,
      );
      await app.waitForMessage('Request sent.');
      overtime = (await app.getAll(ApiEndpoints.overtime))
          .singleWhere((Json r) => r['reason'] == reason);
    }
    await app.signOut();
    debugPrint('E2E: next, sign in as the MANAGER of that employee.');
  }, needs: () => _needsEmployee(employeeCode));

  // --- The manager decides -------------------------------------------------

  chapter('MOB-RW-04 the manager approves what the employee asked', (
    app,
  ) async {
    final Json summary = await app.getObject(ApiEndpoints.teamSummary);
    if (summary['canApproveLeave'] != true ||
        summary['canApproveAttendance'] != true) {
      fail('The person signed in may not approve leave and attendance.');
    }
    await _rejectLeftovers(app, employeeCode!, <Object?>{
      forgotten?.request['id'],
      overtime?['id'],
    });
    for (final (TeamRequestKind kind, Json? sent) in <(TeamRequestKind, Json?)>[
      (TeamRequestKind.leave, leave?.request),
      (TeamRequestKind.adjustment, forgotten?.request),
      (TeamRequestKind.overtime, overtime),
    ]) {
      if (sent == null) {
        continue;
      }
      final Json row = await openTeamRequest(app, kind, sent['id']);
      expect(row['employeeCode'], employeeCode);
      await app.shows('the reason', '${sent['reason']}');
      await approveOpenRequest(app);
      await expectDecided(app, kind, row);
      approved.add(kind);
    }

    if (forgotten case final _Forgotten day) {
      final Json shown = (await app.getList(
        ApiEndpoints.teamAttendance,
        <String, dynamic>{'date': dateText(day.date)},
      )).singleWhere((Json p) => p['employeeCode'] == employeeCode);
      expect(
        '${shown['checkOut']}',
        startsWith(DateFormat('HH:mm').format(day.checkOut)),
      );
    }
    if (leave case final _Leave asked) {
      await _expectInTeamLeave(app, asked.day, employeeCode!);
    }
    isManagerDone = true;
    await app.signOut();
    debugPrint('E2E: last, sign in as the EMPLOYEE again.');
  }, needs: () => _needsRequests(<Object?>[leave, forgotten, overtime]));

  // --- The employee reads the outcome --------------------------------------

  chapter('MOB-RW-05 leave: approved, used, and given back', (app) async {
    await _expectEmployee(app, employeeCode);
    final _Leave(:Json type, :DateTime day, :_Balance before, :Json request) =
        leave!;
    // The day held is now a day used.
    expect(await _balance(app, type['id']), (
      pending: before.pending,
      used: before.used + 1,
      remaining: before.remaining - 1,
    ));

    await app.openTab('Leave');
    await app.tapText('See all');
    final Finder row = find.byWidgetPredicate(
      (Widget w) => w is LeaveRequestRow && w.request.id == '${request['id']}',
    );
    await app.waitFor('the requests', find.byType(LeaveRequestRow));
    await app.reveal('the request', row);
    await app.shows('the decision', 'Approved', within: row);

    // The schedule no longer expects the employee that day.
    final DateTime monday = _mondayOf(day);
    final Json week = await app.getObject(
      ApiEndpoints.schedule,
      <String, dynamic>{'weekStart': dateText(monday)},
    );
    final Json cell = asRows(week['days'])
        .singleWhere((Json d) => d['date'] == dateText(day));
    expect(cell['kind'], 'Leave');
    await app.goHome();
    await app.openService('Schedule');
    await app.waitFor('the week', find.byTooltip('Next week'));
    for (
      DateTime shown = _mondayOf(DateTime.now());
      shown.isBefore(monday);
      shown = DateTime(shown.year, shown.month, shown.day + 7)
    ) {
      await app.tap('the next week', find.byTooltip('Next week'));
    }
    await app.waitFor('the leave in the week', find.text('${cell['label']}'));

    // The plans change: the day comes back.
    expect(
      await app.send(
        'POST',
        ApiEndpoints.cancelLeaveRequest('${request['id']}'),
      ),
      200,
    );
    expect(await _balance(app, type['id']), before);
  }, needs: () => needsApproval(TeamRequestKind.leave));

  chapter('MOB-RW-06 forgot: the day is complete', (app) async {
    await _expectEmployee(app, employeeCode);
    final _Forgotten day = forgotten!;
    final Json record = await _record(app, day.id);
    expect(
      DateTime.parse('${record['checkOutAt']}').toLocal(),
      day.checkOut,
      reason: 'The approved check-out is not in the record.',
    );
    expect(record['checkInAt'], day.checkIn, reason: 'The check-in moved.');
    expect(record['workedMinutes'], greaterThan(day.oldWorkedMinutes));

    await app.openTab('Attendance');
    await app.waitFor('the history heading', find.text('History'));
    final Finder tile = find.byWidgetPredicate(
      (Widget w) => w is AttendanceHistoryTile && w.record.id == day.id,
    );
    await app.waitFor('the days', find.byType(AttendanceHistoryTile));
    await app.reveal('the day', tile);
    final String time = DateFormat('h:mm a').format(day.checkOut);
    await app.showsPart('the check-out', time, within: tile);
    await app.tap('the day', tile);
    // The page behind has a "Check out" of its own.
    final Finder detail = find.byType(AttendanceDetailScreen);
    await app.waitFor(
      'the day in full',
      find.descendant(of: detail, matching: find.text('Check out')),
    );
    await app.shows('the check-out', time, within: detail);
    expect(find.text('Not checked out yet'), findsNothing);
  }, needs: () => needsApproval(TeamRequestKind.adjustment));

  chapter('MOB-RW-07 overtime: approved in the list', (app) async {
    await _expectEmployee(app, employeeCode);
    final Json mine = (await app.getAll(ApiEndpoints.overtime))
        .singleWhere((Json r) => r['id'] == overtime!['id']);
    expect(mine['status'], 'Approved');

    await app.openService('Requests');
    await app.tapText('Overtime');
    final Finder card = find.ancestor(
      of: find.text('${mine['reason']}'),
      matching: find.byType(AppCard),
    );
    await app.waitFor('the overtime', find.byType(AppCard));
    await app.reveal('the request', card);
    await app.shows('the decision', 'Approved', within: card);
    await app.showsPart('who decided', 'Decided by', within: card);
  }, needs: () => needsApproval(TeamRequestKind.overtime));
}

const Duration _signInPatience = Duration(minutes: 30);

/// Days of one leave type.
typedef _Balance = ({num pending, num used, num remaining});

class _Leave {
  const _Leave({
    required this.type,
    required this.day,
    required this.before,
    required this.request,
  });

  final Json type;
  final DateTime day;
  final _Balance before;
  final Json request;
}

class _Forgotten {
  _Forgotten(Json record, this.checkOut)
    : id = '${record['id']}',
      date = DateTime.parse('${record['attendanceDate']}'),
      checkIn = record['checkInAt'],
      oldCheckOut = record['checkOutAt'],
      oldWorkedMinutes = (record['workedMinutes'] as num?) ?? 0;

  final String id;
  final DateTime date;
  final Object? checkIn;
  final Object? oldCheckOut;
  final num oldWorkedMinutes;

  /// What the employee asks for, in the time of the phone.
  final DateTime checkOut;
  late final Json request;
}

void _needsEmployee(String? employeeCode) {
  if (employeeCode == null) {
    fail('Not run: MOB-RW-01 did not start. Run the whole file.');
  }
}

void _needsRequests(List<Object?> sent) {
  if (sent.every((Object? s) => s == null)) {
    fail('Not run: nothing was asked for (see MOB-RW-01 to 03).');
  }
}

Future<void> _expectEmployee(E2eApp app, String? employeeCode) async {
  final Json me = await app.getObject(ApiEndpoints.myProfile);
  if (me['employeeId'] != employeeCode) {
    fail('Sign in as the employee who asked in MOB-RW-01.');
  }
}

Future<_Balance> _balance(E2eApp app, Object? typeId) async {
  final Json b = (await app.getList(
    ApiEndpoints.leaveBalances,
    <String, dynamic>{'year': DateTime.now().year},
  )).firstWhere((Json b) => b['leaveTypeId'] == typeId);
  return (
    pending: b['pendingDays'] as num,
    used: b['usedDays'] as num,
    remaining: b['remainingDays'] as num,
  );
}

Future<Json> _record(E2eApp app, String id) =>
    app.getObject(ApiEndpoints.attendanceById(id));

/// A past day of this month with a check-in and no check-out: the end of the
/// shift is asked for. Without one, a complete day whose check-out was a minute
/// later, the smallest change that shows the same thing.
Future<_Forgotten?> _forgottenDay(E2eApp app, Set<String> taken) async {
  final DateTime now = DateTime.now();
  final List<Json> days = <Json>[
    for (final Json day in await app.getAll(
      ApiEndpoints.attendanceHistory,
      <String, dynamic>{
        'fromDate': dateText(DateTime(now.year, now.month)),
        'toDate': dateText(now),
      },
    ))
      if (day['checkInAt'] != null &&
          '${day['attendanceDate']}' != dateText(now) &&
          !taken.contains('${day['attendanceDate']}'))
        day,
  ];
  DateTime local(Object? instant) => DateTime.parse('$instant').toLocal();

  for (final Json day in days) {
    if (day['checkOutAt'] == null && day['shiftEndAt'] != null) {
      final DateTime end = local(day['shiftEndAt']);
      if (end.isAfter(local(day['checkInAt']))) {
        return _Forgotten(day, end);
      }
    }
  }
  for (final Json day in days) {
    if (day['checkOutAt'] != null) {
      final DateTime out = local(day['checkOutAt']);
      final DateTime later = DateTime(
        out.year,
        out.month,
        out.day,
        out.hour,
        out.minute + 1,
      );
      if (later.day == local(day['checkInAt']).day) {
        debugPrint('E2E: no missing check-out: a complete day moves a minute.');
        return _Forgotten(day, later);
      }
    }
  }
  return null;
}

DateTime _mondayOf(DateTime day) =>
    DateTime(day.year, day.month, day.day - (day.weekday - 1));

/// Rejects the corrections and overtime that an earlier, broken run left
/// waiting, except the ones in [keep]. Leave was withdrawn by the employee.
Future<void> _rejectLeftovers(
  E2eApp app,
  String employeeCode,
  Set<Object?> keep,
) async {
  for (final TeamRequestKind kind in <TeamRequestKind>[
    TeamRequestKind.adjustment,
    TeamRequestKind.overtime,
  ]) {
    for (final Json r in await waitingFor(app, kind)) {
      if (r['employeeCode'] == employeeCode &&
          isTest(r) &&
          !keep.contains(r['id'])) {
        final int status = await app.send(
          'POST',
          ApiEndpoints.teamDecision(
            kind.wire,
            (r['id'] as num).toInt(),
            'reject',
          ),
          <String, dynamic>{
            'rowVersion': r['rowVersion'],
            'remarks': 'TST- left by an earlier run',
          },
        );
        expect(status, 204, reason: 'An old TST- ${kind.wire} is still there.');
      }
    }
  }
}

/// The manager sees the approved day in the leave of the team.
Future<void> _expectInTeamLeave(
  E2eApp app,
  DateTime day,
  String employeeCode,
) async {
  final Json entry =
      (await app.getList(ApiEndpoints.teamLeave, <String, dynamic>{
        'from': dateText(day),
        'to': dateText(day),
      })).singleWhere(
        (Json l) =>
            l['employeeCode'] == employeeCode && l['status'] == 'Approved',
      );
  await app.goHome();
  await app.openService('Team leave');
  if (day.month != DateTime.now().month) {
    await app.tap('the next month', find.byIcon(Icons.chevron_right_rounded));
  }
  // Only the approved ones: an earlier run may have left the same day cancelled.
  await app.tap(
    'the approved filter',
    find.textContaining(RegExp(r'^Approved [1-9]')),
  );
  await app.reveal(
    'the approved day',
    find.ancestor(
      of: find.textContaining(DateFormatter.dayMonthYear(day)),
      matching: find.ancestor(
        of: find.text('${entry['employeeName']}'),
        matching: find.byType(AppCard),
      ),
    ),
  );
}
