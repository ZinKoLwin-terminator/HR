import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/features/attendance/data/models/attendance_location_rules_model.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_policy.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_rules.dart';
import 'package:hr_employee_app/features/attendance/presentation/widgets/location_rules_notice.dart';
import 'package:hr_employee_app/features/attendance/presentation/widgets/punch_problem_dialog.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  Widget app(Widget child) => ScreenUtilInit(
    designSize: const Size(390, 844),
    builder: (_, _) => MaterialApp(
      theme: AppTheme.light,
      home: Scaffold(body: child),
    ),
  );

  group('rules from the server', () {
    test('are read in full', () {
      final AttendanceLocationRules rules =
          AttendanceLocationRulesModel.fromJson(<String, dynamic>{
            'policy': 'required',
            'maxAccuracyMeters': 80,
            'sites': <dynamic>[
              <String, dynamic>{'name': 'Yangon Hub', 'radiusMeters': 150},
            ],
          });

      expect(rules.policy, AttendanceLocationPolicy.required);
      expect(rules.maxAccuracyMeters, 80);
      expect(rules.sites.single.name, 'Yangon Hub');
      expect(rules.sites.single.radiusMeters, 150);
    });

    test('tolerate a server that sends only the policy', () {
      final AttendanceLocationRules rules =
          AttendanceLocationRulesModel.fromJson(<String, dynamic>{
            'policy': 'disabled',
          });

      expect(rules.policy, AttendanceLocationPolicy.disabled);
      expect(rules.maxAccuracyMeters, 100);
      expect(rules.sites, isEmpty);
    });
  });

  group('notice', () {
    testWidgets('names the sites where a check-in is accepted', (tester) async {
      await tester.pumpWidget(
        app(
          const LocationRulesNotice(
            rules: AttendanceLocationRules(
              policy: AttendanceLocationPolicy.required,
              sites: <AttendanceSite>[
                AttendanceSite(name: 'Yangon Hub', radiusMeters: 150),
                AttendanceSite(name: 'Mandalay Center', radiusMeters: 200),
              ],
            ),
          ),
        ),
      );

      expect(find.text('Within 150 m of Yangon Hub'), findsOneWidget);
      expect(find.text('Within 200 m of Mandalay Center'), findsOneWidget);
    });

    testWidgets('says nothing where positions are not collected', (
      tester,
    ) async {
      await tester.pumpWidget(
        app(
          const LocationRulesNotice(
            rules: AttendanceLocationRules(
              policy: AttendanceLocationPolicy.disabled,
            ),
          ),
        ),
      );

      expect(find.byType(Text), findsNothing);
    });
  });

  group('problem dialog', () {
    Future<PunchProblemAction?> choose(
      WidgetTester tester,
      Failure failure,
      String button,
    ) async {
      PunchProblemAction? chosen;
      await tester.pumpWidget(
        app(
          Builder(
            builder: (BuildContext context) => TextButton(
              onPressed: () async =>
                  chosen = await PunchProblemDialog.show(context, failure),
              child: const Text('open'),
            ),
          ),
        ),
      );
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      expect(find.text(failure.message), findsOneWidget);
      await tester.tap(find.text(button));
      await tester.pumpAndSettle();
      return chosen;
    }

    testWidgets('shows the refusal of the server and retries', (tester) async {
      expect(
        await choose(
          tester,
          const ValidationFailure('You are about 340 m from Yangon Hub.'),
          'Try again',
        ),
        PunchProblemAction.retry,
      );
    });

    testWidgets('leads to the app settings for a denied permission', (
      tester,
    ) async {
      expect(
        await choose(
          tester,
          const DevicePermissionFailure('Denied', isPermanentlyDenied: true),
          'Open settings',
        ),
        PunchProblemAction.appSettings,
      );
    });

    testWidgets('leads to the location settings when location is off', (
      tester,
    ) async {
      expect(
        await choose(
          tester,
          const LocationFailure('Off', isServiceOff: true),
          'Turn on location',
        ),
        PunchProblemAction.locationSettings,
      );
    });

    testWidgets('can be closed without doing anything', (tester) async {
      expect(
        await choose(tester, const LocationFailure('No signal'), 'Close'),
        isNull,
      );
    });
  });
}
