import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/storage/preferences_service.dart';
import 'package:hr_employee_app/features/auth/presentation/providers/auth_controller.dart';
import 'package:hr_employee_app/features/profile/presentation/providers/profile_providers.dart';
import 'package:hr_employee_app/features/profile/presentation/screens/edit_profile_screen.dart';
import 'package:hr_employee_app/features/profile/presentation/screens/profile_screen.dart';
import 'package:material_ui/material_ui.dart';

import '../../helpers/test_doubles.dart';
import 'profile_test_helpers.dart';

void main() {
  late FakeProfileRepository repository;

  setUp(() => repository = FakeProfileRepository());

  Future<void> pump(WidgetTester tester, {bool edit = false}) async {
    // Tall, so every field is built; a little wide, because the test font is
    // much wider than the app's.
    tester.view.physicalSize = const Size(1800, 6000);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);

    final GoRouter router = GoRouter(
      initialLocation: '/profile',
      routes: <RouteBase>[
        GoRoute(
          path: '/profile',
          name: RouteNames.profile,
          builder: (_, _) => const ProfileScreen(),
          routes: <RouteBase>[
            GoRoute(
              path: 'edit',
              name: RouteNames.editProfile,
              builder: (_, _) => const EditProfileScreen(),
            ),
          ],
        ),
      ],
    );
    addTearDown(router.dispose);

    await tester.pumpWidget(
      ProviderScope(
        retry: (_, _) => null,
        overrides: [
          appConfigProvider.overrideWithValue(testConfig),
          appLoggerProvider.overrideWithValue(silentLogger()),
          preferencesServiceProvider.overrideWithValue(
            InMemoryPreferencesService(),
          ),
          currentUserProvider.overrideWithValue(null),
          profileRepositoryProvider.overrideWithValue(repository),
        ],
        child: ScreenUtilInit(
          designSize: AppSizes.designSize,
          builder: (_, _) =>
              MaterialApp.router(theme: AppTheme.light, routerConfig: router),
        ),
      ),
    );
    await tester.pumpAndSettle();
    if (edit) {
      await tester.tap(find.byTooltip('Edit my details'));
      await tester.pumpAndSettle();
    }
  }

  Future<void> tap(WidgetTester tester, Finder finder) async {
    await tester.tap(finder);
    await tester.pumpAndSettle();
  }

  /// The input holding [value].
  Finder field(String value) => find.widgetWithText(TextFormField, value);

  Future<void> save(WidgetTester tester) async {
    await tester.tap(find.text('Save changes'));
    // "Saved" shows for a moment before the screen closes.
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
  }

  group('profile', () {
    testWidgets('shows who the employee is', (WidgetTester tester) async {
      await pump(tester);
      expect(find.text('Aye Chan Moe'), findsOneWidget);
      expect(find.text('Senior Accountant'), findsOneWidget);
      expect(find.text('Daw Khin Mar · Mother'), findsOneWidget);
    });

    testWidgets('hides the national ID until the eye is tapped', (
      WidgetTester tester,
    ) async {
      await pump(tester);
      await tap(tester, find.text('Personal'));
      expect(find.text('****3456'), findsOneWidget);
      expect(find.text('AB123456'), findsNothing);

      await tap(tester, find.byTooltip('Show National ID'));
      expect(find.text('AB123456'), findsOneWidget);
    });

    testWidgets('offers no edit on what HR manages', (
      WidgetTester tester,
    ) async {
      await pump(tester);
      await tap(tester, find.text('Employment'));
      expect(find.textContaining('Managed by HR.'), findsOneWidget);
      expect(find.text('Edit employment'), findsNothing);
    });

    testWidgets('asks for an emergency contact when there is none', (
      WidgetTester tester,
    ) async {
      repository.profile = sampleProfile.copyWith(emergencyContact: null);
      await pump(tester);
      expect(find.text('Not added yet'), findsOneWidget);

      await tap(tester, find.text('Emergency contact'));
      await tap(tester, find.text('Add emergency contact'));
      expect(find.byType(EditProfileScreen), findsOneWidget);
    });

    testWidgets('shows why it could not load', (WidgetTester tester) async {
      repository.readFailure = const NetworkFailure();
      await pump(tester);
      expect(find.text(const NetworkFailure().message), findsOneWidget);
    });
  });

  group('edit', () {
    testWidgets('saves a new number and shows it on the profile', (
      WidgetTester tester,
    ) async {
      await pump(tester, edit: true);
      // Nothing changed yet, so there is nothing to save.
      await tap(tester, find.text('Save changes'));
      expect(repository.calls, isEmpty);

      await tester.enterText(field('09 555 000 222'), '09 555 777 888');
      await tester.pump();
      expect(find.text('You have unsaved changes'), findsOneWidget);
      await save(tester);

      expect(repository.calls, <String>['contact']);
      expect(repository.contact?.address, 'No. 1, Sample Street');
      expect(find.byType(EditProfileScreen), findsNothing);
      await tap(tester, find.text('Contact'));
      expect(find.text('09 555 777 888'), findsOneWidget);
    });

    testWidgets('names what is missing and does not save', (
      WidgetTester tester,
    ) async {
      await pump(tester, edit: true);
      await tester.enterText(field('09 555 000 222'), '');
      await tester.enterText(field('Daw Khin Mar'), '');
      await tester.pump();
      expect(
        find.text('Fill in your mobile number, contact name'),
        findsOneWidget,
      );
      await tap(tester, find.text('Save changes'));
      expect(repository.calls, isEmpty);
    });

    testWidgets('refuses a number that is not one', (
      WidgetTester tester,
    ) async {
      await pump(tester, edit: true);
      await tester.enterText(field('09 555 000 222'), 'call me');
      await tap(tester, find.text('Save changes'));
      expect(repository.calls, isEmpty);
      expect(find.byType(EditProfileScreen), findsOneWidget);
    });

    testWidgets('copies the home address to the emergency contact', (
      WidgetTester tester,
    ) async {
      await pump(tester, edit: true);
      await tap(tester, find.text('Lives at my address'));
      expect(field('No. 1, Sample Street'), findsNWidgets(2));
      await save(tester);
      expect(repository.calls, <String>['emergency']);
      expect(
        repository.profile.emergencyContact?.address,
        'No. 1, Sample Street',
      );
    });

    testWidgets('marks the field the server refuses and stays open', (
      WidgetTester tester,
    ) async {
      repository.contactFailure = const ValidationFailure(
        'Please check the form.',
        fieldErrors: <String, List<String>>{
          'mobileNumber': <String>['This number is already used.'],
        },
      );
      await pump(tester, edit: true);
      await tester.enterText(field('09 555 000 222'), '09 555 777 888');
      await tester.pump();
      await save(tester);
      expect(find.text('This number is already used.'), findsOneWidget);
      expect(field('09 555 777 888'), findsOneWidget);
    });

    testWidgets('asks before losing changes', (WidgetTester tester) async {
      await pump(tester, edit: true);
      await tester.enterText(field('09 555 000 222'), '09 555 777 888');
      await tester.pump();

      await tap(tester, find.text('Cancel'));
      expect(find.text('Discard changes?'), findsOneWidget);
      await tap(tester, find.text('Keep editing'));
      expect(field('09 555 777 888'), findsOneWidget);

      await tap(tester, find.text('Cancel'));
      await tap(tester, find.text('Discard'));
      expect(find.byType(EditProfileScreen), findsNothing);
      expect(repository.calls, isEmpty);
    });
  });
}
