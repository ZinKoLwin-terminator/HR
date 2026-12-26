import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/constants/storage_keys.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/storage/token_storage.dart';
import 'package:material_ui/material_ui.dart';

import 'support/e2e_app.dart';

/// Signing in and the session, on the emulator against the local `HR`
/// database. Run the whole file with
/// `--dart-define=HRMS_E2E_ALLOW_WRITES=1`: it renews and ends real sessions,
/// and changes nothing else. The tests build on each other.
///
/// It starts from the session saved on the emulator (or waits for a sign-in)
/// and ends on the login screen, where a person signs in by hand once more.
/// A wrong password is only ever tried on a code that does not exist, so no
/// account can be locked. Tokens never appear in a failure message.
void main() {
  prepareBinding();

  void journey(
    String name,
    Future<void> Function(WidgetTester tester) body, {
    bool Function()? needs,
  }) {
    testWidgets(name, (WidgetTester tester) async {
      if (needs != null && !needs()) {
        fail('Not run: an earlier test of this file did not finish.');
      }
      await body(tester);
    }, timeout: const Timeout(Duration(minutes: 20)));
  }

  bool isSessionSaved = false;
  bool isSignedOut = false;

  journey('MOB-SI-01 a saved session opens without a sign-in', (tester) async {
    final E2eApp first = await _open(tester);
    await first.close();

    final E2eApp again = await _open(tester, needsSignIn: false);
    expect(again.isAtLogin, isFalse);
    await again.getObject(ApiEndpoints.dashboardSummary);
    await again.close();
    isSessionSaved = true;
  });

  journey('MOB-SI-02 an expired access token is renewed unnoticed', (
    tester,
  ) async {
    final E2eApp app = await _open(tester);
    final AuthTokens before = (await app.tokens.read())!;
    await app.close();

    // First one the phone knows to be over, then one only the server refuses.
    AuthTokens last = before;
    for (final AuthTokens Function(AuthTokens) spoil
        in <AuthTokens Function(AuthTokens)>[
          (AuthTokens t) => t.copyWith(
            accessTokenExpiresAt: DateTime.now().toUtc().subtract(
              const Duration(hours: 1),
            ),
          ),
          (AuthTokens t) => t.copyWith(
            accessToken: 'not-a-token',
            accessTokenExpiresAt: DateTime.now().toUtc().add(
              const Duration(minutes: 10),
            ),
          ),
        ]) {
      await app.tokens.save(spoil(last));
      final E2eApp next = await _open(tester, needsSignIn: false);
      expect(next.isAtLogin, isFalse, reason: 'The employee was signed out.');
      await next.getObject(ApiEndpoints.dashboardSummary);
      final AuthTokens renewed = (await next.tokens.read())!;
      _isTrue(renewed.accessToken != last.accessToken, 'a new access token');
      _isTrue(renewed.refreshToken != last.refreshToken, 'a new refresh token');
      _isTrue(!renewed.isAccessTokenExpired, 'an access token that is valid');
      last = renewed;
      await next.close();
    }
  }, needs: () => isSessionSaved);

  journey('MOB-SI-03 a dead session goes to the login screen and says why', (
    tester,
  ) async {
    final E2eApp app = await _open(tester);
    final Map<String, String> saved = await _sessionOf(app);
    await app.close();
    try {
      await app.tokens.save(
        (await app.tokens.read())!.copyWith(
          accessToken: 'not-a-token',
          // Unknown to the server, so the real session stays as it is.
          refreshToken: 'not-a-refresh-token',
          accessTokenExpiresAt: DateTime.now().toUtc().subtract(
            const Duration(hours: 1),
          ),
        ),
      );
      final E2eApp dead = await _open(tester, needsSignIn: false);
      await dead.waitUntil('the login screen', () => dead.isAtLogin);
      await dead.waitForMessage('Your session expired.');
      _isTrue(await dead.tokens.read() == null, 'no session on the phone');
      await tester.pumpWidget(const SizedBox());
    } finally {
      for (final MapEntry<String, String> entry in saved.entries) {
        await app.storage.write(entry.key, entry.value);
      }
    }

    final E2eApp back = await _open(tester, needsSignIn: false);
    expect(back.isAtLogin, isFalse, reason: 'The saved session was lost.');
    await back.close();
  }, needs: () => isSessionSaved);

  journey('MOB-SI-04 signing out ends the session on the server too', (
    tester,
  ) async {
    final E2eApp app = await _open(tester);
    final AuthTokens tokens = (await app.tokens.read())!;
    expect(await _profile(tokens.accessToken), 200);

    await app.signOut();
    isSignedOut = true;
    _isTrue((await _sessionOf(app)).isEmpty, 'nothing kept on the phone');
    expect(await _profile(tokens.accessToken), 401);
    expect(
      await _status('POST', ApiEndpoints.refreshToken, <String, dynamic>{
        'refreshToken': tokens.refreshToken,
        'deviceId': app.deviceId,
      }),
      401,
    );
    await app.close();

    final E2eApp again = await _open(tester, needsSignIn: false);
    expect(again.isAtLogin, isTrue);
    await again.close();
  }, needs: () => isSessionSaved);

  journey('MOB-SI-05 a wrong sign-in is refused', (tester) async {
    final E2eApp app = await _open(tester, needsSignIn: false);
    expect(app.isAtLogin, isTrue);

    await app.tapText('Sign in');
    await app.waitFor(
      'the missing code',
      find.text('Employee ID or email is required.'),
    );
    await app.shows('the missing password', 'Password is required.');

    await app.typeInto('Employee ID or email', 'TST-NOBODY-1');
    await app.typeInto('Password', 'not-the-password');
    await app.tapText('Sign in');
    await app.waitForMessage('Sign-in failed.');
    expect(app.isAtLogin, isTrue);
    _isTrue(await app.tokens.read() == null, 'no session on the phone');
    await app.close();
  }, needs: () => isSignedOut);

  journey('MOB-SI-06 a person signs in by hand', (tester) async {
    final E2eApp app = await _open(tester);
    final AuthTokens tokens = (await app.tokens.read())!;
    expect(await _profile(tokens.accessToken), 200);
    final Json me = await app.getObject(ApiEndpoints.myProfile);
    await app.shows('the name of the employee', '${me['fullName']}');
    await app.close();
  }, needs: () => isSignedOut);
}

