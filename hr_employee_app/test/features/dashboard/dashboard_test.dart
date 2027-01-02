import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/widgets/app_page_loader.dart';
import 'package:hr_employee_app/features/announcements/domain/announcement.dart';
import 'package:hr_employee_app/features/announcements/presentation/announcement_providers.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_policy.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_rules.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_record.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_status.dart';
import 'package:hr_employee_app/features/attendance/presentation/providers/attendance_providers.dart';
import 'package:hr_employee_app/features/dashboard/data/models/dashboard_summary_model.dart';
import 'package:hr_employee_app/features/dashboard/domain/entities/dashboard_summary.dart';
import 'package:hr_employee_app/features/dashboard/domain/repositories/dashboard_repository.dart';
import 'package:hr_employee_app/features/dashboard/domain/usecases/get_dashboard_summary_usecase.dart';
import 'package:hr_employee_app/features/dashboard/presentation/providers/dashboard_controller.dart';
import 'package:hr_employee_app/features/dashboard/presentation/providers/dashboard_providers.dart';
import 'package:hr_employee_app/features/dashboard/presentation/screens/dashboard_screen.dart';
import 'package:hr_employee_app/features/leave/domain/entities/leave_type.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mocktail/mocktail.dart';

import '../../helpers/test_doubles.dart';

class _Repository implements DashboardRepository {
  _Repository(this.summary);

  DashboardSummary summary;
  Failure? failure;
  int reads = 0;

  /// Holds the answer back, so the page stays on its first load.
  Completer<void>? gate;

  @override
  Future<Result<DashboardSummary>> getSummary() async {
    reads++;
    await gate?.future;
    return failure == null
        ? Result<DashboardSummary>.success(summary)
        : Result<DashboardSummary>.failure(failure!);
  }
}

LeaveBalance _balance(
  String name, {
  required double entitled,
  required double remaining,
  double pending = 0,
  String? code,
}) => LeaveBalance(
  leaveTypeId: name,
  leaveTypeName: name,
  year: 2026,
  code: code,
  entitledDays: entitled,
  remainingDays: remaining,
  pendingDays: pending,
);

