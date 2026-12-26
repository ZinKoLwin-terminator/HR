import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/features/announcements/presentation/announcements_screen.dart';
import 'package:hr_employee_app/features/attendance/presentation/widgets/attendance_history_tile.dart';
import 'package:hr_employee_app/features/leave/presentation/widgets/leave_request_tile.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'support/e2e_app.dart';

/// Read-only end-to-end tests: the app on an Android emulator, against the
/// mobile API on this PC. Every screen is compared with what the server
/// answers when asked directly.
///
/// The app sends no write. The server itself records the first time a payslip
/// is opened (`pay.PayslipView`), which MOB-RO-06 does. Lists whose rows record a "read" when opened
/// (notifications, announcements, grievances) are checked without opening a
/// row, and a guard refuses any other write.
///
/// See "End-to-end tests on the emulator" in `README.md` for how to run them.
void main() {
  prepareBinding();

  /// One test: the app from its start to the end of [body].
  void journey(String name, Future<void> Function(E2eApp app) body) {
    testWidgets(name, (WidgetTester tester) async {
      final E2eApp app = await E2eApp.open(tester);
      await body(app);
      await app.close();
    }, timeout: const Timeout(Duration(minutes: 12)));
  }

  journey('MOB-RO-01 dashboard shows the signed-in employee', (app) async {
    final Json summary = await app.getObject(ApiEndpoints.dashboardSummary);

    await app.shows(
      'employee name',
      '${asJson(summary['profile'])['fullName']}',
    );
    await app.shows('today status', _todayLine(summary['todayAttendance']));

    final int unread = (summary['unreadNotificationCount'] as num).toInt();
    if (unread > 0) {
      await app.shows('unread badge', unread > 99 ? '99+' : '$unread');
    }
    final num left = _sum(
      _headline(asRows(summary['leaveBalances'])),
      'remainingDays',
    );
    await app.reveal(
      'days of leave left',
      find.text('${_days(left)}  days', findRichText: true),
    );
  });

  journey('MOB-RO-02 attendance summary matches the month', (app) async {
    await app.openTab('Attendance');
    await app.waitFor('the history heading', find.text('History'));

    final DateTime now = DateTime.now();
    await _expectMonth(app, DateTime(now.year, now.month));

    await app.tap('the month before', find.byTooltip('Previous month'));
    await _expectMonth(app, DateTime(now.year, now.month - 1));

    await app.tap('the month after', find.byTooltip('Next month'));
    await _expectMonth(app, DateTime(now.year, now.month));
  });

  journey('MOB-RO-03 attendance history and one day', (app) async {
    await app.openTab('Attendance');
    await app.waitFor('the history heading', find.text('History'));

    // A month with days in it: this one, or the one before.
    final DateTime now = DateTime.now();
    DateTime month = DateTime(now.year, now.month);
    List<Json> days = await _historyOf(app, month);
    if (days.isEmpty) {
      month = DateTime(now.year, now.month - 1);
      days = await _historyOf(app, month);
      await app.tap('the month before', find.byTooltip('Previous month'));
    }
    if (days.isEmpty) {
      await app.shows('empty month', 'No attendance this month');
      return;
    }

    for (final Json day in days.take(5)) {
      final Finder tile = _dayTile(day['id']);
      await app.reveal('a day of the history', tile);
      final DateTime date = DateTime.parse('${day['attendanceDate']}');
      await app.shows('day number', '${date.day}', within: tile);
      await app.shows('day status', _status(day['status']), within: tile);
      if (day['checkInAt'] != null) {
        await app.showsPart('check-in', _time(day['checkInAt']), within: tile);
      }
      if (day['checkOutAt'] != null) {
        await app.showsPart(
          'check-out',
          _time(day['checkOutAt']),
          within: tile,
        );
      }
    }

    // The last one checked is on the screen: open it.
    final Json opened = days.take(5).last;
    final Json detail = await app.getObject(
      ApiEndpoints.attendanceById('${opened['id']}'),
    );
    await app.tap('a day of the history', _dayTile(opened['id']));
    await app.waitFor('the day detail', find.byTooltip('Back'));
    await app.reveal('worked time', find.textContaining('Worked'));
    await app.shows('status of the day', _status(detail['status']));
  });

  journey('MOB-RO-04 leave balances', (app) async {
    final List<Json> balances = await app.getList(
      ApiEndpoints.leaveBalances,
      <String, dynamic>{'year': DateTime.now().year},
    );
    await app.openTab('Leave');
    await app.waitFor('the balances', find.text('days left'));

    final List<Json> headline = _headline(balances);
    await app.shows('days left', _days(_sum(headline, 'remainingDays')));
    await app.shows('entitled days', _days(_sum(headline, 'entitledDays')));
    await app.shows('used days', _days(_sum(headline, 'usedDays')));
    await app.shows('pending days', _days(_sum(headline, 'pendingDays')));
  });

  journey('MOB-RO-05 leave requests and one request', (app) async {
    final int year = DateTime.now().year;
    final List<Json> requests =
        <Json>[
          for (final Json r in await app.getAll(ApiEndpoints.leaveRequests))
            if (DateTime.parse('${r['startDate']}').year == year) r,
        ]..sort(
          (Json a, Json b) =>
              '${b['startDate']}'.compareTo('${a['startDate']}'),
        );

    await app.openTab('Leave');
    await app.tapText('See all');
    await app.waitFor('the requests page', find.text('My requests'));
    final int count = requests.length;
    await app.waitFor(
      'the number of requests',
      find.text('$count ${count == 1 ? 'request' : 'requests'} this year'),
    );
    if (requests.isEmpty) {
      await app.shows('empty list', 'No leave requests yet');
      return;
    }

    for (final Json request in requests.take(5)) {
      final Finder row = _leaveRow(request['id']);
      await app.reveal('a leave request', row);
      await app.shows('request status', '${request['status']}', within: row);
      await app.showsPart(
        'leave type',
        '${request['leaveTypeName']}'.split(' ').first,
        within: row,
      );
    }
    await app.tap('a leave request', _leaveRow(requests.take(5).last['id']));
    await app.waitFor('the request detail', find.text('Leave request'));
    await app.reveal(
      'request status',
      find.textContaining('${requests.take(5).last['status']}'),
    );
  });

  journey('MOB-RO-06 payslip list and detail', (app) async {
    final List<Json> payslips = await app.getAll(ApiEndpoints.payslips)
      ..sort((Json a, Json b) => _period(b).compareTo(_period(a)));

    await app.openService('Payslip');
    await app.waitFor('the payslips page', find.text('Payslips'));
    if (payslips.isEmpty) {
      await app.waitFor('the empty list', find.text('No payslips yet'));
      return;
    }

    final Json latest = payslips.first;
    await app.waitFor('the latest payslip', find.textContaining('LATEST · '));
    await app.shows(
      'latest period',
      'LATEST · ${_periodLabel(latest).toUpperCase()}',
    );
    final Finder net = find.text(_money(latest['netPay'], latest));
    if (net.evaluate().isNotEmpty) {
      fail('The net pay is readable before "Show amounts".');
    }
    await app.tap('Show amounts', find.byTooltip('Show amounts'));
    await app.reveal('net pay', net);

    // Every other payslip of the same year is listed below it.
    for (final Json payslip
        in payslips
            .skip(1)
            .where((Json p) => p['year'] == latest['year'])
            .take(4)) {
      await app.shows('an earlier period', _periodLabel(payslip));
    }

    await app.goHome();
    await app.openService('Payslip');
    await app.tapText('View payslip');
    final Json detail = await app.getObject(
      ApiEndpoints.payslipById('${latest['id']}'),
    );
    await app.waitFor('the payslip detail', find.text('Net pay'));
    await app.shows('net pay of the detail', _money(detail['netPay'], detail));
    for (final String part in <String>['earnings', 'deductions']) {
      for (final Json line in asRows(detail[part])) {
        await app.shows('a line of the $part', '${line['label']}');
      }
    }
  });

  journey('MOB-RO-07 announcements list', (app) async {
    final List<Json> rows = await app.getAll(ApiEndpoints.announcements);
    await app.openService('Announcements');
    await app.waitFor('the page', find.byType(AnnouncementsScreen));
    await _expectTexts(app, rows, 'title', empty: 'No announcements');
  });

  journey('MOB-RO-08 notifications list', (app) async {
    final Json page = await app.getObject(
      ApiEndpoints.notifications,
      <String, dynamic>{'pageNumber': 1, 'pageSize': 20},
    );
    final List<Json> rows = asRows(page['items']);
    // Unread ones come first on the screen.
    final List<Json> ordered = <Json>[
      ...rows.where((Json n) => n['isRead'] != true),
      ...rows.where((Json n) => n['isRead'] == true),
    ];
    await app.tap(
      'the notification bell',
      find.byIcon(Icons.notifications_none_rounded),
    );
    await app.waitFor('the page', find.text('Notifications'));
    await _expectTexts(app, ordered, 'title', empty: 'No notifications');
  });

  journey('MOB-RO-09 fines and totals', (app) async {
    final List<Json> fines = await app.getAll(ApiEndpoints.fines);
    final Json totals = await app.getObject(ApiEndpoints.fineTotals);
    await app.openService('Fines');
    await app.waitFor('the page', find.text('My fines'));
    await app.waitFor('the period filter', find.text('This month'));
    await app.tapText('All');
    if (fines.isEmpty) {
      await app.shows('empty list', 'No fines');
      return;
    }
    await app.waitFor('the totals', find.text('Waiting for approval'));
    for (final String total in <String>['pending', 'toDeduct', 'deducted']) {
      await app.shows('$total total', _money(totals[total], totals));
    }
    for (final Json fine in fines.take(5)) {
      await app.reveal('a fine', find.textContaining('${fine['typeName']}'));
    }
  });

  journey('MOB-RO-10 week schedule and holidays', (app) async {
    final DateTime now = DateTime.now();
    final DateTime monday = DateTime(
      now.year,
      now.month,
      now.day - (now.weekday - 1),
    );
    final Json week = await app.getObject(
      ApiEndpoints.schedule,
      <String, dynamic>{'weekStart': DateFormat('yyyy-MM-dd').format(monday)},
    );
    final List<Json> holidays =
        await app.getList(ApiEndpoints.holidays, <String, dynamic>{
            'year': now.year,
          })
          ..sort((Json a, Json b) => '${a['date']}'.compareTo('${b['date']}'));

    await app.openService('Schedule');
    await app.waitFor('the page', find.text('Schedule and holidays'));
    await app.waitFor('this week', find.text('This week'));
    await _expectTexts(
      app,
      asRows(week['days']),
      'label',
      take: 7,
      empty: 'No schedule for this week',
    );

    await app.tapText('Holidays');
    await app.waitFor('the year', find.text('Holidays ${now.year}'));
    await _expectTexts(
      app,
      holidays,
      'name',
      take: 40,
      empty: 'No holidays this year',
    );
  });

  journey('MOB-RO-11 profile', (app) async {
    final Json me = await app.getObject(ApiEndpoints.myProfile);
    await app.openTab('Profile');
    await app.waitFor('the profile', find.text('Employment'));
    await app.shows('name', '${me['fullName']}');
    await app.shows('employee ID', '${me['employeeId']}');

    await app.tapText('Employment');
    await app.waitFor('the employment sheet', find.text('Department'));
    await app.shows('department', _orDash(me['department']));
    await app.shows('designation', _orDash(me['designation']));
    await app.shows('reporting manager', _orDash(me['reportingManagerName']));
  });

  journey('MOB-RO-12 attendance and overtime requests', (app) async {
    final List<Json> corrections = await app.getAll(
      ApiEndpoints.attendanceAdjustments,
    );
    final List<Json> overtime = await app.getAll(ApiEndpoints.overtime);
    await app.openService('Requests');
    await app.waitFor('the request tabs', find.text('Overtime'));
    await _expectTexts(app, corrections, 'reason', empty: 'No requests yet');
    await app.tapText('Overtime');
    await _expectTexts(app, overtime, 'reason', empty: 'No requests yet');
  });

  journey('MOB-RO-13 documents', (app) async {
    final List<Json> rows = await app.getList(ApiEndpoints.myDocuments);
    await app.openService('Documents');
    await app.waitFor('the page', find.text('My documents'));
    await _expectTexts(app, rows, 'title', empty: 'No documents');
  });

  journey('MOB-RO-14 KPI scorecards', (app) async {
    final List<Json> rows = await app.getAll(ApiEndpoints.scorecards);
    await app.openService('KPIs');
    await app.waitFor('the page', find.text('My KPIs'));
    await _expectTexts(app, rows, 'periodName', empty: 'No scorecards yet');
  });

  journey('MOB-RO-15 grievances list', (app) async {
    final Json page = await app.getObject(
      ApiEndpoints.myGrievances,
      <String, dynamic>{'pageIndex': 0, 'pageSize': 20},
    );
    await app.openService('Grievances');
    await app.waitFor('the page', find.text('My grievances'));
    await _expectTexts(
      app,
      asRows(page['items']),
      'subject',
      empty: 'No grievances yet',
    );
  });
}