Future<E2eApp> _open(WidgetTester tester, {bool needsSignIn = true}) =>
    E2eApp.open(
      tester,
      allowWrites: true,
      needsSignIn: needsSignIn,
      signInPatience: const Duration(minutes: 15),
    );

/// Like `expect`, without printing what was compared.
void _isTrue(bool isTrue, String what) {
  if (!isTrue) {
    fail('Expected $what.');
  }
}

/// What the phone keeps of a session.
Future<Map<String, String>> _sessionOf(E2eApp app) async => <String, String>{
  for (final String key in <String>[
    SecureStorageKeys.accessToken,
    SecureStorageKeys.refreshToken,
    SecureStorageKeys.accessTokenExpiresAt,
    SecureStorageKeys.refreshTokenExpiresAt,
    SecureStorageKeys.cachedUser,
  ])
    key: ?await app.storage.read(key),
};

Future<int> _profile(String accessToken) =>
    _status('GET', ApiEndpoints.myProfile, null, accessToken);

/// Asks the server outside the app, so nothing renews the session on the way.
Future<int> _status(
  String method,
  String path, [
  Object? body,
  String? accessToken,
]) async {
  final Dio dio = Dio(BaseOptions(baseUrl: localApi));
  try {
    final Response<Object?> response = await dio.request<Object?>(
      path,
      data: body,
      options: Options(
        method: method,
        headers: <String, dynamic>{
          if (accessToken != null)
            ApiHeaders.authorization: 'Bearer $accessToken',
        },
        validateStatus: (_) => true,
      ),
    );
    return response.statusCode ?? 0;
  } finally {
    dio.close();
  }
}
