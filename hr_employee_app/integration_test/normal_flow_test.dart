import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/features/grievance/presentation/widgets/grievance_tile.dart';
import 'package:hr_employee_app/features/leave/presentation/widgets/leave_request_tile.dart';
import 'package:hr_employee_app/features/notifications/presentation/widgets/notification_tile.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'support/e2e_app.dart';

/// Normal-flow tests that WRITE: an employee's everyday work in the app, on an
/// Android emulator against the mobile API and the local `HR` database.
///
/// Back up the database first, then run with
/// `--dart-define=HRMS_E2E_ALLOW_WRITES=1`. Without it every test fails before
/// it sends anything. What a test makes is marked `TST-` and the run id; what
/// stays behind is written in "End-to-end tests on the emulator" in
/// `README.md`.
///
/// A test whose data is missing (a day off, nothing unread) is reported as
/// skipped with its reason, never as passed.
void main() {
  prepareBinding();

  final String run = 'TST-${DateFormat('MMddHHmmss').format(DateTime.now())}';

  void journey(String name, Future<void> Function(E2eApp app) body) {
    testWidgets(name, (WidgetTester tester) async {
      final E2eApp app = await E2eApp.open(tester, allowWrites: true);
      await body(app);
      await app.close();
    }, timeout: const Timeout(Duration(minutes: 12)));
  }

  journey('MOB-NF-01 check in and check out', (app) async {
    Future<Json?> today() async {
      final Object? data = await app.get(ApiEndpoints.attendanceToday);
      return data == null ? null : asJson(data);
    }

    final Json? before = await today();
    if (const <String>[
      'WeeklyOff',
      'Holiday',
      'OnLeave',
    ].contains(before?['status'])) {
      await app.waitFor('the day off button', find.text('Day off'));
      expect(find.byIcon(Icons.fingerprint_rounded), findsNothing);
      markTestSkipped('No attendance is needed today: punching not tested.');
      return;
    }
    if (before?['checkOutAt'] != null) {
      await app.waitFor('the finished day', find.text('Done'));
      markTestSkipped('Today is complete already: punching not tested.');
      return;
    }

    final Finder button = find.byIcon(Icons.fingerprint_rounded);
    if (before?['checkInAt'] == null) {
      await app.tap('Check in', button);
      await app.waitForMessage('Checked in.');
      expect((await today())?['checkInAt'], isNotNull);
    }
    expect(
      await app.send(
        'POST',
        ApiEndpoints.attendanceCheckIn,
        <String, dynamic>{},
      ),
      409,
      reason: 'A second check-in is refused.',
    );

    await app.tap('Check out', button);
    await app.waitForMessage('Checked out.');
    await app.waitFor('the finished day', find.text('Done'));
    final Json after = (await today())!;
    expect(after['checkOutAt'], isNotNull);
    expect(after['workedMinutes'], isNotNull);
  });

  journey('MOB-NF-02 leave: apply, overlap refused, withdraw', (app) async {
    final int year = DateTime.now().year;
    final Json type = (await app.getList(ApiEndpoints.leaveTypes))
        .firstWhere((Json t) => t['code'] == 'CL');
    Future<List<num>> balance() async {
      final Json b = (await app.getList(
        ApiEndpoints.leaveBalances,
        <String, dynamic>{'year': year},
      )).firstWhere((Json b) => b['leaveTypeId'] == type['id']);
      return <num>[b['pendingDays'] as num, b['remainingDays'] as num];
    }

    // Requests an earlier, broken run of this test left waiting.
    for (final Json r in await app.getAll(ApiEndpoints.leaveRequests)) {
      if (r['status'] == 'Pending' && '${r['reason']}'.startsWith('TST-')) {
        final int status = await app.send(
          'POST',
          ApiEndpoints.cancelLeaveRequest('${r['id']}'),
        );
        expect(status, 200, reason: 'An old TST- request was not withdrawn.');
      }
    }
    final List<Json> earlier = await app.getAll(ApiEndpoints.leaveRequests);
    final DateTime? day = await _freeWorkingDay(app, earlier);
    if (day == null) {
      markTestSkipped('No free working day is left this year.');
      return;
    }
    final [num pending, num remaining] = await balance();
    final String reason = '$run family matter';

    Future<void> apply() async {
      await app.goHome();
      await app.tapText('Apply leave');
      await app.tapText('Select a leave type');
      await app.tap('casual leave', find.text('${type['name']}'));
      await app.pickDate('the start date', find.text('Select date'), day);
      await app.typeAt(
        'the reason',
        find.byWidgetPredicate(
          (Widget w) =>
              w is TextField &&
              w.decoration?.hintText ==
                  'Give your manager enough context to decide.',
        ),
        reason,
      );
      await app.tapText('Submit request');
    }

    await apply();
    await app.waitForMessage('Leave request submitted.');
    final Json sent = (await app.getAll(ApiEndpoints.leaveRequests))
        .singleWhere((Json r) => r['reason'] == reason);
    expect(sent['status'], 'Pending');
    expect(sent['totalDays'], 1);
    expect(await balance(), <num>[pending + 1, remaining - 1]);

    // The same day again: the server refuses, and nothing is stored.
    await apply();
    await app.waitForMessage('verlap');
    expect(
      await app.getAll(ApiEndpoints.leaveRequests),
      hasLength(earlier.length + 1),
    );
    await app.tap('back', find.byTooltip('Back'));

    await app.goHome();
    await app.openTab('Leave');
    await app.tapText('See all');
    await app.tap(
      'the new request',
      find.byWidgetPredicate(
        (Widget w) => w is LeaveRequestRow && w.request.id == '${sent['id']}',
      ),
    );
    await app.waitFor('the request detail', find.text(reason));
    await app.shows('the reason', reason);
    await app.tapText('Withdraw request');
    await app.waitFor('the question', find.text('Withdraw this request?'));
    await app.tapText('Withdraw');
    await app.waitForMessage('Leave request withdrawn.');
    expect(
      (await app.getObject(
        ApiEndpoints.leaveRequestById('${sent['id']}'),
      ))['status'],
      'Cancelled',
    );
    expect(await balance(), <num>[pending, remaining]);
  });

  journey('MOB-NF-03 attendance correction', (app) async {
    final List<Json> earlier = await app.getAll(
      ApiEndpoints.attendanceAdjustments,
    );
    final DateTime? day = await _workedDay(app, taken: _dates(earlier));
    if (day == null) {
      markTestSkipped('No worked day of this month is free for a correction.');
      return;
    }
    await _askTwice(
      app,
      day: day,
      path: ApiEndpoints.attendanceAdjustments,
      reason: '$run forgot to punch',
      open: 'New attendance request',
      from: ('Correct check-in', const TimeOfDay(hour: 9, minute: 0)),
      to: ('Correct check-out', const TimeOfDay(hour: 18, minute: 0)),
      fields: ('requestedCheckIn', 'requestedCheckOut'),
      before: earlier.length,
    );
  });

  journey('MOB-NF-04 overtime request', (app) async {
    final List<Json> earlier = await app.getAll(ApiEndpoints.overtime);
    final DateTime? day = await _workedDay(app, taken: _dates(earlier));
    if (day == null) {
      markTestSkipped('No worked day of this month is free for overtime.');
      return;
    }
    await _askTwice(
      app,
      day: day,
      path: ApiEndpoints.overtime,
      reason: '$run month end',
      open: 'Request overtime',
      from: ('Start time', const TimeOfDay(hour: 20, minute: 0)),
      to: ('End time', const TimeOfDay(hour: 21, minute: 0)),
      fields: ('startTime', 'endTime'),
      before: earlier.length,
    );
  });

  journey('MOB-NF-05 opening a notification marks it read', (app) async {
    Future<int> unread() async =>
        (asJson(await app.get(ApiEndpoints.unreadNotificationCount))['count']
                as num)
            .toInt();
    final Json page = await app.getObject(
      ApiEndpoints.notifications,
      <String, dynamic>{'pageNumber': 1, 'pageSize': 20},
    );
    final Json? first = asRows(page['items'])
        .where((Json n) => n['isRead'] != true)
        .firstOrNull;
    if (first == null) {
      markTestSkipped('Every notification is read already.');
      return;
    }
    final int before = await unread();

    await app.tap(
      'the notification bell',
      find.byIcon(Icons.notifications_none_rounded),
    );
    await app.tap(
      'an unread notification',
      find.byWidgetPredicate(
        (Widget w) =>
            w is NotificationTile && w.notification.id == '${first['id']}',
      ),
    );
    await app.waitFor('the notification', find.text('Notification'));
    await app.shows('its title', '${first['title']}');
    await app.settle();
    expect(await unread(), before - 1);
  });

  journey('MOB-NF-06 contact details changed and put back', (app) async {
    final Json me = await app.getObject(ApiEndpoints.myProfile);
    final Json? contact = me['emergencyContact'] == null
        ? null
        : asJson(me['emergencyContact']);
    if (contact == null || me['mobileNumber'] == null) {
      markTestSkipped('The profile has no contact details to put back.');
      return;
    }

    Future<void> change(String mobile, String name, String phone) async {
      await app.goHome();
      await app.openTab('Profile');
      await app.tap('edit', find.byTooltip('Edit my details'));
      await app.waitFor('the form', find.text('Edit profile'));
      await app.typeInto('Mobile number', mobile);
      await app.typeInto('Full name', name);
      await app.typeInto('Mobile', phone);
      await app.tapText('Save changes');
      await app.waitForMessage('Profile updated.');
    }

    // Whatever happens below, the employee's own details come back.
    bool isRestored = false;
    try {
      await change('09 555 010 101', '$run Contact', '09 555 010 102');
      final Json changed = await app.getObject(ApiEndpoints.myProfile);
      final Json newContact = asJson(changed['emergencyContact']);
      expect(changed['mobileNumber'], '09 555 010 101');
      expect(newContact['name'], '$run Contact');
      expect(newContact['mobileNumber'], '09 555 010 102');
      _same(changed['address'], me['address'], 'the home address');
      _same(
        newContact['relationship'],
        contact['relationship'],
        'the relationship',
      );

      await change(
        '${me['mobileNumber']}',
        '${contact['name']}',
        '${contact['mobileNumber']}',
      );
      final Json restored = await app.getObject(ApiEndpoints.myProfile);
      for (final String field in <String>['mobileNumber', 'address']) {
        _same(restored[field], me[field], field);
      }
      final Json oldContact = asJson(restored['emergencyContact']);
      for (final String field in <String>[
        'name',
        'relationship',
        'mobileNumber',
      ]) {
        _same(oldContact[field], contact[field], 'emergency contact $field');
      }
      isRestored = true;
    } finally {
      if (!isRestored) {
        final int first = await app.send(
          'PUT',
          ApiEndpoints.myContact,
          <String, dynamic>{
            'mobileNumber': me['mobileNumber'],
            'address': me['address'],
          },
        );
        final int second = await app.send(
          'PUT',
          ApiEndpoints.myEmergencyContact,
          contact,
        );
        debugPrint('E2E: contact details put back: $first, $second');
      }
    }
  });

  journey('MOB-NF-07 grievance draft: save, edit, delete', (app) async {
    // Drafts an earlier, broken run of this test left behind.
    for (final Json g in await _grievances(app)) {
      if (g['status'] == 'Draft' && '${g['subject']}'.startsWith('TST-')) {
        final String path = ApiEndpoints.myGrievanceById(
          (g['id'] as num).toInt(),
        );
        final Json old = await app.getObject(path);
        final int status = await app.send('DELETE', path, <String, dynamic>{
          'rowVersion': old['rowVersion'],
        });
        expect(status, 204, reason: 'An old TST- draft could not be deleted.');
      }
    }
    final int before = (await _grievances(app)).length;
    final String subject = '$run draft';
    await _draft(app, subject);
    await app.tap('save', _key('grievance-save-draft'));
    await app.waitForMessage('Draft saved.');
    final Json draft = (await _grievances(app))
        .singleWhere((Json g) => g['subject'] == subject);
    expect(draft['status'], 'Draft');

    await _openGrievance(app, draft['id']);
    await app.tap('edit', find.byTooltip('Edit draft'));
    await app.typeAt(
      'the subject',
      _key('grievance-subject-field'),
      '$subject edited',
    );
    await app.tap('save', _key('grievance-save-draft'));
    await app.waitForMessage('Draft saved.');
    expect(
      (await app.getObject(
        ApiEndpoints.myGrievanceById((draft['id'] as num).toInt()),
      ))['subject'],
      '$subject edited',
    );

    await _openGrievance(app, draft['id']);
    await app.tap('delete', find.byTooltip('Delete draft'));
    await app.waitFor('the question', find.text('Delete this draft?'));
    await app.tap(
      'the confirmation',
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.text('Delete draft'),
      ),
    );
    await app.waitForMessage('Draft deleted.');
    expect(await _grievances(app), hasLength(before));
  });

  journey('MOB-NF-08 grievance submitted with a message', (app) async {
    final String subject = '$run submitted';
    await _draft(app, subject);
    await app.tap('submit', _key('grievance-submit'));
    await app.waitFor('the declaration', find.text('Submit this grievance?'));
    await app.tap('the declaration', _key('grievance-declaration-checkbox'));
    await app.tap('submit', _key('grievance-declaration-submit'));
    await app.waitForMessage('submitted.');

    final Json sent = (await _grievances(app))
        .singleWhere((Json g) => g['subject'] == subject);
    expect(sent['status'], 'Submitted');
    await app.shows('the case number', '${sent['caseNo']}');

    final String message = '$run one more detail';
    await app.typeAt('the message', _key('grievance-reply-field'), message);
    await app.tapText('Send');
    await app.waitForMessage('Message sent.');
    await app.shows('the message in the thread', message);

    // A submitted case is HR's: it can no longer be deleted.
    final int id = (sent['id'] as num).toInt();
    final Json detail = await app.getObject(ApiEndpoints.myGrievanceById(id));
    expect(
      await app.send(
        'DELETE',
        ApiEndpoints.myGrievanceById(id),
        <String, dynamic>{'rowVersion': detail['rowVersion']},
      ),
      409,
    );
  });
}

