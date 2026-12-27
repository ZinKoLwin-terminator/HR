import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/features/fines/data/fines_repository_impl.dart';
import 'package:hr_employee_app/features/fines/domain/my_fine.dart';
import 'package:hr_employee_app/features/fines/presentation/fines_providers.dart';
import 'package:hr_employee_app/features/fines/presentation/my_fines_screen.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';
import 'package:material_ui/material_ui.dart';

import '../../helpers/test_doubles.dart';

class _Repository implements FinesRepository {
  _Repository(this.fines, {this.totals});

  final List<MyFine> fines;
  final FineTotals? totals;

  @override
  Future<Result<PaginatedResponse<MyFine>>> getFines({
    required PageRequest page,
  }) async => Result<PaginatedResponse<MyFine>>.success(
    PaginatedResponse<MyFine>(
      items: fines,
      pageNumber: 1,
      pageSize: page.pageSize,
      totalCount: fines.length,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    ),
  );

  @override
  Future<Result<FineTotals>> getTotals() async => totals == null
      ? const Result<FineTotals>.failure(UnexpectedFailure())
      : Result<FineTotals>.success(totals!);
}

void main() {
  final MyFine carried = MyFine(
    id: 2,
    typeName: 'Late arrival',
    date: DateTime(2026, 11, 9),
    amount: 2500,
    state: 'Approved',
    lateMinutes: 20,
    ruleText: '16–30 min: 2,500',
    deducted: 1000,
    remaining: 1500,
  );
  final MyFine waived = MyFine(
    id: 1,
    typeName: 'Uniform',
    date: DateTime(2026, 11, 2),
    amount: 5000,
    state: 'Waived',
    reason: 'No ID card',
    decisionReason: 'Lost and reported',
  );
  const FineTotals totals = FineTotals(
    pending: 300,
    toDeduct: 1500,
    deducted: 1000,
    currencyCode: 'MMK',
  );

  Future<void> pump(
    WidgetTester tester,
    FinesRepository repository, {
    AppLanguage language = AppLanguage.english,
    // The screen opens on this month; the fixed dates below are not in it.
    bool showAll = true,
  }) async {
    // Tall, so every tile is built.
    tester.view.physicalSize = const Size(1200, 4000);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);

    final GoRouter router = GoRouter(
      initialLocation: '/fines',
      routes: <RouteBase>[
        GoRoute(
          path: '/fines',
          name: RouteNames.fines,
          builder: (_, _) => AppLanguageScope(
            language: language,
            child: const MyFinesScreen(),
          ),
        ),
        GoRoute(
          path: '/requests',
          name: RouteNames.workRequests,
          builder: (_, _) => const Text('requests screen'),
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
          finesRepositoryProvider.overrideWithValue(repository),
        ],
        child: ScreenUtilInit(
          designSize: AppSizes.designSize,
          builder: (_, _) =>
              MaterialApp.router(theme: AppTheme.light, routerConfig: router),
        ),
      ),
    );
    await tester.pumpAndSettle();
    if (showAll) {
      await tester.tap(
        find.text(language == AppLanguage.english ? 'All' : 'အားလုံး'),
      );
      await tester.pumpAndSettle();
    }
  }

  test('reads the answers of the API', () {
    final MyFine fine = FinesRepositoryImpl.fineFromJson(<String, dynamic>{
      'id': 7,
      'typeName': 'Late arrival',
      'date': '2026-11-09',
      'amount': 2000,
      'reason': '',
      'lateMinutes': 20,
      'ruleText': '16–30 min: 2,000',
      'state': 'In payroll',
      'deducted': 500.5,
      'remaining': 1499.5,
      'decisionReason': null,
    });
    expect(fine.date, DateTime(2026, 11, 9));
    expect((fine.lateMinutes, fine.state), (20, 'In payroll'));
    expect((fine.deducted, fine.remaining), (500.5, 1499.5));

    final FineTotals read = FinesRepositoryImpl.totalsFromJson(
      <String, dynamic>{
        'pending': 1,
        'toDeduct': 2,
        'deducted': 3,
        'currencyCode': 'MMK',
      },
    );
    expect((read.pending, read.toDeduct, read.deducted), (1, 2, 3));
  });

  testWidgets('shows the totals and why each fine was given', (
    WidgetTester tester,
  ) async {
    await pump(tester, _Repository(<MyFine>[carried, waived], totals: totals));

    expect(find.text('K 1,500'), findsOneWidget); // still to deduct
    expect(find.text('20 min late · 16–30 min: 2,500'), findsOneWidget);
    expect(
      find.text('Deducted K 1,000, still to deduct K 1,500'),
      findsOneWidget,
    );
    expect(find.text('No ID card'), findsOneWidget);
    expect(find.text('Lost and reported'), findsOneWidget);

    await tester.tap(find.text('Ask for a correction'));
    await tester.pumpAndSettle();
    expect(find.text('requests screen'), findsOneWidget);
  });

  testWidgets('opens on this month and switches to last month or all', (
    WidgetTester tester,
  ) async {
    final DateTime now = DateTime.now();
    MyFine inMonth(int id, DateTime date, String type) => MyFine(
      id: id,
      typeName: type,
      date: date,
      amount: 1000,
      state: 'In payroll',
      deducted: 1000,
    );
    await pump(
      tester,
      _Repository(<MyFine>[
        inMonth(2, DateTime(now.year, now.month), 'This month fine'),
        inMonth(1, DateTime(now.year, now.month - 1, 15), 'Last month fine'),
      ], totals: totals),
      showAll: false,
    );

    // This month is the default.
    expect(find.text('This month fine'), findsOneWidget);
    expect(find.text('Last month fine'), findsNothing);

    await tester.ensureVisible(find.text('Last month'));
    await tester.tap(find.text('Last month'));
    await tester.pumpAndSettle();
    expect(find.text('Last month fine'), findsOneWidget);
    expect(find.text('This month fine'), findsNothing);
    expect(find.text('1 fine'), findsOneWidget);

    await tester.ensureVisible(find.text('All'));
    await tester.tap(find.text('All'));
    await tester.pumpAndSettle();
    expect(find.text('This month fine'), findsOneWidget);
    expect(find.text('Last month fine'), findsOneWidget);
  });

  testWidgets('the figures stay in place in a month without fines', (
    WidgetTester tester,
  ) async {
    final DateTime now = DateTime.now();
    await pump(
      tester,
      _Repository(<MyFine>[
        MyFine(
          id: 1,
          typeName: 'Uniform',
          date: DateTime(now.year, now.month),
          amount: 1000,
          state: 'Pending',
        ),
      ], totals: totals),
      showAll: false,
    );
    Rect figures() => tester.getRect(
      find
          .ancestor(
            of: find.text('Still to deduct'),
            matching: find.byType(AppCard),
          )
          .first,
    );
    final Rect before = figures();

    await tester.ensureVisible(find.text('Last month'));
    await tester.tap(find.text('Last month'));
    await tester.pumpAndSettle();
    expect(find.text('No fines in this period.'), findsOneWidget);
    expect(figures().topLeft, before.topLeft);
    expect(figures().width, before.width);
  });

  testWidgets('opens a date range picker from Custom', (
    WidgetTester tester,
  ) async {
    await pump(tester, _Repository(<MyFine>[carried], totals: totals));

    await tester.ensureVisible(find.text('Custom'));
    await tester.tap(find.text('Custom'));
    await tester.pumpAndSettle();
    expect(find.byType(DateRangePickerDialog), findsOneWidget);
  });

  testWidgets('the list stays when the totals fail', (
    WidgetTester tester,
  ) async {
    await pump(tester, _Repository(<MyFine>[waived]));
    expect(find.text('Uniform'), findsOneWidget);
    expect(find.text('5,000'), findsOneWidget);
    expect(find.text('Still to deduct'), findsNothing);
  });

  testWidgets('says so when there is none', (WidgetTester tester) async {
    await pump(tester, _Repository(<MyFine>[], totals: totals));
    expect(find.text('No fines'), findsOneWidget);
    expect(find.text('Ask for a correction'), findsNothing);
  });

  testWidgets('is in Myanmar when chosen', (WidgetTester tester) async {
    await pump(
      tester,
      _Repository(<MyFine>[carried], totals: totals),
      language: AppLanguage.myanmar,
    );
    expect(find.text('ကျွန်ုပ်၏ဒဏ်ငွေ'), findsWidgets);
    expect(find.text('Still to deduct'), findsNothing);
  });
}
