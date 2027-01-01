import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_record.dart';
import 'package:hr_employee_app/features/attendance/presentation/providers/attendance_controllers.dart';
import 'package:hr_employee_app/features/workday/domain/overtime_suggestion.dart';
import 'package:hr_employee_app/features/workday/domain/workday.dart';
import 'package:hr_employee_app/features/workday/presentation/overtime_prompt.dart';
import 'package:hr_employee_app/features/workday/presentation/workday_providers.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mocktail/mocktail.dart';

import '../../helpers/test_doubles.dart';

class _Workday extends Mock implements WorkdayRepository {}

class _Today extends TodayAttendanceController {
  _Today(this.record);

  final AttendanceRecord record;

  @override
  Future<AttendanceRecord?> build() async => record;
}

void main() {
  final DateTime day = DateTime(2026, 11, 24);
  AttendanceRecord record({int overtime = 240, DateTime? out}) =>
      TestData.attendance(
        date: day,
        checkInAt: DateTime(2026, 11, 24, 9),
      ).copyWith(
        checkOutAt: out ?? DateTime(2026, 11, 24, 21),
        overtimeMinutes: overtime,
      );

  group('the suggestion', () {
    test('runs from the shift end to the check-out', () {
      final OvertimeSuggestion s = OvertimeSuggestion.of(record())!;
      expect((s.date, s.from, s.to, s.minutes), (day, '17:00', '21:00', 240));
    });

    test('is dated the next day after an overnight shift', () {
      final OvertimeSuggestion s = OvertimeSuggestion.of(
        record(overtime: 120, out: DateTime(2026, 11, 25, 8)),
      )!;
      expect(
        (s.date, s.from, s.to),
        (DateTime(2026, 11, 25), '06:00', '08:00'),
      );
    });

    test('is nothing without overtime or for an open day', () {
      expect(OvertimeSuggestion.of(record(overtime: 0)), isNull);
      expect(
        OvertimeSuggestion.of(record().copyWith(checkOutAt: null)),
        isNull,
      );
    });

    test(
      'is missing only when the requests are known and have no such day',
      () {
        expect(OvertimePrompt.missing(record(), <String>{}), isNotNull);
        expect(
          OvertimePrompt.missing(record(), <String>{'2026-11-24'}),
          isNull,
        );
        expect(OvertimePrompt.missing(record(), null), isNull);
      },
    );
  });

  OvertimeRules rules({
    bool isEligible = true,
    bool promptAfterCheckOut = true,
    bool showMissingRequest = true,
    int promptMinMinutes = 15,
  }) => OvertimeRules(
    isEligible: isEligible,
    promptAfterCheckOut: promptAfterCheckOut,
    showMissingRequest: showMissingRequest,
    promptMinMinutes: promptMinMinutes,
  );

  group('with the overtime policy', () {
    late _Workday workday;

    void policy(OvertimeRules? value) =>
        when(() => workday.getOvertimeRules(any())).thenAnswer(
          (_) async => value == null
              ? const Result<OvertimeRules>.failure(NetworkFailure())
              : Result<OvertimeRules>.success(value),
        );

    setUpAll(() {
      registerFallbackValue(WorkRequestKind.overtime);
      registerFallbackValue(const PageRequest());
      registerFallbackValue(WorkRequestInput(date: day, reason: ''));
      registerFallbackValue(day);
    });
    setUp(() {
      workday = _Workday();
      policy(rules());
    });

    void requests(Result<PaginatedResponse<WorkRequest>> result) =>
        when(() => workday.getRequests(any(), page: any(named: 'page')))
            .thenAnswer((_) async => result);

    Result<PaginatedResponse<WorkRequest>> page(List<WorkRequest> items) =>
        Result<PaginatedResponse<WorkRequest>>.success(
          PaginatedResponse<WorkRequest>(
            items: items,
            pageNumber: 1,
            pageSize: 100,
            totalCount: items.length,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          ),
        );

    Future<void> checkOut(WidgetTester tester) async {
      await tester.pumpWidget(
        ProviderScope(
          retry: (_, _) => null,
          overrides: [
            workdayRepositoryProvider.overrideWithValue(workday),
            todayAttendanceControllerProvider.overrideWith(
              () => _Today(record()),
            ),
          ],
          child: ScreenUtilInit(
            designSize: AppSizes.designSize,
            builder: (_, _) => MaterialApp(
              theme: AppTheme.light,
              home: Scaffold(
                body: Consumer(
                  builder: (BuildContext context, WidgetRef ref, _) {
                    ref.watch(todayAttendanceControllerProvider);
                    return Column(
                      children: <Widget>[
                        TextButton(
                          onPressed: () =>
                              OvertimePrompt.afterCheckOut(context, ref),
                          child: const Text('go'),
                        ),
                        if (OvertimePrompt.watchMissing(ref, record()) != null)
                          const Text('button'),
                      ],
                    );
                  },
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('go'));
      await tester.pumpAndSettle();
    }

    testWidgets('the form opens filled in and sends the request', (
      WidgetTester tester,
    ) async {
      requests(page(<WorkRequest>[]));
      when(() => workday.create(any(), any()))
          .thenAnswer((_) async => const Result<void>.success(null));
      await checkOut(tester);
      expect(find.text('17:00'), findsOneWidget);
      expect(find.text('21:00'), findsOneWidget);
      expect(find.text('Not now'), findsOneWidget);

      await tester.enterText(
        find.byKey(const ValueKey<String>('request-reason')),
        'Month end',
      );
      await tester.ensureVisible(find.text('Submit'));
      await tester.tap(find.text('Submit'));
      await tester.pumpAndSettle();
      final WorkRequestInput sent =
          verify(() => workday.create(WorkRequestKind.overtime, captureAny()))
                  .captured
                  .single
              as WorkRequestInput;
      expect((sent.date, sent.from, sent.to), (day, '17:00', '21:00'));
      expect(find.text('Submit'), findsNothing);
    });

    for (final (String name, OvertimeRules? value, bool opens, bool button)
        in <(String, OvertimeRules?, bool, bool)>[
          ('everything on', rules(), true, true),
          ('no prompt', rules(promptAfterCheckOut: false), false, true),
          ('no button', rules(showMissingRequest: false), true, false),
          ('not eligible', rules(isEligible: false), false, false),
          ('exactly enough', rules(promptMinMinutes: 240), true, true),
          ('too short', rules(promptMinMinutes: 241), false, false),
          ('policy unreadable', null, false, false),
        ]) {
      testWidgets('the policy decides what is offered: $name', (
        WidgetTester tester,
      ) async {
        requests(page(<WorkRequest>[]));
        policy(value);
        await checkOut(tester);
        expect(find.text('Submit'), opens ? findsOneWidget : findsNothing);
        expect(
          find.text('button', skipOffstage: false),
          button ? findsOneWidget : findsNothing,
        );
      });
    }

    testWidgets('nothing opens when the day already has a request', (
      WidgetTester tester,
    ) async {
      requests(
        page(<WorkRequest>[
          WorkRequest(id: 1, date: day, status: 'Rejected', reason: 'x'),
        ]),
      );
      await checkOut(tester);
      expect(find.text('Submit'), findsNothing);
    });

    testWidgets('nothing opens when the requests cannot be read', (
      WidgetTester tester,
    ) async {
      requests(
        const Result<PaginatedResponse<WorkRequest>>.failure(NetworkFailure()),
      );
      await checkOut(tester);
      expect(find.text('Submit'), findsNothing);
      expect(tester.takeException(), isNull);
    });
  });
}
