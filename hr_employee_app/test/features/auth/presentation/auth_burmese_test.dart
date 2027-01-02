import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/l10n/strings_my.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/validators/validators.dart';
import 'package:hr_employee_app/features/auth/presentation/providers/auth_providers.dart';
import 'package:hr_employee_app/features/auth/presentation/screens/change_password_screen.dart';
import 'package:hr_employee_app/features/auth/presentation/screens/forgot_password_screen.dart';
import 'package:hr_employee_app/features/auth/presentation/screens/reset_password_screen.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mocktail/mocktail.dart';

import '../../../helpers/test_doubles.dart';
import '../../../helpers/translated_texts.dart';

void main() {
  late MockAuthRepository repository;

  setUpAll(registerCommonFallbacks);
  setUp(() => repository = MockAuthRepository());

  Future<void> pump(WidgetTester tester, Widget screen) async {
    tester.view
      ..physicalSize = const Size(390 * 3, 844 * 3)
      ..devicePixelRatio = 3.0;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          appConfigProvider.overrideWithValue(testConfig),
          authRepositoryProvider.overrideWithValue(repository),
        ],
        child: ScreenUtilInit(
          designSize: AppSizes.designSize,
          builder: (_, _) => AppLanguageScope(
            language: AppLanguage.myanmar,
            child: MaterialApp(theme: AppTheme.light, home: screen),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  test('every text of the password screens has a Burmese translation', () {
    final Set<String> texts = <String>{
      for (final FileSystemEntity f in Directory(
        'lib/features/auth/presentation',
      ).listSync(recursive: true))
        if (f is File && f.path.endsWith('.dart'))
          ...translatedTexts(f.readAsStringSync()),
    };

    expect(texts.length, greaterThan(50));
    expect(texts.where((String t) => !stringsMy.containsKey(t)), isEmpty);
  });

  test('so do the errors of the forms and of the connection', () {
    final List<String?> texts = <String?>[
      Validators.loginIdentifier(''),
      Validators.loginIdentifier('ab'),
      Validators.loginIdentifier('name@'),
      Validators.loginIdentifier('() () ()'),
      Validators.loginIdentifier('a b c'),
      Validators.loginPassword(''),
      Validators.required('', field: 'Employee ID or phone number'),
      Validators.newPassword('abc'),
      Validators.newPassword('a1' * 500),
      Validators.newPassword('abcdefgh'),
      Validators.confirmPassword('', 'x'),
      Validators.confirmPassword('y', 'x'),
      const NetworkFailure().message,
      const TimeoutFailure().message,
      const ServerFailure().message,
      const RateLimitFailure().message,
    ];

    expect(texts, isNot(contains(null)));
    expect(texts.where((String? t) => !stringsMy.containsKey(t)), isEmpty);
  });

  test('and the refusals, in the words of the server', () {
    // Shown in English again when the server's text changes without this.
    final String server = File(
      '../mobile-api/src/Apex.Hrms.Mobile.Application/Auth/AuthContracts.cs',
    ).readAsStringSync();

    for (final String name in <String>[
      'SignInFailed',
      'WrongCurrentPassword',
      'ChangeLockedOut',
      'PasswordNotChanged',
    ]) {
      final String text = RegExp('$name = "([^"]+)"').firstMatch(server)![1]!;
      expect(stringsMy, contains(text), reason: name);
    }
  });

  testWidgets('forgot password in Burmese', (WidgetTester tester) async {
    when(() => repository.requestPasswordReset(any()))
        .thenAnswer((_) async => const Result<void>.success(null));
    await pump(tester, const ForgotPasswordScreen());

    expect(find.text(stringsMy['Forgot your password?']!), findsOneWidget);
    await tester.tap(find.text(stringsMy['Request password reset']!));
    await tester.pumpAndSettle();
    expect(
      find.text(stringsMy['Employee ID or phone number is required.']!),
      findsOneWidget,
    );

    await tester.enterText(find.byType(TextFormField), 'EMP-00421');
    await tester.tap(find.text(stringsMy['Request password reset']!));
    await tester.pumpAndSettle();
    expect(find.text(stringsMy['Request sent']!), findsOneWidget);
    expect(find.text(stringsMy['Back to sign in']!), findsOneWidget);
  });

  testWidgets('reset password in Burmese', (WidgetTester tester) async {
    await pump(
      tester,
      const ResetPasswordScreen(email: 'mia@apexhorizon.example', token: 't'),
    );

    expect(find.text(stringsMy['Choose a new password']!), findsOneWidget);
    await tester.enterText(find.byType(TextFormField).first, 'abc');
    await tester.tap(find.text(stringsMy['Update password']!));
    await tester.pumpAndSettle();
    expect(find.text(stringsMy['Use at least 6 characters.']!), findsOneWidget);
    expect(find.text(stringsMy['Confirm your new password.']!), findsOneWidget);

    await pump(tester, const ResetPasswordScreen(email: '', token: ''));
    expect(find.text(stringsMy['This link is incomplete']!), findsOneWidget);
    expect(find.text(stringsMy['Request a new link']!), findsOneWidget);
  });

  testWidgets('change password in Burmese', (WidgetTester tester) async {
    await pump(tester, const ChangePasswordScreen(isForced: true));

    for (final String text in <String>[
      'Change password',
      'Keep your account secure',
      'Current password',
      'New password',
      'Update password',
    ]) {
      expect(find.text(stringsMy[text]!), findsOneWidget, reason: text);
      expect(find.text(text), findsNothing);
    }

    await tester.enterText(find.byType(TextFormField).at(1), 'abc');
    await tester.pumpAndSettle();
    expect(find.text('ခိုင်ခံ့မှု: ${stringsMy['Too short']}'), findsOneWidget);
    expect(find.text('အနည်းဆုံး 6 လုံး'), findsOneWidget);
  });

  testWidgets('a wrong current password in Burmese', (
    WidgetTester tester,
  ) async {
    const String refusal = 'Your current password is incorrect.';
    when(() => repository.changePassword(any())).thenAnswer(
      (_) async => const Result<void>.failure(
        ValidationFailure(
          refusal,
          fieldErrors: <String, List<String>>{
            'currentPassword': <String>[refusal],
          },
        ),
      ),
    );
    await pump(tester, const ChangePasswordScreen());

    final Finder fields = find.byType(TextFormField);
    await tester.enterText(fields.at(0), 'tst-wrong-word-1');
    await tester.enterText(fields.at(1), 'tst-new-word-22');
    await tester.enterText(fields.at(2), 'tst-other-word-3');
    await tester.pumpAndSettle();
    await tester.enterText(fields.at(2), 'tst-new-word-22');
    await tester.pumpAndSettle();
    await tester.tap(find.text(stringsMy['Update password']!));
    await tester.pumpAndSettle();

    // Below the field and at the foot of the screen.
    expect(find.text(stringsMy[refusal]!), findsNWidgets(2));
  });
}
