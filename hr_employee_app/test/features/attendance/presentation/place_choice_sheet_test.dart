import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_policy.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_rules.dart';
import 'package:hr_employee_app/features/attendance/presentation/providers/attendance_providers.dart';
import 'package:hr_employee_app/features/attendance/presentation/widgets/place_choice_sheet.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mocktail/mocktail.dart';

import '../../../helpers/test_doubles.dart';

/// The box shown before a check-in when the server allows more than the own
/// branch today.
void main() {
  late MockAttendanceRepository repository;
  PlaceChoice? result;

  const AttendanceLocationRules withChoice = AttendanceLocationRules(
    policy: AttendanceLocationPolicy.optional,
    places: <AttendancePlace>[
      AttendancePlace(branchId: 1, name: 'Yangon HQ'),
      AttendancePlace(branchId: 7, name: 'Mandalay'),
      AttendancePlace(name: 'Any place', isAnyPlace: true),
    ],
  );

  setUp(() {
    repository = MockAttendanceRepository();
    result = null;
  });

  Future<void> open(WidgetTester tester, AttendanceLocationRules rules) async {
    // A phone, as the layout is designed for one.
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    when(
      () => repository.getLocationRules(),
    ).thenAnswer((_) async => Result<AttendanceLocationRules>.success(rules));
    await tester.pumpWidget(
      ProviderScope(
        overrides: [attendanceRepositoryProvider.overrideWithValue(repository)],
        child: ScreenUtilInit(
          designSize: const Size(390, 844),
          builder: (_, _) => MaterialApp(
            theme: AppTheme.light,
            home: Scaffold(
              body: Consumer(
                builder: (BuildContext context, WidgetRef ref, _) => TextButton(
                  onPressed: () async =>
                      result = await PlaceChoiceSheet.ask(context, ref),
                  child: const Text('check in'),
                ),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('check in'));
    await tester.pumpAndSettle();
  }

  testWidgets('lists the places and returns the one tapped', (tester) async {
    await open(tester, withChoice);

    expect(find.text('Where are you checking in?'), findsOneWidget);
    expect(find.text('Yangon HQ'), findsOneWidget);
    expect(find.text('Mandalay'), findsOneWidget);
    expect(find.text('Any place'), findsOneWidget);

    await tester.tap(find.text('Mandalay'));
    await tester.pumpAndSettle();

    expect(result?.proceed, isTrue);
    expect(result?.place?.branchId, 7);
  });

  testWidgets('closing the box records nothing', (tester) async {
    await open(tester, withChoice);

    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();

    expect(result?.proceed, isFalse);
    expect(result?.place, isNull);
  });

  testWidgets('asks nothing when there is only the own branch', (tester) async {
    await open(
      tester,
      const AttendanceLocationRules(
        policy: AttendanceLocationPolicy.required,
        places: <AttendancePlace>[
          AttendancePlace(branchId: 1, name: 'Yangon HQ'),
        ],
      ),
    );

    expect(find.text('Where are you checking in?'), findsNothing);
    expect(result?.proceed, isTrue);
    expect(result?.place, isNull);
  });
}
