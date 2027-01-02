import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/shared/widgets/main_shell.dart';
import 'package:material_ui/material_ui.dart';

import '../../helpers/test_doubles.dart';

void main() {
  testWidgets('a tab makes room for the keyboard once', (
    WidgetTester tester,
  ) async {
    const double keyboard = 330;
    tester.view
      ..physicalSize = const Size(407, 904)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    const Key page = Key('page');
    final GoRouter router = GoRouter(
      routes: <RouteBase>[
        StatefulShellRoute.indexedStack(
          builder: (_, _, StatefulNavigationShell shell) =>
              MainShell(shell: shell),
          branches: <StatefulShellBranch>[
            StatefulShellBranch(
              routes: <RouteBase>[
                GoRoute(
                  path: '/',
                  builder: (_, _) =>
                      const Scaffold(body: SizedBox.expand(key: page)),
                ),
              ],
            ),
          ],
        ),
      ],
    );
    addTearDown(router.dispose);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [appConfigProvider.overrideWithValue(testConfig)],
        child: ScreenUtilInit(
          designSize: const Size(390, 844),
          builder: (_, _) =>
              MaterialApp.router(theme: AppTheme.light, routerConfig: router),
        ),
      ),
    );
    await tester.pumpAndSettle();

    tester.view.viewInsets = const FakeViewPadding(bottom: keyboard);
    await tester.pumpAndSettle();

    // The page ends where the keyboard begins.
    expect(tester.getRect(find.byKey(page)).bottom, 904 - keyboard);
  });
}
