import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/exceptions/app_exception.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/storage/preferences_service.dart';
import 'package:hr_employee_app/features/auth/presentation/providers/auth_controller.dart';
import 'package:hr_employee_app/features/payslip/data/repositories/payslip_repository_impl.dart';
import 'package:hr_employee_app/features/payslip/presentation/providers/payslip_providers.dart';
import 'package:hr_employee_app/features/payslip/presentation/screens/payslip_detail_screen.dart';
import 'package:hr_employee_app/features/payslip/presentation/screens/payslip_screen.dart';
import 'package:hr_employee_app/shared/helpers/currency_formatter.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../helpers/test_doubles.dart';
import 'payslip_test_helpers.dart';

/// Any figure of a thousand or more, e.g. `640,000`.
final Finder _anyAmount = find.textContaining(RegExp(r'\d,\d{3}'));

void main() {
  late FakePayslipSource source;
  late FakePayslipStore store;
  late InMemoryPreferencesService preferences;

  setUp(() {
    source = FakePayslipSource();
    store = FakePayslipStore();
    preferences = InMemoryPreferencesService();
  });

  Future<void> pump(WidgetTester tester, {String at = '/payslips'}) async {
    // Tall, so every card is built.
    tester.view.physicalSize = const Size(1200, 6000);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    // The test font is about twice as wide as the app's; without this the
    // take-home legend overflows here and not on a phone.
    tester.platformDispatcher.textScaleFactorTestValue = 0.8;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);

    final GoRouter router = GoRouter(
      initialLocation: at,
      routes: <RouteBase>[
        GoRoute(
          path: '/payslips',
          name: RouteNames.payslip,
          builder: (_, _) => const PayslipScreen(),
          routes: <RouteBase>[
            GoRoute(
              path: ':${RouteParams.payslipId}',
              name: RouteNames.payslipDetail,
              builder: (_, GoRouterState state) => PayslipDetailScreen(
                payslipId: state.pathParameters[RouteParams.payslipId]!,
              ),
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
          preferencesServiceProvider.overrideWithValue(preferences),
          currentUserProvider.overrideWithValue(TestData.user),
          payslipRepositoryProvider.overrideWithValue(
            PayslipRepositoryImpl(
              remote: source,
              logger: silentLogger(),
              documentStore: store,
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

  Future<void> reveal(WidgetTester tester) async {
    await tester.tap(find.byTooltip('Show amounts'));
    await tester.pumpAndSettle();
  }

  group('list', () {
    testWidgets('hides every amount until the eye is tapped', (
      WidgetTester tester,
    ) async {
      source.rows = <Map<String, dynamic>>[
        payslipSummaryJson(),
        payslipSummaryJson(id: 'ps-10', month: 10, netPay: 900000),
      ];
      await pump(tester);

      expect(_anyAmount, findsNothing);
      expect(find.text(CurrencyFormatter.masked), findsNWidgets(2));

      await reveal(tester);
      expect(find.text('K 640,000'), findsOneWidget);
      expect(find.text('K 900,000'), findsOneWidget);
    });

    testWidgets('is not paid before the pay date', (WidgetTester tester) async {
      final int next = DateTime.now().year + 1;
      source
        ..rows = <Map<String, dynamic>>[payslipSummaryJson(year: next)]
        ..detail = <String, dynamic>{
          ...payslipDetailJson(),
          'payDate': '$next-11-28',
        };
      await pump(tester);

      expect(find.text('Pay date 28 Nov $next'), findsOneWidget);
      expect(find.textContaining('Paid'), findsNothing);

      await tester.tap(find.text('View payslip'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Pay date 28 Nov $next'), findsOneWidget);
      expect(find.textContaining('Paid 28'), findsNothing);
    });

    testWidgets('is paid from the pay date on', (WidgetTester tester) async {
      final DateTime today = DateTime.now();
      source.rows = <Map<String, dynamic>>[
        <String, dynamic>{
          ...payslipSummaryJson(),
          'payDate': DateFormat('yyyy-MM-dd').format(today),
        },
      ];
      await pump(tester);

      expect(find.text('Paid'), findsOneWidget);
    });

    testWidgets('remembers that the amounts were shown', (
      WidgetTester tester,
    ) async {
      await pump(tester);
      await reveal(tester);

      // A new start of the app with the same preferences.
      await tester.pumpWidget(const SizedBox.shrink());
      await pump(tester);
      expect(find.text('K 640,000'), findsOneWidget);
    });

    testWidgets('puts the newest first whatever order the API sends', (
      WidgetTester tester,
    ) async {
      source.rows = <Map<String, dynamic>>[
        payslipSummaryJson(id: 'ps-9', month: 9),
        payslipSummaryJson(),
        payslipSummaryJson(id: 'ps-10', month: 10),
      ];
      await pump(tester);

      expect(find.text('LATEST · NOVEMBER 2026'), findsOneWidget);
      expect(find.text('2 payslips'), findsOneWidget);
      expect(
        tester.getTopLeft(find.text('October 2026')).dy,
        lessThan(tester.getTopLeft(find.text('September 2026')).dy),
      );
    });

    testWidgets('shows one year at a time', (WidgetTester tester) async {
      source.rows = <Map<String, dynamic>>[
        payslipSummaryJson(),
        payslipSummaryJson(id: 'old', year: 2025, month: 12),
      ];
      await pump(tester);
      expect(find.text('LATEST · NOVEMBER 2026'), findsOneWidget);

      await tester.tap(find.byTooltip('Choose year'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('2025').last);
      await tester.pumpAndSettle();

      expect(find.text('LATEST · DECEMBER 2025'), findsOneWidget);
      expect(find.text('LATEST · NOVEMBER 2026'), findsNothing);
    });

    testWidgets('loads older payslips on request', (WidgetTester tester) async {
      source.rows = <Map<String, dynamic>>[
        for (int month = 12; month >= 1; month--)
          payslipSummaryJson(id: 'a$month', month: month),
        payslipSummaryJson(id: 'old', year: 2025, month: 12),
      ];
      await pump(tester);
      expect(find.text('11 payslips'), findsOneWidget);

      await tester.tap(find.text('Load older payslips'));
      await tester.pumpAndSettle();
      expect(find.text('Load older payslips'), findsNothing);

      await tester.tap(find.byTooltip('Choose year'));
      await tester.pumpAndSettle();
      expect(find.text('2025'), findsOneWidget);
    });

    testWidgets('says so when there is none', (WidgetTester tester) async {
      source.rows = <Map<String, dynamic>>[];
      await pump(tester);
      expect(find.text('No payslips yet'), findsOneWidget);
    });

    testWidgets('shows why it could not load', (WidgetTester tester) async {
      source.listError = const ForbiddenException('Payslips are not for you.');
      await pump(tester);
      expect(find.text('Payslips are not for you.'), findsOneWidget);
    });

    testWidgets('offers the PDF only when it is published', (
      WidgetTester tester,
    ) async {
      source.rows = <Map<String, dynamic>>[
        payslipSummaryJson(isPdfAvailable: false),
      ];
      await pump(tester);
      expect(find.byTooltip('Download PDF'), findsNothing);
    });

    testWidgets('a PDF that cannot be opened says why', (
      WidgetTester tester,
    ) async {
      source.downloadError = const NotFoundException('The PDF is gone.');
      await pump(tester);
      await tester.tap(find.byTooltip('Download PDF'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));
      expect(find.text('The PDF is gone.'), findsOneWidget);
    });
  });

  group('detail', () {
    testWidgets('opens from the list, still hidden', (
      WidgetTester tester,
    ) async {
      await pump(tester);
      await tester.tap(find.text('View payslip'));
      await tester.pumpAndSettle();

      expect(find.byType(PayslipDetailScreen), findsOneWidget);
      expect(find.text('Basic salary'), findsOneWidget);
      expect(_anyAmount, findsNothing);
    });

    testWidgets('shows the figures the API sent', (WidgetTester tester) async {
      await pump(tester, at: '/payslips/ps-11');
      await reveal(tester);

      expect(find.text('K 640,000'), findsOneWidget); // net pay
      expect(find.text('K 650,000'), findsNWidgets(2)); // gross, and its total
      expect(find.text('K 600,000'), findsOneWidget);
      expect(find.text('K 50,000'), findsOneWidget);
      expect(find.text('- K 6,000'), findsOneWidget);
      expect(find.text('- K 4,000'), findsOneWidget);
      expect(find.text('- K 10,000'), findsOneWidget);
      expect(find.text('Prorated, 20 of 30 days'), findsOneWidget);
      expect(find.textContaining('do not add up'), findsNothing);
    });

    testWidgets('explains the days, overtime and payment', (
      WidgetTester tester,
    ) async {
      await pump(tester, at: '/payslips/ps-11');

      expect(find.text('Part month: paid for 20 of 30 days.'), findsOneWidget);
      expect(find.text('1–30 Nov 2026'), findsOneWidget);
      expect(find.text('1.5'), findsOneWidget); // unpaid days
      expect(find.text('2 h 30 min'), findsOneWidget);
      expect(find.text('Sample Bank •••• 4821'), findsOneWidget);
      expect(find.text(TestData.user.employeeId), findsOneWidget);
    });

    testWidgets('a cash payslip shows no bank', (WidgetTester tester) async {
      source.detail = <String, dynamic>{
        ...payslipDetailJson(),
        'paymentMethod': 'Cash',
      };
      await pump(tester, at: '/payslips/ps-11');
      expect(find.text('Cash'), findsOneWidget);
      expect(find.textContaining('4821'), findsNothing);
    });

    testWidgets('warns when the lines do not add up', (
      WidgetTester tester,
    ) async {
      source.detail = <String, dynamic>{
        ...payslipDetailJson(),
        'netPay': 700000,
      };
      await pump(tester, at: '/payslips/ps-11');
      expect(find.textContaining('do not add up'), findsOneWidget);
    });

    testWidgets('downloads and opens the PDF', (WidgetTester tester) async {
      await pump(tester, at: '/payslips/ps-11');
      await tester.tap(find.text('Download PDF'));
      await tester.pumpAndSettle();
      expect(store.opened, <String>['/private/payslip-ps-11.pdf']);
    });
  });
}