// --- Steps shared by the tests --------------------------------------------

Finder _key(String key) => find.byKey(ValueKey<String>(key));

/// Compares without printing: the value may be personal.
void _same(Object? actual, Object? expected, String what) {
  if (actual != expected) {
    fail('Not the same as before: $what.');
  }
}

String _date(DateTime day) => DateFormat('yyyy-MM-dd').format(day);

Set<String> _dates(List<Json> rows) => <String>{
  for (final Json row in rows) '${row['date']}',
};

/// The first working day after today, this year, without leave on it.
Future<DateTime?> _freeWorkingDay(E2eApp app, List<Json> requests) async {
  final DateTime now = DateTime.now();
  for (int week = 0; week < 6; week++) {
    final DateTime monday = DateTime(
      now.year,
      now.month,
      now.day - (now.weekday - 1) + week * 7,
    );
    final Json schedule = await app.getObject(
      ApiEndpoints.schedule,
      <String, dynamic>{'weekStart': _date(monday)},
    );
    for (final Json row in asRows(schedule['days'])) {
      final DateTime day = DateTime.parse('${row['date']}');
      final bool isTaken = requests.any(
        (Json r) =>
            const <String>['Pending', 'Approved'].contains(r['status']) &&
            !day.isBefore(DateTime.parse('${r['startDate']}')) &&
            !day.isAfter(DateTime.parse('${r['endDate']}')),
      );
      if (row['kind'] == 'Shift' &&
          day.isAfter(now) &&
          day.year == now.year &&
          !isTaken) {
        return day;
      }
    }
  }
  return null;
}

