import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/features/leave/data/models/apply_deadline_model.dart';
import 'package:hr_employee_app/features/leave/domain/entities/apply_deadline.dart';
import 'package:hr_employee_app/features/leave/domain/entities/leave_status.dart';
import 'package:hr_employee_app/features/leave/domain/entities/leave_type.dart';
import 'package:hr_employee_app/features/leave/domain/entities/unpaid_day.dart';
import 'package:hr_employee_app/features/leave/presentation/providers/leave_providers.dart';
import 'package:hr_employee_app/features/leave/presentation/screens/apply_leave_screen.dart';
import 'package:hr_employee_app/features/leave/presentation/widgets/apply_deadline_hint.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mocktail/mocktail.dart';

import '../../../helpers/test_doubles.dart';

void main() {
  late MockLeaveRepository repository;

  setUpAll(() {
    registerCommonFallbacks();
    registerFallbackValue(LeaveDayPortion.fullDay);
    registerFallbackValue(DateTime(2027));
  });

  setUp(() {
    repository = MockLeaveRepository();
    when(() => repository.getLeaveTypes()).thenAnswer(
      (_) async => const Result<List<LeaveType>>.success(<LeaveType>[
        LeaveType(id: '1', name: 'Annual Leave'),
      ]),
    );
    when(() => repository.getBalances(year: any(named: 'year'))).thenAnswer(
      (_) async => const Result<List<LeaveBalance>>.success(<LeaveBalance>[]),
    );
    when(
      () => repository.previewUnpaidDays(
        leaveTypeId: any(named: 'leaveTypeId'),
        startDate: any(named: 'startDate'),
        endDate: any(named: 'endDate'),
        dayPortion: any(named: 'dayPortion'),
      ),
    ).thenAnswer(
      (_) async =>
          const Result<List<UnpaidDayForecast>>.success(<UnpaidDayForecast>[]),
    );
  });

  void answer(Result<ApplyDeadline?> result) => when(
    () => repository.getApplyDeadline(
      leaveTypeId: any(named: 'leaveTypeId'),
      startDate: any(named: 'startDate'),
      endDate: any(named: 'endDate'),
      dayPortion: any(named: 'dayPortion'),
    ),
  ).thenAnswer((_) async => result);

  /// Opens the form for the type and takes today, the day the picker offers.
  Future<void> fillIn(
    WidgetTester tester, {
    AppLanguage language = AppLanguage.english,
  }) async {
    // Wider than a phone: the test font is wider than the one of the app.
    tester.view
      ..physicalSize = const Size(620 * 3, 1600 * 3)
      ..devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          appConfigProvider.overrideWithValue(testConfig),
          leaveRepositoryProvider.overrideWithValue(repository),
        ],
        child: AppLanguageScope(
          language: language,
          child: ScreenUtilInit(
            designSize: const Size(620, 844),
            builder: (_, _) => MaterialApp(
              theme: AppTheme.light,
              home: const ApplyLeaveScreen(initialLeaveTypeId: '1'),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(ApplyDeadlineHint), findsNothing);
    await tester.tap(find.text(translate(language, 'Select date')).first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
  }

  test('the time is the one of the workplace; without a cutoff none', () {
    final ApplyDeadline? read = ApplyDeadlineModel.fromData(<String, dynamic>{
      'date': '2027-01-04',
      'time': '09:00',
      'isTooLate': true,
    });
    expect(read?.before, DateTime(2027, 1, 4, 9));
    expect(read?.isTooLate, isTrue);
    expect(
      ApplyDeadlineModel.fromData(<String, dynamic>{
        'date': null,
        'time': null,
        'isTooLate': false,
      }),
      isNull,
    );
  });

  testWidgets('the form says until when to apply', (WidgetTester tester) async {
    answer(
      Result<ApplyDeadline?>.success(
        ApplyDeadline(before: DateTime(2027, 1, 4, 9), isTooLate: false),
      ),
    );
    await fillIn(tester);
    expect(find.text('Apply before Mon, 4 Jan, 9:00 AM.'), findsOneWidget);
  });

  testWidgets('the form says that it is too late, in Burmese too', (
    WidgetTester tester,
  ) async {
    answer(
      Result<ApplyDeadline?>.success(
        ApplyDeadline(before: DateTime(2027, 1, 4, 9), isTooLate: true),
      ),
    );
    await fillIn(tester, language: AppLanguage.myanmar);
    expect(
      find.text(
        'ခွင့်တင်ရန် နောက်ကျသွားပါပြီ။ Mon, 4 Jan 9:00 AM မတိုင်မီ '
        'တင်ရမည် ဖြစ်သည်။',
      ),
      findsOneWidget,
    );
  });

  testWidgets('no hint without an answer', (WidgetTester tester) async {
    answer(const Result<ApplyDeadline?>.failure(UnexpectedFailure()));
    await fillIn(tester);
    expect(find.byType(ApplyDeadlineHint), findsNothing);
    expect(tester.takeException(), isNull);
  });
}
