import 'package:flutter_riverpod/misc.dart' show ProviderOrFamily;
import 'package:hr_employee_app/core/providers/protected_photo_providers.dart';
import 'package:hr_employee_app/core/widgets/wide_detail.dart';
import 'package:hr_employee_app/features/attendance/presentation/providers/attendance_controllers.dart';
import 'package:hr_employee_app/features/auth/presentation/providers/password_controllers.dart';
import 'package:hr_employee_app/features/dashboard/presentation/providers/dashboard_controller.dart';
import 'package:hr_employee_app/features/grievance/presentation/providers/grievance_controllers.dart';
import 'package:hr_employee_app/features/leave/presentation/providers/leave_controllers.dart';
import 'package:hr_employee_app/features/notifications/presentation/providers/notification_controllers.dart';
import 'package:hr_employee_app/features/payslip/presentation/providers/payslip_controllers.dart';
import 'package:hr_employee_app/features/profile/presentation/providers/profile_controllers.dart';

/// Everything kept in memory for the person who is signed in: what was loaded,
/// and what they chose or were sending.
///
/// These providers live as long as the app, so without clearing them the next
/// person on the same phone would read the last one's pay and leave. A new one
/// that outlives its screen belongs here, unless it is about the phone rather
/// than the person. What is loaded needs `autoDispose` with `ref.keepAlive()`:
/// only such a provider can be removed, any other keeps showing its old value
/// while it loads again. `session_data_test.dart` checks both.
final List<ProviderOrFamily> sessionDataProviders = <ProviderOrFamily>[
  protectedPhotoProvider,
  wideDetailProvider,
  // Dashboard and profile
  dashboardControllerProvider,
  profileControllerProvider,
  editProfileControllerProvider,
  profilePhotoControllerProvider,
  changePasswordControllerProvider,
  // Attendance
  todayAttendanceControllerProvider,
  attendanceLocationRulesProvider,
  attendancePeriodProvider,
  attendanceHistoryControllerProvider,
  attendanceSummaryProvider,
  attendanceDetailProvider,
  punchControllerProvider,
  // Leave
  leaveTypesProvider,
  leaveBalancesProvider,
  leaveRequestHistoryProvider,
  leaveRequestYearProvider,
  leaveRequestDetailProvider,
  applyLeaveControllerProvider,
  cancelLeaveControllerProvider,
  // Payslips
  payslipsControllerProvider,
  payslipDetailProvider,
  payslipDownloadControllerProvider,
  // Grievances
  grievanceOptionsProvider,
  grievanceStatusFilterProvider,
  myGrievancesControllerProvider,
  grievanceDetailProvider,
  grievanceFormControllerProvider,
  grievanceActionsControllerProvider,
  // Notifications
  unreadOnlyFilterProvider,
  notificationsControllerProvider,
  unreadNotificationCountProvider,
  notificationByIdProvider,
];
