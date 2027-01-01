import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/widgets/app_button.dart';
import 'package:hr_employee_app/features/leave/domain/entities/unpaid_day.dart';
import 'package:hr_employee_app/features/performance/data/models/scorecard_models.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/features/team/data/team_repository_impl.dart';
import 'package:hr_employee_app/features/team/domain/team.dart';
import 'package:hr_employee_app/features/team/presentation/team_leave_detail_screen.dart';
import 'package:hr_employee_app/features/team/presentation/team_providers.dart';
import 'package:hr_employee_app/features/team/presentation/team_request_screen.dart';
import 'package:hr_employee_app/features/team/presentation/team_screens.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mocktail/mocktail.dart';

import '../../helpers/test_doubles.dart';

class _MockTeam extends Mock implements TeamRepository {}

final TeamRequest _request = TeamRequest(
  id: 7,
  employeeName: 'Test Employee',
  employeeCode: 'EMP-T',
  title: 'Annual Leave',
  detail: '1 day(s)',
  start: DateTime(2026, 6, 10),
  end: DateTime(2026, 6, 10),
  reason: 'Test',
  rowVersion: 'AAA=',
);

void main() {
  late _MockTeam team;

  setUpAll(() {
    registerFallbackValue(TeamRequestKind.leave);
    registerFallbackValue(_request);
  });

  setUp(() {
    team = _MockTeam();
    when(() => team.getRequests(any())).thenAnswer(
      (_) async => Result<List<TeamRequest>>.success(<TeamRequest>[_request]),
    );
    when(
      () => team.getSummary(),
    ).thenAnswer((_) async => const Result<TeamSummary>.success(TeamSummary()));
    when(() => team.getUnpaidDays(any())).thenAnswer(
      (_) async =>
          const Result<List<UnpaidDayForecast>>.success(<UnpaidDayForecast>[]),
    );
    when(
      () => team.decide(
        any(),
        any(),
        approve: any(named: 'approve'),
        remarks: any(named: 'remarks'),
      ),
    ).thenAnswer((_) async => const Result<void>.success(null));
  });

  Future<void> show(
    WidgetTester tester,
    Widget screen, {
    AppLanguage language = AppLanguage.english,
  }) async {
    tester.view
      ..physicalSize = const Size(1170, 2532)
      ..devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          appConfigProvider.overrideWithValue(testConfig),
          teamRepositoryProvider.overrideWithValue(team),
        ],
        child: ScreenUtilInit(
          designSize: const Size(390, 844),
          builder: (_, _) => MaterialApp(
            theme: AppTheme.light,
            builder: (_, Widget? child) =>
                AppLanguageScope(language: language, child: child!),
            home: screen,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('the manager sees which days an approval makes unpaid', (
    WidgetTester tester,
  ) async {
    const String warning = 'Will become unpaid when you approve';
    final TeamRequestScreen screen = TeamRequestScreen(
      kind: TeamRequestKind.leave,
      request: _request,
    );
    await show(tester, screen);
    expect(find.text(warning), findsNothing);

    when(() => team.getUnpaidDays(7)).thenAnswer(
      (_) async => Result<List<UnpaidDayForecast>>.success(<UnpaidDayForecast>[
        UnpaidDayForecast(date: DateTime(2026, 6, 10)),
      ]),
    );
    await tester.pumpWidget(const SizedBox.shrink());
    await show(tester, screen);
    expect(find.text(warning), findsOneWidget);

    when(() => team.getUnpaidDays(7)).thenAnswer(
      (_) async =>
          const Result<List<UnpaidDayForecast>>.failure(UnexpectedFailure()),
    );
    await tester.pumpWidget(const SizedBox.shrink());
    await show(tester, screen);
    expect(
      find.text('Could not check whether days become unpaid.'),
      findsOneWidget,
    );
    expect(find.text('Approve'), findsOneWidget);
  });

  testWidgets('only leave is asked for unpaid days', (
    WidgetTester tester,
  ) async {
    await show(
      tester,
      TeamRequestScreen(kind: TeamRequestKind.overtime, request: _request),
    );
    verifyNever(() => team.getUnpaidDays(any()));
  });

  testWidgets('the leave of the team shows its unpaid days, in Burmese too', (
    WidgetTester tester,
  ) async {
    await show(
      tester,
      TeamLeaveDetailScreen(
        leave: TeamLeave(
          employeeName: 'Test Employee',
          leaveType: 'Annual Leave',
          status: 'Approved',
          start: DateTime(2027, 1, 8),
          end: DateTime(2027, 1, 8),
          isHalfDay: false,
          unpaidDays: <UnpaidDay>[
            UnpaidDay(
              date: DateTime(2027, 1, 8),
              outcome: UnpaidDayOutcome.unpaid,
            ),
          ],
        ),
      ),
      language: AppLanguage.myanmar,
    );
    expect(find.text('လစာမရ'), findsOneWidget);
  });

  testWidgets('rejecting needs a reason', (WidgetTester tester) async {
    await show(
      tester,
      TeamRequestScreen(kind: TeamRequestKind.leave, request: _request),
    );

    await tester.tap(find.text('Reject'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Reject').last);
    await tester.pumpAndSettle();
    expect(find.text('A reason is required.'), findsOneWidget);
    verifyNever(
      () => team.decide(
        any(),
        any(),
        approve: any(named: 'approve'),
        remarks: any(named: 'remarks'),
      ),
    );

    await tester.enterText(
      find.byKey(const ValueKey<String>('decision-remarks')),
      'Too short notice',
    );
    await tester.tap(find.widgetWithText(FilledButton, 'Reject').last);
    await tester.pumpAndSettle();
    verify(
      () => team.decide(
        TeamRequestKind.leave,
        _request,
        approve: false,
        remarks: 'Too short notice',
      ),
    ).called(1);
  });

  testWidgets('the list shows each request short, without answer buttons', (
    WidgetTester tester,
  ) async {
    await show(tester, const TeamRequestsScreen(kind: TeamRequestKind.leave));

    expect(find.text('Test Employee'), findsOneWidget);
    expect(find.text('Annual Leave'), findsOneWidget);
    expect(find.text('Approve'), findsNothing);
    expect(find.text('Reject'), findsNothing);
  });

  testWidgets('approving may go without remarks', (WidgetTester tester) async {
    await show(
      tester,
      TeamRequestScreen(kind: TeamRequestKind.leave, request: _request),
    );

    await tester.tap(find.text('Approve'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Approve').last);
    await tester.pumpAndSettle();

    verify(() => team.decide(TeamRequestKind.leave, _request, approve: true))
        .called(1);
  });

  testWidgets('a refused decision says why and reads the list again', (
    WidgetTester tester,
  ) async {
    when(
      () => team.decide(
        any(),
        any(),
        approve: any(named: 'approve'),
        remarks: any(named: 'remarks'),
      ),
    ).thenAnswer(
      (_) async => const Result<void>.failure(
        ConflictFailure('This request was already decided.'),
      ),
    );
    await show(
      tester,
      TeamRequestScreen(kind: TeamRequestKind.leave, request: _request),
    );

    await tester.tap(find.text('Approve'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Approve').last);
    await tester.pumpAndSettle();

    expect(find.text('This request was already decided.'), findsOneWidget);
  });

  testWidgets('a review step shows the wait on its own button', (
    WidgetTester tester,
  ) async {
    const TeamReviewDetail review = TeamReviewDetail(
      employeeName: 'Ei Mon Kyaw',
      card: Scorecard(
        summary: ScorecardSummary(
          id: 3,
          periodName: 'Q4',
          status: ScorecardStatus.submitted,
          itemCount: 0,
        ),
        periodStatus: 'Active',
        rowVersion: 'v1',
        canEdit: false,
        items: <ScorecardItem>[],
        history: <ReviewAction>[],
      ),
    );
    final Completer<Result<TeamReviewDetail>> answer =
        Completer<Result<TeamReviewDetail>>();
    when(
      () => team.getReview(3),
    ).thenAnswer((_) async => const Result<TeamReviewDetail>.success(review));
    when(() => team.review(review, ReviewStep.start))
        .thenAnswer((_) => answer.future);
    await show(tester, const TeamReviewScreen(scorecardId: 3));

    AppButton button(String label) => tester.widget<AppButton>(
      find.byWidgetPredicate((Widget w) => w is AppButton && w.label == label),
    );
    await tester.tap(find.text('Start review'));
    await tester.pump();
    expect(button('Start review').isLoading, isTrue);
    for (final String other in <String>['Approve', 'Return', 'Reject']) {
      expect(button(other).isLoading, isFalse, reason: other);
      expect(button(other).isEnabled, isFalse, reason: other);
    }

    answer.complete(const Result<TeamReviewDetail>.success(review));
    await tester.pumpAndSettle();
    expect(button('Approve').isEnabled, isTrue);
  });

  testWidgets('a manager sees only what they may do', (
    WidgetTester tester,
  ) async {
    when(() => team.getSummary()).thenAnswer(
      (_) async => const Result<TeamSummary>.success(
        TeamSummary(directReports: 1, canApproveLeave: true, pendingLeave: 3),
      ),
    );
    await show(tester, const TeamScreen());

    expect(find.text('Leave requests'), findsOneWidget);
    expect(find.text('3'), findsOneWidget);
    expect(find.text('Overtime requests'), findsNothing);
    expect(find.text('KPI reviews'), findsNothing);
  });

  testWidgets('is shown in Myanmar when chosen', (WidgetTester tester) async {
    await show(
      tester,
      TeamRequestScreen(kind: TeamRequestKind.leave, request: _request),
      language: AppLanguage.myanmar,
    );
    expect(find.text('ခွင့်ပြုရန်'), findsOneWidget);
  });

  test('reads the server\'s answers', () {
    final TeamSummary summary = TeamRepositoryImpl.summaryFromJson(
      <String, dynamic>{
        'directReports': 2,
        'canApproveLeave': false,
        'canApproveAttendance': true,
        'canReviewKpi': false,
        'pendingOvertime': 4,
      },
    );
    expect(summary.isManager, isTrue);
    expect(summary.pending, 4);
    expect(const TeamSummary(directReports: 3).isManager, isFalse);
  });

  test('only the manager stage can be acted on', () {
    bool waits(String status) => TeamReviewDetail(
      employeeName: 'Test',
      card: ScorecardModels.answer(<String, dynamic>{
        'canEdit': false,
        'scorecard': <String, dynamic>{
          'id': 1,
          'itemCount': 0,
          'status': status,
          'rowVersion': 'AAA=',
          'items': <Object>[],
          'history': <Object>[],
        },
      }),
    ).isWaiting;
    expect(waits('Submitted'), isTrue);
    expect(waits('Finalized'), isFalse);
  });
}