void main() {
  final DateTime today = DateTime(2026, 11, 20);
  const EmployeeHeadline headline = EmployeeHeadline(
    employeeId: 'EMP-00421',
    fullName: 'Aye Chan Moe',
    department: 'Finance',
    designation: 'Senior Accountant',
  );
  final TodayAttendance checkedIn = TodayAttendance(
    attendanceDate: today,
    status: AttendanceStatus.present,
    checkInAt: DateTime(2026, 11, 20, 9, 20),
    isLateArrival: true,
  );

  setUpAll(registerCommonFallbacks);

  group('what the API sends', () {
    test('the summary is read with its parts', () {
      final DashboardSummary summary = DashboardSummaryModel.fromJson(
        <String, dynamic>{
          'profile': <String, dynamic>{
            'employeeId': 'EMP-00421',
            'fullName': 'Aye Chan Moe',
          },
          'todayAttendance': <String, dynamic>{
            'attendanceDate': '2026-11-20',
            'status': 'OnLeave',
          },
          'recentNotifications': <Map<String, dynamic>>[
            <String, dynamic>{
              'id': 'n-1',
              'title': 'Leave approved',
              'createdAt': '2026-11-20T02:00:00Z',
            },
          ],
          'unreadNotificationCount': 3,
        },
      ).toEntity();

      expect(summary.todayAttendance?.attendanceDate, today);
      expect(summary.todayAttendance?.status, AttendanceStatus.onLeave);
      expect(summary.recentNotifications.single.title, 'Leave approved');
      expect(summary.hasUnreadNotifications, isTrue);
      expect(summary.leaveBalances, isEmpty);
    });
  });

  group('rules', () {
    test('the punch offered follows the state of the day', () {
      CheckInAvailability of(TodayAttendance a) => a.availability;

      expect(
        of(checkedIn.copyWith(checkInAt: null)),
        CheckInAvailability.canCheckIn,
      );
      expect(of(checkedIn), CheckInAvailability.canCheckOut);
      expect(
        of(checkedIn.copyWith(checkOutAt: DateTime(2026, 11, 20, 18))),
        CheckInAvailability.completed,
      );
      for (final AttendanceStatus off in <AttendanceStatus>[
        AttendanceStatus.onLeave,
        AttendanceStatus.holiday,
        AttendanceStatus.weeklyOff,
      ]) {
        expect(
          of(checkedIn.copyWith(status: off)),
          CheckInAvailability.notRequired,
        );
      }
    });

    test('the leave running low comes first, no entitlement last', () async {
      final _Repository repository = _Repository(
        DashboardSummary(
          profile: headline,
          leaveBalances: <LeaveBalance>[
            _balance('Unpaid', entitled: 0, remaining: 0),
            _balance('Medical', entitled: 30, remaining: 20),
            _balance('Casual', entitled: 6, remaining: 2),
            _balance('Annual', entitled: 10, remaining: 2),
          ],
        ),
      );
      final DashboardSummary summary = (await GetDashboardSummaryUseCase(
        repository,
      )()).requireValue;

      expect(
        summary.leaveBalances.map((LeaveBalance b) => b.leaveTypeName),
        <String>['Annual', 'Casual', 'Medical', 'Unpaid'],
      );
    });

    test('the headline counts everyday leave only', () {
      final DashboardSummary summary = DashboardSummary(
        profile: headline,
        leaveBalances: <LeaveBalance>[
          _balance('Annual', code: 'AL', entitled: 10, remaining: 4.5),
          _balance('Casual', code: 'CL', entitled: 6, remaining: 2),
          _balance('Maternity', code: 'MAT', entitled: 98, remaining: 98),
        ],
      );
      expect(summary.totalRemainingLeaveDays, 6.5);
    });
  });

  group('controller', () {
    test('the unread badge never goes below zero', () async {
      final ProviderContainer container = ProviderContainer(
        overrides: [
          dashboardRepositoryProvider.overrideWithValue(
            _Repository(
              const DashboardSummary(
                profile: headline,
                unreadNotificationCount: 2,
              ),
            ),
          ),
        ],
      );
      addTearDown(container.dispose);
      container.listen(dashboardControllerProvider, (_, _) {});
      await container.read(dashboardControllerProvider.future);
      final DashboardController controller = container.read(
        dashboardControllerProvider.notifier,
      );
      int unread() => container
          .read(dashboardControllerProvider)
          .requireValue
          .unreadNotificationCount;

      controller.decrementUnreadCount();
      expect(unread(), 1);
      controller.decrementUnreadCount(5);
      expect(unread(), 0);
    });
  });

  group('screen', () {
    late _Repository repository;
    late MockAttendanceRepository attendance;

    setUp(() {
      repository = _Repository(
        DashboardSummary(
          profile: headline,
          unreadNotificationCount: 120,
          leaveBalances: <LeaveBalance>[
            _balance(
              'Annual Leave',
              code: 'AL',
              entitled: 10,
              remaining: 4,
              pending: 1,
            ),
          ],
        ),
      );
      attendance = MockAttendanceRepository();
      when(
        attendance.getToday,
      ).thenAnswer((_) async => const Result<AttendanceRecord?>.success(null));
      when(attendance.getLocationRules).thenAnswer(
        (_) async => const Result<AttendanceLocationRules>.success(
          AttendanceLocationRules(policy: AttendanceLocationPolicy.disabled),
        ),
      );
    });

    Future<void> pump(
      WidgetTester tester, {
      Size size = const Size(600, 2000),
      bool settle = true,
    }) async {
      tester.view.physicalSize = size * 3;
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      // Reduced motion: the punch button breathes forever otherwise, and
      // pumpAndSettle would never return.
      tester.platformDispatcher.accessibilityFeaturesTestValue =
          const FakeAccessibilityFeatures(disableAnimations: true);
      addTearDown(
        tester.platformDispatcher.clearAccessibilityFeaturesTestValue,
      );

      GoRoute stub(String path, String name) =>
          GoRoute(path: path, name: name, builder: (_, _) => Text('at $name'));
      final GoRouter router = GoRouter(
        initialLocation: '/home',
        routes: <RouteBase>[
          GoRoute(
            path: '/home',
            name: RouteNames.dashboard,
            builder: (_, _) => const DashboardScreen(),
          ),
          stub('/payslip', RouteNames.payslip),
          stub('/apply', RouteNames.applyLeave),
        ],
      );
      addTearDown(router.dispose);

      await tester.pumpWidget(
        ProviderScope(
          retry: (_, _) => null,
          overrides: [
            appConfigProvider.overrideWithValue(testConfig),
            appLoggerProvider.overrideWithValue(silentLogger()),
            dashboardRepositoryProvider.overrideWithValue(repository),
            attendanceRepositoryProvider.overrideWithValue(attendance),
            locationServiceProvider.overrideWithValue(MockLocationService()),
            latestAnnouncementsProvider.overrideWith(
              (_) async => const <Announcement>[],
            ),
          ],
          child: ScreenUtilInit(
            designSize: AppSizes.designSize,
            builder: (_, _) =>
                MaterialApp.router(theme: AppTheme.light, routerConfig: router),
          ),
        ),
      );
      if (settle) {
        await tester.pumpAndSettle();
      } else {
        await tester.pump();
      }
    }

    testWidgets('shows the day, the leave left and the unread count', (
      WidgetTester tester,
    ) async {
      await pump(tester);
      expect(find.text('Aye Chan Moe'), findsOneWidget);
      expect(find.text("You haven't checked in yet"), findsOneWidget);
      expect(find.text('99+'), findsOneWidget);
      expect(find.text('4 / 10'), findsOneWidget);
      expect(find.text('Awaiting approval'), findsOneWidget);
      expect(find.text('No notifications'), findsOneWidget);
    });

    testWidgets('checks in and moves on to check out', (
      WidgetTester tester,
    ) async {
      when(() => attendance.checkIn(any())).thenAnswer(
        (_) async => Result<AttendanceRecord>.success(
          TestData.attendance(
            date: today,
            checkInAt: DateTime(2026, 11, 20, 9, 2),
          ),
        ),
      );
      await pump(tester);
      await tester.tap(find.byIcon(Icons.fingerprint_rounded));
      await tester.pumpAndSettle();

      verify(() => attendance.checkIn(any())).called(1);
      expect(find.text('9:02 AM'), findsOneWidget);
      expect(find.text("You're checked in · have a good day"), findsOneWidget);
      // Applied in place, without a second read of the dashboard.
      expect(repository.reads, 1);
    });

    testWidgets('a refused check-in says why and changes nothing', (
      WidgetTester tester,
    ) async {
      when(() => attendance.checkIn(any())).thenAnswer(
        (_) async => const Result<AttendanceRecord>.failure(
          ConflictFailure('You already checked in.'),
        ),
      );
      await pump(tester);
      await tester.tap(find.byIcon(Icons.fingerprint_rounded));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));

      expect(find.text('You already checked in.'), findsOneWidget);
      expect(find.text("You haven't checked in yet"), findsOneWidget);
    });

    testWidgets('a late arrival is flagged', (WidgetTester tester) async {
      repository.summary = repository.summary.copyWith(
        todayAttendance: checkedIn,
      );
      await pump(tester);
      expect(find.text("You're checked in · late today"), findsOneWidget);
      expect(find.text('Late'), findsOneWidget);
    });

    testWidgets('a day off offers no punch', (WidgetTester tester) async {
      repository.summary = repository.summary.copyWith(
        todayAttendance: TodayAttendance(
          attendanceDate: today,
          status: AttendanceStatus.holiday,
        ),
      );
      await pump(tester);
      await tester.tap(find.text('Day off'));
      await tester.pumpAndSettle();
      expect(find.text('No attendance needed today'), findsOneWidget);
      verifyNever(() => attendance.checkIn(any()));
    });

    testWidgets('opens payslips and the leave form', (
      WidgetTester tester,
    ) async {
      await pump(tester);
      await tester.tap(find.text('Apply leave'));
      await tester.pumpAndSettle();
      expect(find.text('at ${RouteNames.applyLeave}'), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
      await pump(tester);
      await tester.tap(find.text('Payslips'));
      await tester.pumpAndSettle();
      expect(find.text('at ${RouteNames.payslip}'), findsOneWidget);
    });

    testWidgets('shows why it could not load, and tries again', (
      WidgetTester tester,
    ) async {
      repository.failure = const NetworkFailure();
      await pump(tester);
      expect(find.text(const NetworkFailure().message), findsOneWidget);

      repository.failure = null;
      await tester.tap(find.textContaining(RegExp('again|Retry')).last);
      await tester.pumpAndSettle();
      expect(find.text('Aye Chan Moe'), findsOneWidget);
    });

    // A 360 x 806 phone less its navigation bar, and the same phone with the
    // keyboard still closing after sign-in.
    for (final Size size in const <Size>[Size(360, 742), Size(360, 642)]) {
      testWidgets('the first load fits a ${size.width.round()} x '
          '${size.height.round()} screen', (WidgetTester tester) async {
        repository.gate = Completer<void>();
        await pump(tester, size: size, settle: false);
        expect(find.byType(AppPageLoader), findsOneWidget);
        expect(tester.takeException(), isNull);

        // Lets the loader's timer go before the test ends.
        await tester.pumpWidget(const SizedBox.shrink());
      });
    }
  });
}
