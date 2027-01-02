import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/l10n/strings_my.dart';
import 'package:material_ui/material_ui.dart';
import 'package:package_info_plus/package_info_plus.dart';

import 'support/e2e_app.dart';

/// An employee who has the app open while HR records that they left.
///
/// Start it with `tool/run-leaver-test.sh` only, which makes a fictional
/// employee in the throwaway database `HR_IntegrationTests`, records the exit
/// when this test prints `E2E-MARK signed-in`, and removes everything again.
/// The local `HR` database and the app installed on the emulator stay as they
/// are ("End-to-end tests on the emulator" in `README.md`).
const String _code = String.fromEnvironment('LEAVER_CODE');
const String _password = String.fromEnvironment('LEAVER_PASSWORD');

/// What the server answers to every sign-in it refuses.
const String _refusal =
    'Sign-in failed. Check your employee ID, phone number or email and your '
    'password, or contact HR.';

void main() {
  prepareBinding();

  testWidgets('MOB-LV-01 a resigned employee is signed out of the open app', (
    WidgetTester tester,
  ) async {
    if (_code.isEmpty || _password.isEmpty) {
      fail('Start this test with tool/run-leaver-test.sh.');
    }
    // Before the app opens: with the ordinary name this would be somebody's
    // own session.
    final PackageInfo package = await PackageInfo.fromPlatform();
    if (!package.packageName.endsWith('.leavertest')) {
      fail('This build replaced the ordinary app. Its session is untouched.');
    }

    Future<void> hold(int seconds) async {
      final Stopwatch clock = Stopwatch()..start();
      while (clock.elapsed.inSeconds < seconds) {
        await tester.pump(const Duration(milliseconds: 100));
      }
    }

    Future<void> signIn(E2eApp app) async {
      await app.typeInto('Employee ID, phone or email', _code);
      await app.typeInto('Password', _password);
      await app.tapText('Sign in');
    }

    final E2eApp app = await E2eApp.open(tester, needsSignIn: false);
    expect(app.isAtLogin, isTrue, reason: 'A session was already saved.');
    await signIn(app);
    await app.waitFor('the dashboard', find.text('Leave left'));
    await app.goHome();
    expect(await app.tokens.read() != null, isTrue);

    // HR records the exit now; the phone is left alone meanwhile. Nothing on
    // the phone knows yet, so the page that is open stays.
    debugPrint('E2E-MARK signed-in');
    await hold(20);
    expect(app.isAtLogin, isFalse);
    debugPrint('E2E-MARK resigned');
    await hold(3);

    // The next request is refused. Not openTab: the page may be gone before
    // the tab has settled.
    await tester.tap(find.text('Attendance').hitTestable().last);
    await app.waitUntil('the login screen', () => app.isAtLogin);
    await app.waitForMessage('Your session expired.');
    debugPrint('E2E-MARK signed-out');
    expect(await app.tokens.read() == null, isTrue);
    await hold(5);

    // The right password no longer helps.
    await signIn(app);
    await app.waitFor('the refusal', find.textContaining('Sign-in failed.'));
    debugPrint('E2E-MARK login-refused');
    await hold(3);
    expect(app.isAtLogin, isTrue);

    // The same in Burmese: the page, and the refusal of a new attempt.
    await app.useLanguage(AppLanguage.myanmar);
    await app.waitUntil(
      'the message to go',
      () => find.byType(SnackBar).evaluate().isEmpty,
    );
    for (final String text in <String>[
      'Welcome back',
      'Employee ID, phone or email',
      'Password',
      'Keep me signed in',
      'Forgot password?',
    ]) {
      await app.waitFor('the Burmese for "$text"', find.text(stringsMy[text]!));
      expect(find.text(text), findsNothing);
    }
    debugPrint('E2E-MARK login-my');
    await hold(3);
    await app.tapText(stringsMy['Sign in']!);
    await app.waitFor(
      'the refusal in Burmese',
      find.descendant(
        of: find.byType(SnackBar),
        matching: find.text(stringsMy[_refusal]!),
      ),
    );
    expect(find.textContaining('Sign-in failed.'), findsNothing);
    debugPrint('E2E-MARK login-refused-my');
    await hold(3);
    expect(app.isAtLogin, isTrue);
    await app.useLanguage(AppLanguage.english);
    await tester.pumpWidget(const SizedBox());

    final E2eApp again = await E2eApp.open(tester, needsSignIn: false);
    expect(again.isAtLogin, isTrue);
  }, timeout: const Timeout(Duration(minutes: 6)));
}
