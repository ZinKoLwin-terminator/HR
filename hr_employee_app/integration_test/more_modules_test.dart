import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/features/app_lock/app_lock.dart';
import 'package:hr_employee_app/features/leave/presentation/widgets/leave_request_tile.dart';
import 'package:hr_employee_app/features/payslip/data/datasources/payslip_document_store.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'support/e2e_app.dart';
import 'support/one_pdf.dart';
import 'support/request_days.dart';

/// What the other suites leave out: the payslip PDF, half a day of leave with
/// a file, reading every notification at once, language and dark mode, the app
/// lock, and the two password screens. On the emulator against the local `HR`
/// database, for the employee signed in there.
///
/// **Writes** (a cancelled leave request, notifications marked read): back up
/// the database, then run with `--dart-define=HRMS_E2E_ALLOW_WRITES=1`. No
/// password is changed and no mail is sent.
void main() {
  prepareBinding();

  final String run = 'TST-${DateFormat('MMddHHmmss').format(DateTime.now())}';
  final _PayslipFiles files = _PayslipFiles();
  final _Owner owner = _Owner();

  void journey(String name, Future<void> Function(E2eApp app) body) {
    testWidgets(name, (WidgetTester tester) async {
      final E2eApp app = await E2eApp.open(
        tester,
        allowWrites: true,
        filePicker: const OnePdf(),
        payslipFiles: files,
        deviceAuth: owner,
      );
      await body(app);
      await app.close();
    }, timeout: const Timeout(Duration(minutes: 12)));
  }

  journey('MOB-MM-01 the payslip PDF is downloaded and opened', (app) async {
    final List<Json> payslips = await app.getAll(ApiEndpoints.payslips);
    if (payslips.isEmpty) {
      markTestSkipped('This employee has no payslip yet.');
      return;
    }
    await app.openService('Payslip');
    await app.tapText('View payslip');
    await app.waitFor('the payslip', find.text('Net pay'));
    await app.tapText('Download PDF');
    await app.waitUntil('the PDF to open', () => files.opened != null);

    final Uint8List pdf = files.saved[files.opened]!;
    expect(String.fromCharCodes(pdf.take(5)), '%PDF-');
    expect(pdf.length, greaterThan(1000), reason: 'The PDF is empty.');
    expect(find.byType(SnackBar), findsNothing);

    // Nobody reaches a payslip that is not theirs.
    expect(await app.send('GET', ApiEndpoints.payslipPdf('2147483647')), 404);
  });

  journey('MOB-MM-02 half a day of leave with a file', (app) async {
    final Json type = (await app.getList(ApiEndpoints.leaveTypes))
        .firstWhere((Json t) => t['code'] == 'CL');
    Future<num> remaining() async =>
        (await app.getList(ApiEndpoints.leaveBalances, <String, dynamic>{
              'year': DateTime.now().year,
            })).firstWhere(
              (Json b) => b['leaveTypeId'] == type['id'],
            )['remainingDays']
            as num;
    final DateTime? day = await freeWorkingDay(
      app,
      await app.getAll(ApiEndpoints.leaveRequests),
    );
    if (day == null) {
      markTestSkipped('No free working day is left this year.');
      return;
    }
    final num before = await remaining();
    final String reason = '$run clinic in the morning';

    await app.tapText('Apply leave');
    await app.tapText('Select a leave type');
    await app.tap('casual leave', find.text('${type['name']}'));
    await app.tapText('First half');
    await app.pickDate('the date', find.text('Select date'), day);
    // Half a day has no end date.
    expect(find.text('End date'), findsNothing);
    await app.shows('the estimate', 'About 0.5 days');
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
    // Chosen, taken away, and chosen again.
    await app.tapText('Add attachment');
    await app.shows('the file', OnePdf.name);
    await app.tap('remove', find.byTooltip('Remove ${OnePdf.name}'));
    expect(find.text(OnePdf.name), findsNothing);
    await app.tapText('Add attachment');
    await app.shows('the file', OnePdf.name);
    await app.tapText('Submit request');
    await app.waitForMessage('Leave request submitted.');

    final Json sent = (await app.getAll(ApiEndpoints.leaveRequests))
        .singleWhere((Json r) => r['reason'] == reason);
    try {
      expect(sent['totalDays'], 0.5);
      expect(await remaining(), before - 0.5);

      await app.goHome();
      await app.openTab('Leave');
      await app.tapText('See all');
      await app.tap(
        'the new request',
        find.byWidgetPredicate(
          (Widget w) => w is LeaveRequestRow && w.request.id == '${sent['id']}',
        ),
      );
      await app.waitFor('the request', find.text(reason));
      await app.shows('the file of the request', OnePdf.name);
      await app.shows('how many files', '1 file');
    } finally {
      expect(
        await app.send(
          'POST',
          ApiEndpoints.cancelLeaveRequest('${sent['id']}'),
        ),
        200,
        reason: 'The TST- request was not withdrawn.',
      );
    }
    expect(await remaining(), before);
  });

  journey('MOB-MM-03 every notification is marked read at once', (app) async {
    Future<num> unread() async =>
        (await app.getObject(ApiEndpoints.unreadNotificationCount))['count']
            as num;
    final num before = await unread();
    if (before == 0) {
      markTestSkipped('No notification is unread.');
      return;
    }
    await app.tap(
      'the notification bell',
      find.byIcon(Icons.notifications_none_rounded),
    );
    await app.waitFor('how many are unread', find.text('$before unread'));
    await app.tapText('Mark all read');
    await app.waitForMessage('All notifications marked as read.');
    await app.waitFor('the new count', find.text('All caught up'));
    expect(await unread(), 0);

    await app.tapText('Unread');
    await app.waitFor('the empty list', find.text("You're all caught up"));
  });

  journey('MOB-MM-04 Burmese and dark mode, and back', (app) async {
    Brightness brightness() =>
        Theme.of(app.tester.element(find.byType(Scaffold).last)).brightness;

    await app.openTab('Profile');
    await app.tapText('Appearance: Light');
    await app.waitFor('dark mode', find.text('Appearance: Dark'));
    await app.settle();
    expect(brightness(), Brightness.dark);
    await app.tapText('Appearance: Dark');
    await app.waitFor('light mode', find.text('Appearance: Light'));
    await app.settle();
    expect(brightness(), Brightness.light);

    await app.tapText('Language: English');
    await app.waitFor('Burmese', find.text('ဘာသာစကား: မြန်မာ'));
    await app.shows('change password', 'စကားဝှက်ပြောင်းရန်');
    await app.shows('sign out', 'ထွက်ရန်');
    await app.waitFor('the Profile tab', find.text('ကိုယ်ရေး'));
    await app.tapText('ဘာသာစကား: မြန်မာ');
    await app.waitFor('English', find.text('Language: English'));
  });

  journey('MOB-MM-05 the app lock', (app) async {
    final Finder locked = find.text('The app is locked');
    Future<void> away(Duration time) async {
      final WidgetsBinding binding = WidgetsBinding.instance;
      for (final AppLifecycleState state in const <AppLifecycleState>[
        AppLifecycleState.inactive,
        AppLifecycleState.hidden,
        AppLifecycleState.paused,
      ]) {
        binding.handleAppLifecycleStateChanged(state);
      }
      await Future<void>.delayed(time);
      for (final AppLifecycleState state in const <AppLifecycleState>[
        AppLifecycleState.hidden,
        AppLifecycleState.inactive,
        AppLifecycleState.resumed,
      ]) {
        binding.handleAppLifecycleStateChanged(state);
      }
      await app.settle();
    }

    await app.openTab('Profile');
    // Not the owner: the lock stays off.
    owner.confirms = false;
    await app.tapText('App lock: Off');
    await app.shows('the lock', 'App lock: Off');
    owner.confirms = true;
    await app.tapText('App lock: Off');
    await app.waitFor('the lock', find.text('App lock: On'));

    await away(const Duration(seconds: 5));
    expect(locked, findsNothing, reason: 'Locked after a few seconds.');
    await away(AppLockController.grace + const Duration(seconds: 2));
    await app.waitFor('the lock screen', locked);

    owner.confirms = false;
    await app.tapText('Unlock');
    expect(locked, findsOneWidget, reason: 'Unlocked without the owner.');
    owner.confirms = true;
    await app.tapText('Unlock');
    await app.waitUntil('the app again', () => locked.evaluate().isEmpty);
    // The page that was open is still there.
    await app.tapText('App lock: On');
    await app.waitFor('the lock', find.text('App lock: Off'));
  });

  journey('MOB-MM-06 the rules of a new password', (app) async {
    // Made up, and never sent: the button is never pressed.
    final Finder button = find.widgetWithText(FilledButton, 'Update password');
    bool canSend() =>
        app.tester.widget<FilledButton>(button.first).onPressed != null;

    await app.openTab('Profile');
    await app.tapText('Change password');
    await app.waitFor('the form', button);
    expect(canSend(), isFalse);

    await app.typeInto('Current password', 'tst-old-word-1');
    await app.typeInto('New password', 'abc');
    await app.shows('the strength', 'Strength: Too short');
    await app.typeInto('New password', 'tst-old-word-1');
    await app.typeInto('Confirm new password', 'tst-old-word-1');
    expect(canSend(), isFalse, reason: 'The same password again is allowed.');
    await app.typeInto('New password', 'tst-new-word-22');
    expect(canSend(), isFalse, reason: 'Two different entries are allowed.');
    await app.typeInto('Confirm new password', 'tst-new-word-22');
    expect(canSend(), isTrue);
    await app.shows('the answer', 'Passwords match');
    await app.typeInto('Confirm new password', 'tst-new-word-2');
    expect(canSend(), isFalse);
  });

  testWidgets('MOB-MM-07 forgot password', (WidgetTester tester) async {
    E2eApp app = await E2eApp.open(tester, allowWrites: true);
    final Map<String, String> session = await app.readSession();
    await app.close();
    try {
      // Off the phone only: the session itself goes on, and comes back below.
      await app.writeSession(const <String, String>{});
      app = await E2eApp.open(tester, allowWrites: true, needsSignIn: false);
      expect(app.isAtLogin, isTrue);
      await app.tapText('Forgot password?');
      await app.waitFor('the page', find.text('Forgot your password?'));

      await app.typeInto('Work email', 'not an address');
      await app.tapText('Send reset link');
      await app.settle();
      expect(find.text('Forgot your password?'), findsOneWidget);

      // Nobody has this address, so no mail goes out. The answer is the same
      // for one that exists.
      const String nobody = 'tst-nobody@example.invalid';
      final int status = await app.send(
        'POST',
        ApiEndpoints.forgotPassword,
        <String, dynamic>{'email': nobody},
      );
      debugPrint('E2E: forgot password answers $status');
      expect(status, anyOf(204, 503));
      await app.typeInto('Work email', nobody);
      await app.tapText('Send reset link');
      if (status == 503) {
        // This server has no mail set up, and the app has to say so.
        await app.waitForMessage('Password reset by email is not available');
      } else {
        await app.waitFor('the answer', find.text('Check your email'));
        await app.tapText('Back to sign in');
        await app.waitUntil('the login screen', () => app.isAtLogin);
      }
      await app.close();
    } finally {
      await app.writeSession(session);
    }
    app = await E2eApp.open(tester, allowWrites: true, needsSignIn: false);
    expect(app.isAtLogin, isFalse, reason: 'The saved session was lost.');
    await app.close();
  }, timeout: const Timeout(Duration(minutes: 12)));
}

/// Stands in for the app that shows a PDF, which would cover this one.
class _PayslipFiles implements PayslipDocumentStore {
  final Map<String, Uint8List> saved = <String, Uint8List>{};
  String? opened;

  @override
  Future<String> save({
    required String fileName,
    required Uint8List bytes,
  }) async {
    saved[fileName] = bytes;
    return fileName;
  }

  @override
  Future<PayslipOpenOutcome> open(String path) async {
    opened = path;
    return PayslipOpenOutcome.opened;
  }

  @override
  Future<void> clear() async => saved.clear();
}

/// Stands in for the fingerprint or PIN question of the phone.
class _Owner implements DeviceAuth {
  bool confirms = true;

  @override
  Future<bool> isAvailable() async => true;

  @override
  Future<bool> confirm(String reason) async => confirms;
}
