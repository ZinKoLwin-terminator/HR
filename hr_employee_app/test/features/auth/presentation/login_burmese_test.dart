import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/l10n/strings_my.dart';
import 'package:hr_employee_app/core/validators/validators.dart';

void main() {
  test('the errors of the sign-in form have a Burmese translation', () {
    final List<String?> texts = <String?>[
      Validators.loginIdentifier(''),
      Validators.loginIdentifier('ab'),
      Validators.loginIdentifier('name@'),
      Validators.loginIdentifier('() () ()'),
      Validators.loginIdentifier('a b c'),
      Validators.loginPassword(''),
      const NetworkFailure().message,
      const TimeoutFailure().message,
      const ServerFailure().message,
      const RateLimitFailure().message,
    ];

    expect(texts, isNot(contains(null)));
    expect(texts.where((String? t) => !stringsMy.containsKey(t)), isEmpty);
  });

  test('so does the refusal, in the words of the server', () {
    // Shown in English again when the server's text changes without this.
    final String server = File(
      '../mobile-api/src/Apex.Hrms.Mobile.Application/Auth/AuthContracts.cs',
    ).readAsStringSync();
    final String refusal = RegExp('SignInFailed = "([^"]+)"')
        .firstMatch(server)![1]!;

    expect(stringsMy, contains(refusal));
  });
}