// --- Checks shared by the tests -------------------------------------------

/// The first rows of a list are on the page, or its empty message is.
Future<void> _expectTexts(
  E2eApp app,
  List<Json> rows,
  String field, {
  required String empty,
  int take = 5,
}) async {
  if (rows.isEmpty) {
    await app.waitFor('the empty message', find.text(empty));
    return;
  }
  await app.waitFor('the first $field', find.text('${rows.first[field]}'));
  for (final Json row in rows.take(take)) {
    await app.shows('$field of a row', '${row[field]}');
  }
}

/// The month header and the four tiles show the server's summary.
Future<void> _expectMonth(E2eApp app, DateTime month) async {
  final Json summary = await app.getObject(
    ApiEndpoints.attendanceSummary,
    <String, dynamic>{'year': month.year, 'month': month.month},
  );
  await app.waitFor(
    'the month',
    find.text(DateFormat('MMM yyyy').format(month)),
  );
  for (final (String label, String field) in const <(String, String)>[
    ('Present', 'presentDays'),
    ('Absent', 'absentDays'),
    ('Leave', 'leaveDays'),
    ('Late', 'lateArrivals'),
  ]) {
    final int days = (summary[field] as num).toInt();
    await app.waitFor(
      '$label days of the month',
      find.byWidgetPredicate(
        (Widget w) => w is Semantics && w.properties.label == '$label, $days',
      ),
    );
  }
  for (final String field in <String>[
    'totalWorkedMinutes',
    'totalOvertimeMinutes',
  ]) {
    await app.waitFor(field, find.text(_duration(summary[field])));
  }
}