/// A day of this month the employee came to work, not in [taken].
Future<DateTime?> _workedDay(E2eApp app, {required Set<String> taken}) async {
  final DateTime now = DateTime.now();
  final List<Json> days = await app.getAll(
    ApiEndpoints.attendanceHistory,
    <String, dynamic>{
      'fromDate': _date(DateTime(now.year, now.month)),
      'toDate': _date(now),
    },
  );
  for (final Json day in days) {
    final String date = '${day['attendanceDate']}';
    if (day['status'] == 'Present' &&
        day['checkOutAt'] != null &&
        date != _date(now) &&
        !taken.contains(date)) {
      return DateTime.parse(date);
    }
  }
  return null;
}

/// Asks for a correction or overtime, then for the same day again, which the
/// server refuses.
Future<void> _askTwice(
  E2eApp app, {
  required DateTime day,
  required String path,
  required String reason,
  required String open,
  required (String, TimeOfDay) from,
  required (String, TimeOfDay) to,
  required (String, String) fields,
  required int before,
}) async {
  Future<void> ask() async {
    await app.tap('the new request button', find.byType(FloatingActionButton));
    await app.waitFor('the form', _key('request-reason'));
    await app.pickDate('the date', find.text('Date'), day);
    await app.pickTime(from.$1, find.text(from.$1), from.$2);
    await app.pickTime(to.$1, find.text(to.$1), to.$2);
    await app.typeAt('the reason', _key('request-reason'), reason);
    await app.tapText('Submit');
  }

  await app.openService('Requests');
  if (open == 'Request overtime') {
    await app.tapText('Overtime');
  }
  await app.waitFor('the button "$open"', find.text(open));

  await ask();
  await app.waitForMessage('Request sent.');
  final Json sent = (await app.getAll(path))
      .singleWhere((Json r) => r['reason'] == reason);
  expect(sent['status'], 'Pending');
  expect(sent['date'], _date(day));
  String wire(TimeOfDay t) =>
      '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
  expect('${sent[fields.$1]}', startsWith(wire(from.$2)));
  expect('${sent[fields.$2]}', startsWith(wire(to.$2)));
  await app.shows('the new request', reason);

  await ask();
  await app.waitFor(
    'the refusal of a second request',
    find.textContaining('already'),
  );
  expect(await app.getAll(path), hasLength(before + 1));

  // The app has no delete. The server lets only some roles do it.
  final int status = await app.send(
    'DELETE',
    '$path/${sent['id']}',
    <String, dynamic>{'rowVersion': sent['rowVersion']},
  );
  debugPrint(
    status == 204
        ? 'E2E: $path cleaned up'
        : 'E2E: $path stays Pending, delete answered $status',
  );
  expect(status, anyOf(204, 403));
}

