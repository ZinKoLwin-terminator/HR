import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/exceptions/app_exception.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/services/file_picker_service.dart';
import 'package:hr_employee_app/features/leave/presentation/providers/leave_providers.dart';
import 'package:hr_employee_app/features/performance/data/datasources/performance_mock_datasource.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/features/performance/presentation/providers/performance_providers.dart';
import 'package:hr_employee_app/features/performance/presentation/screens/my_scorecards_screen.dart';
import 'package:hr_employee_app/features/performance/presentation/screens/scorecard_screen.dart';
import 'package:material_ui/material_ui.dart';

import '../../helpers/test_doubles.dart';

/// The mock source, recording writes and failing on demand.
class _Source extends PerformanceMockDataSource {
  ScorecardResults? saved;
  int submits = 0;
  AppException? failSave;

  @override
  Future<Scorecard> saveResults(
    int id,
    String rowVersion,
    ScorecardResults results,
  ) {
    saved = results;
    return failSave == null
        ? super.saveResults(id, rowVersion, results)
        : Future<Scorecard>.error(failSave!);
  }

  @override
  Future<Scorecard> submit(int id, String rowVersion) {
    submits++;
    return super.submit(id, rowVersion);
  }
}

void main() {
  late _Source source;

  setUp(() => source = _Source());

  Future<void> pump(WidgetTester tester, {String at = '/kpis'}) async {
    // Tall, so every KPI of the form is built.
    tester.view.physicalSize = const Size(1200, 9000);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);

    final GoRouter router = GoRouter(
      initialLocation: at,
      routes: <RouteBase>[
        GoRoute(
          path: '/kpis',
          name: RouteNames.scorecards,
          builder: (_, _) => const MyScorecardsScreen(),
          routes: <RouteBase>[
            GoRoute(
              path: RoutePaths.scorecard,
              name: RouteNames.scorecard,
              builder: (_, GoRouterState state) => ScorecardScreen(
                scorecardId: int.parse(
                  state.pathParameters[RouteParams.scorecardId]!,
                ),
              ),
            ),
          ],
        ),
      ],
    );
    addTearDown(router.dispose);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          appConfigProvider.overrideWithValue(testConfig),
          appLoggerProvider.overrideWithValue(silentLogger()),
          performanceDataSourceProvider.overrideWithValue(source),
          filePickerServiceProvider.overrideWithValue(
            FakeFilePickerService(
              queued: <List<PickedFile>>[
                <PickedFile>[
                  const PickedFile(
                    path: '/tmp/report.pdf',
                    name: 'report.pdf',
                    sizeBytes: 2048,
                  ),
                ],
              ],
            ),
          ),
        ],
        child: ScreenUtilInit(
          designSize: AppSizes.designSize,
          builder: (_, _) =>
              MaterialApp.router(theme: AppTheme.light, routerConfig: router),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  Finder key(String value) => find.byKey(ValueKey<String>(value));

  Future<void> tapText(WidgetTester tester, String text) async {
    await tester.tap(find.text(text).last);
    await tester.pumpAndSettle();
  }

  Future<void> enterAll(WidgetTester tester) async {
    await tester.enterText(key('kpi-actual-11'), '85');
    await tester.tap(key('kpi-choice-12-4'));
    await tester.enterText(key('kpi-actual-13'), '3');
    await tester.tap(key('kpi-choice-14-1'));
    await tester.pumpAndSettle();
  }

  bool submitEnabled(WidgetTester tester) =>
      tester
          .widget<FilledButton>(
            find.ancestor(
              of: find.text('Submit'),
              matching: find.byWidgetPredicate((Widget w) => w is FilledButton),
            ),
          )
          .onPressed !=
      null;

  testWidgets('the list leads to the open scorecard', (tester) async {
    await pump(tester);
    expect(find.text('Current quarter'), findsOneWidget);
    expect(find.textContaining('89.00 · Exceeds Expectations'), findsOneWidget);

    await tapText(tester, 'Continue');

    expect(find.textContaining('4 left.'), findsOneWidget);
    expect(find.text('1. Invoices processed'), findsOneWidget);
  });

  testWidgets('results preview their score and are saved as a draft', (
    tester,
  ) async {
    await pump(tester, at: '/kpis/2');
    expect(submitEnabled(tester), isFalse);

    await enterAll(tester);
    expect(find.textContaining('Preview ≈ 85.00%'), findsOneWidget);
    expect(find.text('89.00'), findsOneWidget);
    expect(find.text('Unsaved changes'), findsOneWidget);
    expect(submitEnabled(tester), isTrue);

    await tester.enterText(key('kpi-comment-11'), 'On track');
    await tapText(tester, 'Save draft');

    expect(source.saved!.items.map((KpiResultInput i) => i.actualValue), <num>[
      85,
      4,
      3,
      1,
    ]);
    expect(source.saved!.items.first.comment, 'On track');
    expect(find.text('Unsaved changes'), findsNothing);
    expect(find.textContaining('Achievement 85.00%'), findsOneWidget);
  });

  testWidgets('a wrong result is not sent', (tester) async {
    await pump(tester, at: '/kpis/2');
    await tester.enterText(key('kpi-actual-11'), 'many');
    await tester.pumpAndSettle();
    await tapText(tester, 'Save draft');

    expect(source.saved, isNull);
    expect(
      find.text('Enter a number with at most 4 decimals.'),
      findsOneWidget,
    );
  });

  testWidgets('submitting saves first, asks, then locks the scorecard', (
    tester,
  ) async {
    await pump(tester, at: '/kpis/2');
    await enterAll(tester);
    await tapText(tester, 'Submit');
    expect(find.textContaining('Estimated score: about 89.00'), findsOneWidget);

    await tapText(tester, 'Submit');

    expect(source.saved, isNotNull);
    expect(source.submits, 1);
    expect(find.text('Save draft'), findsNothing);
    expect(key('kpi-actual-11'), findsNothing);
    expect(find.textContaining('is reviewing your results'), findsOneWidget);
  });

  testWidgets('cancelling the question sends nothing', (tester) async {
    await pump(tester, at: '/kpis/2');
    await enterAll(tester);
    await tapText(tester, 'Submit');
    await tapText(tester, 'Cancel');

    expect(source.saved, isNull);
    expect(source.submits, 0);
  });

  testWidgets('a conflict offers a reload and keeps what is typed', (
    tester,
  ) async {
    source.failSave = const ConflictException(
      'The record changed.',
      statusCode: 409,
    );
    await pump(tester, at: '/kpis/2');
    await tester.enterText(key('kpi-actual-11'), '85');
    await tester.pumpAndSettle();
    await tapText(tester, 'Save draft');
    expect(find.text('Reload'), findsOneWidget);

    await tapText(tester, 'Reload');

    expect(find.text('Reload'), findsNothing);
    expect(
      tester
          .widget<EditableText>(
            find.descendant(
              of: key('kpi-actual-11'),
              matching: find.byType(EditableText),
            ),
          )
          .controller
          .text,
      '85',
    );
  });

  testWidgets('a server refusal is shown on its KPI', (tester) async {
    source.failSave = const ValidationException(
      'Please correct the results.',
      fieldErrors: <String, List<String>>{
        'items[0].actualValue': <String>['That is too high.'],
      },
      statusCode: 400,
    );
    await pump(tester, at: '/kpis/2');
    await tester.enterText(key('kpi-actual-11'), '85');
    await tester.pumpAndSettle();
    await tapText(tester, 'Save draft');
    expect(find.text('That is too high.'), findsOneWidget);

    await tester.enterText(key('kpi-actual-11'), '84');
    await tester.pumpAndSettle();
    expect(find.text('That is too high.'), findsNothing);
  });

  testWidgets('evidence is added and removed without losing typed results', (
    tester,
  ) async {
    await pump(tester, at: '/kpis/2');
    await tester.enterText(key('kpi-actual-11'), '85');
    await tester.pumpAndSettle();
    await tester.tap(key('kpi-evidence-11'));
    await tester.pumpAndSettle();
    expect(find.text('report.pdf (2 KB)'), findsOneWidget);
    expect(find.text('Evidence 1/5'), findsOneWidget);
    expect(find.text('85'), findsOneWidget);

    await tester.tap(find.byTooltip('Remove report.pdf'));
    await tester.pumpAndSettle();
    await tapText(tester, 'Remove');
    expect(find.text('report.pdf (2 KB)'), findsNothing);

    // The next save uses the newest row version.
    await tapText(tester, 'Save draft');
    expect(find.text('Reload'), findsNothing);
  });

  testWidgets('leaving with unsaved results asks first', (tester) async {
    await pump(tester);
    await tapText(tester, 'Continue');
    await tester.enterText(key('kpi-actual-11'), '85');
    await tester.pumpAndSettle();

    await tester.tap(find.byIcon(Icons.arrow_back_rounded));
    await tester.pumpAndSettle();
    expect(find.text('Leave without saving?'), findsOneWidget);
    await tapText(tester, 'Stay');
    expect(find.text('Unsaved changes'), findsOneWidget);

    await tester.tap(find.byIcon(Icons.arrow_back_rounded));
    await tester.pumpAndSettle();
    await tapText(tester, 'Leave');
    expect(find.text('My KPIs'), findsOneWidget);
  });

  testWidgets('a finalized scorecard is read-only with its feedback', (
    tester,
  ) async {
    await pump(tester, at: '/kpis/1');

    expect(find.text('Review feedback'), findsOneWidget);
    expect(find.textContaining('A steady quarter.'), findsOneWidget);
    expect(find.text('Save draft'), findsNothing);
    expect(find.textContaining('Evidence 0/5'), findsNothing);
  });
}