Future<List<Json>> _historyOf(E2eApp app, DateTime month) {
  final DateFormat format = DateFormat('yyyy-MM-dd');
  return app.getAll(ApiEndpoints.attendanceHistory, <String, dynamic>{
    'fromDate': format.format(month),
    'toDate': format.format(DateTime(month.year, month.month + 1, 0)),
  });
}

Finder _dayTile(Object? id) => find.byWidgetPredicate(
  (Widget w) => w is AttendanceHistoryTile && w.record.id == '$id',
);

Finder _leaveRow(Object? id) => find.byWidgetPredicate(
  (Widget w) => w is LeaveRequestRow && w.request.id == '$id',
);

// --- What the screens should say, worked out from the server's answer ------
// Written out here rather than taken from the app, so that a mistake in the
// app's own formatting is caught as well.

String _todayLine(Object? today) {
  if (today == null) {
    return "You haven't checked in yet";
  }
  final Json record = asJson(today);
  // A holiday, a day off or leave needs no attendance, punched or not.
  if (!const <String>[
    'Present',
    'Absent',
    'HalfDay',
  ].contains(record['status'])) {
    return 'No attendance needed today';
  }
  if (record['checkInAt'] == null) {
    return "You haven't checked in yet";
  }
  if (record['checkOutAt'] != null) {
    return 'Day complete · see you tomorrow';
  }
  return record['isLateArrival'] == true
      ? "You're checked in · late today"
      : "You're checked in · have a good day";
}

