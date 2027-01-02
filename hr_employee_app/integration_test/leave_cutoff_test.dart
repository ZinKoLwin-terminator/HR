import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:package_info_plus/package_info_plus.dart';

import 'support/e2e_app.dart';
import 'support/request_days.dart';
import 'support/request_forms.dart';

/// The apply cutoff of a leave type on the phone: too late is refused with the
/// deadline, and a change by HR counts at once.
///
/// Start it with `tool/run-cutoff-test.sh` only, which makes a fictional
/// employee and leave type in the throwaway database `HR_IntegrationTests`, and
/// removes everything again. The local `HR` database and the app installed on
/// the emulator stay as they are ("End-to-end tests on the emulator" in
/// `README.md`).
const String _employee = String.fromEnvironment('CUTOFF_EMPLOYEE');
const String _password = String.fromEnvironment('CUTOFF_EMPLOYEE_PASSWORD');

/// The next working day and the last one. The shift starts at 09:00.
const String _coming = String.fromEnvironment('CUTOFF_COMING');
const String _past = String.fromEnvironment('CUTOFF_PAST');

/// The colour of the leave type once HR has changed its cutoff.
const String _changedColor = String.fromEnvironment('CUTOFF_CHANGED_COLOR');

void main() {
  prepareBinding();

  testWidgets('MOB-CO-01 leave is refused after the apply cutoff', (
    WidgetTester tester,
  ) async {
    if (_employee.isEmpty || _coming.isEmpty || _past.isEmpty) {
      fail('Start this test with tool/run-cutoff-test.sh.');
    }
    // Before the app opens: with the ordinary name this would be somebody's
    // own session.
    final PackageInfo package = await PackageInfo.fromPlatform();
    if (!package.packageName.endsWith('.leavertest')) {
      fail('This build replaced the ordinary app. Its session is untouched.');
    }

    final DateTime coming = DateTime.parse(_coming);
    final DateTime past = DateTime.parse(_past);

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

    final E2eApp app = await E2eApp.open(
      tester,
      needsSignIn: false,
      allowWrites: true,
    );
    expect(app.isAtLogin, isTrue, reason: 'A session was already saved.');
    await app.typeInto('Employee ID, phone or email', _employee);
    await app.typeInto('Password', _password);
    await app.tapText('Sign in');
    await app.waitFor('the dashboard', find.text('Leave left'));

    Future<Json> leaveType() async =>
        (await app.getList(ApiEndpoints.leaveTypes)).single;
    final Json type = await leaveType();

    /// The app names the deadline: 09:00, when the shift of [day] starts.
    Future<void> refusedBefore(DateTime day) => app.waitForMessage(
      '${type['name']} must be requested before 09:00 on '
      '${DateFormat('dd/MM/yyyy').format(day)}.',
    );

    /// The form itself names the deadline, before anything is sent.
    Future<void> hint(DateTime day, {required bool late}) => app.waitFor(
      'the deadline on the form',
      find.text(
        translate(
          AppLanguage.english,
          late
              ? 'Too late to apply: the deadline was {0}, {1}.'
              : 'Apply before {0}, {1}.',
          <Object>[DateFormatter.weekdayDayMonth(day), '9:00 AM'],
        ),
      ),
    );

    // --- Seven days ahead is the rule: the next working day is too late. ---
    const String reason = 'TST- cutoff coming day';
    await fillLeaveForm(app, type: type, day: coming, reason: reason);
    await hint(DateTime(coming.year, coming.month, coming.day - 7), late: true);
    await app.tapText('Submit request');
    await refusedBefore(DateTime(coming.year, coming.month, coming.day - 7));
    await mark('too-late');
    expect(await app.getAll(ApiEndpoints.leaveRequests), isEmpty);

    // --- HR sets "until the shift starts" now; the form is still open and
    // filled in, and the same request is in time. ---
    final Stopwatch clock = Stopwatch()..start();
    while ('${(await leaveType())['colorHex']}'.toLowerCase() !=
        _changedColor) {
      if (clock.elapsed > const Duration(seconds: 60)) {
        fail('Waited 60s for HR to change the cutoff.');
      }
      await hold(1);
    }
    await app.waitUntil(
      'the message to go',
      () => find.byType(SnackBar).evaluate().isEmpty,
    );
    expect(find.text(reason), findsOneWidget, reason: 'The form was emptied.');
    await app.tapText('Submit request');
    await app.waitForMessage('Leave request submitted.');
    await mark('accepted');

    // --- Later leave is in time, which the form says in both languages. ---
    final DateTime later = DateTime(coming.year, coming.month, coming.day + 7);
    await fillLeaveForm(app, type: type, day: later, reason: 'TST- not sent');
    await hint(later, late: false);
    await mark('in-time');
    await app.useLanguage(AppLanguage.myanmar);
    await app.waitFor(
      'the Burmese hint',
      find.textContaining('မတိုင်မီ တင်ရပါမည်'),
    );
    await mark('in-time-my');
    await app.useLanguage(AppLanguage.english);

    // --- A working day whose shift has started is refused. ---
    await fillLeaveForm(
      app,
      type: type,
      day: past,
      reason: 'TST- cutoff past day',
    );
    await hint(past, late: true);
    await app.tapText('Submit request');
    await refusedBefore(past);
    await mark('past-day');

    // Only the accepted request is there; a refused one leaves no draft.
    final Json left = (await app.getAll(ApiEndpoints.leaveRequests)).single;
    expect(left['startDate'], dateText(coming));
    expect(left['status'], 'Pending');
    await app.signOut();
    await app.close();
  }, timeout: const Timeout(Duration(minutes: 5)));
}
