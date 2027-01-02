import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/features/leave/data/models/leave_models.dart';
import 'package:hr_employee_app/features/leave/data/models/unpaid_day_models.dart';
import 'package:hr_employee_app/features/leave/domain/entities/apply_deadline.dart';
import 'package:hr_employee_app/features/leave/domain/entities/leave_status.dart';
import 'package:hr_employee_app/features/leave/domain/entities/leave_type.dart';
import 'package:hr_employee_app/features/leave/domain/entities/unpaid_day.dart';
import 'package:hr_employee_app/features/leave/presentation/providers/leave_controllers.dart';
import 'package:hr_employee_app/features/leave/presentation/providers/leave_providers.dart';
import 'package:hr_employee_app/features/leave/presentation/screens/apply_leave_screen.dart';
import 'package:hr_employee_app/features/leave/presentation/screens/leave_detail_screen.dart';
import 'package:hr_employee_app/features/leave/presentation/widgets/leave_request_tile.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mocktail/mocktail.dart';

import '../../../helpers/test_doubles.dart';

const String _warning = 'May become unpaid if this is approved';

Map<String, dynamic> _requestJson({Object? unpaidDays}) => <String, dynamic>{
  'id': '1',
  'leaveTypeId': '1',
  'leaveTypeName': 'Annual Leave',
  'startDate': '2027-01-08',
  'endDate': '2027-01-08',
  'status': 'Approved',
  'appliedAt': '2027-01-02T03:00:00Z',
  'totalDays': 1,
  'unpaidDays': ?unpaidDays,
};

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
  });

  setUp(
    () => when(
      () => repository.getApplyDeadline(
        leaveTypeId: any(named: 'leaveTypeId'),
        startDate: any(named: 'startDate'),
        endDate: any(named: 'endDate'),
        dayPortion: any(named: 'dayPortion'),
      ),
    ).thenAnswer((_) async => const Result<ApplyDeadline?>.success(null)),
  );

  void answer(Result<List<UnpaidDayForecast>> result) => when(
    () => repository.previewUnpaidDays(
      leaveTypeId: any(named: 'leaveTypeId'),
      startDate: any(named: 'startDate'),
      endDate: any(named: 'endDate'),
      dayPortion: any(named: 'dayPortion'),
    ),
  ).thenAnswer((_) async => result);

  /// Wider than a phone: the test font is wider than the one of the app.
  Future<void> show(WidgetTester tester, Widget screen) async {
    tester.view
      ..physicalSize = const Size(520 * 3, 1600 * 3)
      ..devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          appConfigProvider.overrideWithValue(testConfig),
          leaveRepositoryProvider.overrideWithValue(repository),
          leaveRequestDetailProvider('1').overrideWith(
            (Ref ref) async => LeaveRequestModel.fromJson(
              _requestJson(
                unpaidDays: <Map<String, dynamic>>[
                  <String, dynamic>{'date': '2027-01-08', 'outcome': 'Unpaid'},
                  <String, dynamic>{
                    'date': '2027-01-11',
                    'outcome': 'Waived',
                    'reason': 'Family emergency',
                  },
                ],
              ),
            ).toEntity(),
          ),
        ],
        child: ScreenUtilInit(
          designSize: const Size(520, 844),
          builder: (_, _) => MaterialApp(theme: AppTheme.light, home: screen),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  /// Opens the form for the type and takes today, the day the picker offers.
  Future<void> fillIn(WidgetTester tester) async {
    await show(tester, const ApplyLeaveScreen(initialLeaveTypeId: '1'));
    await tester.tap(find.text('Select date').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
  }

  group('the answer of the server', () {
    test('a request without the field has no unpaid days', () {
      expect(
        LeaveRequestModel.fromJson(_requestJson()).toEntity().unpaidDays,
        isEmpty,
      );
    });

    test('an outcome of a newer server does not lose the day', () {
      expect(
        UnpaidDayModels.days(<Map<String, dynamic>>[
          <String, dynamic>{'date': '2027-01-08', 'outcome': 'MonthClosed'},
          <String, dynamic>{'date': '2027-01-11', 'outcome': 'Something'},
          <String, dynamic>{'date': null, 'outcome': 'Unpaid'},
        ]),
        <UnpaidDay>[
          UnpaidDay(
            date: DateTime(2027, 1, 8),
            outcome: UnpaidDayOutcome.monthClosed,
          ),
          UnpaidDay(
            date: DateTime(2027, 1, 11),
            outcome: UnpaidDayOutcome.unknown,
          ),
        ],
      );
    });
  });

  testWidgets('the form warns of the days before the request is sent', (
    WidgetTester tester,
  ) async {
    answer(
      Result<List<UnpaidDayForecast>>.success(<UnpaidDayForecast>[
        UnpaidDayForecast(
          date: DateTime(2027, 1, 8),
          applicationNo: 'LV-2027-0001',
        ),
        UnpaidDayForecast(date: DateTime(2026, 12, 31), isMonthClosed: true),
      ]),
    );

    await fillIn(tester);

    expect(find.text(_warning), findsOneWidget);
    expect(
      find.text(
        '${DateFormatter.weekdayDayMonth(DateTime(2027, 1, 8))} · LV-2027-0001',
      ),
      findsOneWidget,
    );
    expect(find.textContaining('stays paid'), findsOneWidget);
    final DateTime now = DateTime.now();
    final DateTime today = DateTime(now.year, now.month, now.day);
    verify(
      () => repository.previewUnpaidDays(
        leaveTypeId: '1',
        startDate: today,
        endDate: today,
        dayPortion: LeaveDayPortion.fullDay,
      ),
    ).called(1);
  });

  testWidgets('no warning without such days, or without an answer', (
    WidgetTester tester,
  ) async {
    answer(const Result<List<UnpaidDayForecast>>.failure(UnexpectedFailure()));
    await fillIn(tester);
    expect(find.text(_warning), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('the request shows its days and why one was kept paid', (
    WidgetTester tester,
  ) async {
    await show(tester, const LeaveDetailScreen(leaveRequestId: '1'));

    expect(find.text('Leave around days off'), findsOneWidget);
    expect(find.text('Unpaid'), findsOneWidget);
    expect(find.text('Kept paid: Family emergency'), findsOneWidget);
  });

  group('the list marks leave that is not paid', () {
    Future<void> row(
      WidgetTester tester,
      num totalDays,
      List<String> outcomes,
    ) => show(
      tester,
      Scaffold(
        body: LeaveRequestRow(
          request: LeaveRequestModel.fromJson(<String, dynamic>{
            ..._requestJson(
              unpaidDays: <Map<String, dynamic>>[
                for (final (int i, String outcome) in outcomes.indexed)
                  <String, dynamic>{
                    'date': '2027-01-0${i + 4}',
                    'outcome': outcome,
                  },
              ],
            ),
            'totalDays': totalDays,
          }).toEntity(),
          onTap: () {},
        ),
      ),
    );

    testWidgets('all of it', (WidgetTester tester) async {
      await row(tester, 1, <String>['Unpaid']);
      expect(find.text('Unpaid'), findsOneWidget);
      expect(find.text('Approved'), findsOneWidget);
    });

    testWidgets('a part of it', (WidgetTester tester) async {
      await row(tester, 3, <String>['Unpaid', 'Waived']);
      expect(find.text('1 day unpaid'), findsOneWidget);
    });

    testWidgets('not when every day is paid', (WidgetTester tester) async {
      await row(tester, 2, <String>['Waived', 'MonthClosed']);
      expect(find.textContaining('npaid'), findsNothing);
    });
  });
}
