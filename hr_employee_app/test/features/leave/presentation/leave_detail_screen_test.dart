import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/features/leave/domain/entities/leave_request.dart';
import 'package:hr_employee_app/features/leave/domain/entities/leave_status.dart';
import 'package:hr_employee_app/features/leave/presentation/providers/leave_controllers.dart';
import 'package:hr_employee_app/features/leave/presentation/screens/leave_detail_screen.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  // Both ends of a UTC day, so that wherever this runs (but UTC itself) one of
  // the two is another day on the clock of the device.
  for (final DateTime decidedAt in <DateTime>[
    DateTime.utc(2026, 12, 26, 0, 30),
    DateTime.utc(2026, 12, 26, 23, 30),
  ]) {
    testWidgets('shows the day of the decision here, sent as $decidedAt', (
      WidgetTester tester,
    ) async {
      tester.view
        ..physicalSize = const Size(390 * 3, 844 * 3)
        ..devicePixelRatio = 3.0;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            leaveRequestDetailProvider('1').overrideWith(
              (Ref ref) async => LeaveRequest(
                id: '1',
                leaveTypeId: '1',
                leaveTypeName: 'Casual Leave',
                startDate: DateTime(2026, 12, 29),
                endDate: DateTime(2026, 12, 29),
                status: LeaveStatus.rejected,
                appliedAt: DateTime.utc(2026, 12, 20, 6),
                totalDays: 1,
                decidedAt: decidedAt,
                approverName: 'Mya Mya',
              ),
            ),
          ],
          child: ScreenUtilInit(
            designSize: const Size(390, 844),
            builder: (_, _) => MaterialApp(
              theme: AppTheme.light,
              home: const LeaveDetailScreen(leaveRequestId: '1'),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final DateTime here = decidedAt.toLocal();
      expect(
        find.textContaining(
          '${DateFormatter.weekdayDayMonth(here)} ${here.year} · by Mya Mya',
        ),
        findsOneWidget,
      );
    });
  }
}
