import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/widgets/app_text_field.dart';
import 'package:hr_employee_app/features/auth/presentation/screens/change_password_screen.dart';
import 'package:material_ui/material_ui.dart';

import '../../../helpers/test_doubles.dart';

void main() {
  testWidgets('Update password follows the rules, also when a field is '
      'emptied again', (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [appConfigProvider.overrideWithValue(testConfig)],
        child: ScreenUtilInit(
          designSize: const Size(390, 844),
          builder: (_, _) => MaterialApp(
            theme: AppTheme.light,
            home: const ChangePasswordScreen(),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    Future<void> type(String label, String text) async {
      final Finder field = find.byWidgetPredicate(
        (Widget w) => w is AppPasswordField && w.label == label,
      );
      await tester.ensureVisible(field);
      await tester.enterText(
        find.descendant(of: field, matching: find.byType(EditableText)),
        text,
      );
      await tester.pumpAndSettle();
    }

    bool canSend() =>
        tester
            .widget<FilledButton>(
              find.widgetWithText(FilledButton, 'Update password'),
            )
            .onPressed !=
        null;

    expect(canSend(), isFalse);
    await type('Current password', 'old-word-1');
    await type('New password', 'old-word-1');
    await type('Confirm new password', 'old-word-1');
    expect(canSend(), isFalse, reason: 'The same password again.');
    await type('New password', 'new-word-22');
    expect(canSend(), isFalse, reason: 'Two different entries.');
    await type('Confirm new password', 'new-word-22');
    expect(canSend(), isTrue);
    await type('Confirm new password', '');
    expect(canSend(), isFalse, reason: 'The confirmation is empty.');
  });
}