String _status(Object? wire) => switch (wire) {
  'OnLeave' => 'On leave',
  'WeeklyOff' => 'Weekly off',
  'HalfDay' => 'Half day',
  _ => '$wire',
};

String _time(Object? utc) =>
    DateFormat('h:mm a').format(DateTime.parse('$utc').toLocal());

String _duration(Object? value) {
  final int minutes = (value! as num).toInt();
  if (minutes <= 0) {
    return '--';
  }
  return <String>[
    if (minutes >= 60) '${minutes ~/ 60}h',
    if (minutes % 60 > 0) '${minutes % 60}m',
  ].join(' ');
}

/// Annual, medical and casual leave make up the headline figure.
List<Json> _headline(List<Json> balances) => <Json>[
  for (final Json b in balances)
    if (const <String>{'AL', 'ML', 'CL'}.contains(b['code'])) b,
];

num _sum(List<Json> rows, String field) =>
    rows.fold<num>(0, (num total, Json row) => total + (row[field] as num));

String _days(num days) =>
    days % 1 == 0 ? '${days.toInt()}' : days.toStringAsFixed(1);

int _period(Json payslip) =>
    (payslip['year'] as num).toInt() * 100 + (payslip['month'] as num).toInt();

String _periodLabel(Json payslip) =>
    payslip['periodLabel'] as String? ??
    DateFormat('MMMM yyyy').format(
      DateTime(
        (payslip['year'] as num).toInt(),
        (payslip['month'] as num).toInt(),
      ),
    );

String _money(Object? amount, Json source) => source['currencyCode'] == 'MMK'
    ? 'K ${NumberFormat('#,##0').format(amount)}'
    : NumberFormat('#,##0.00').format(amount);

String _orDash(Object? value) =>
    value == null || '$value'.trim().isEmpty ? '—' : '$value';