Future<List<Json>> _grievances(E2eApp app) async => asRows(
  (await app.getObject(ApiEndpoints.myGrievances, <String, dynamic>{
    'pageIndex': 0,
    'pageSize': 100,
  }))['items'],
);

/// Fills the form of a new grievance under its own name.
Future<void> _draft(E2eApp app, String subject) async {
  final Json options = await app.getObject(ApiEndpoints.grievanceOptions);
  final Json category = asRows(options['categories'])
      .firstWhere((Json c) => c['allowsAnonymous'] == true);
  await app.goHome();
  await app.openService('Grievances');
  await app.tapText('New grievance');
  await app.tap('the category', _key('grievance-category-field'));
  await app.waitFor('the categories', find.text('Choose a category'));
  await app.tap('a category', find.text('${category['name']}'));
  await app.typeAt('the subject', _key('grievance-subject-field'), subject);
  await app.typeAt(
    'the description',
    _key('grievance-description-field'),
    'Test data of an automated run. Nothing happened and nobody is involved.',
  );
}

Future<void> _openGrievance(E2eApp app, Object? id) async {
  await app.goHome();
  await app.openService('Grievances');
  await app.tap(
    'the grievance',
    find.byWidgetPredicate(
      (Widget w) => w is GrievanceTile && '${w.grievance.id}' == '$id',
    ),
  );
}
