/// Route names and paths.
///
/// Names are used for navigation (`context.goNamed(...)`) because they survive
/// a path change; paths are declared here too so the router and any deep-link
/// handling agree on one spelling.
abstract final class RouteNames {
  static const String splash = 'splash';
  static const String login = 'login';
  static const String forgotPassword = 'forgotPassword';
  static const String resetPassword = 'resetPassword';

  static const String dashboard = 'dashboard';

  static const String attendance = 'attendance';
  static const String attendanceDetail = 'attendanceDetail';

  static const String leave = 'leave';
  static const String applyLeave = 'applyLeave';
  static const String leaveDetail = 'leaveDetail';
  static const String leaveRequests = 'leaveRequests';

  static const String payslip = 'payslip';
  static const String payslipDetail = 'payslipDetail';

  static const String profile = 'profile';
  static const String editProfile = 'editProfile';
  static const String changePassword = 'changePassword';
  static const String services = 'services';

  static const String grievances = 'grievances';
  static const String newGrievance = 'newGrievance';
  static const String grievanceDetail = 'grievanceDetail';
  static const String editGrievance = 'editGrievance';

  static const String fines = 'fines';
  static const String announcements = 'announcements';
  static const String announcementDetail = 'announcementDetail';
  static const String scorecards = 'scorecards';
  static const String workRequests = 'workRequests';
  static const String schedule = 'schedule';
  static const String documents = 'documents';
  static const String team = 'team';
  static const String teamRequests = 'teamRequests';
  static const String teamRequestDetail = 'teamRequestDetail';
  static const String teamAttendance = 'teamAttendance';
  static const String teamLeave = 'teamLeave';
  static const String teamLeaveDetail = 'teamLeaveDetail';
  static const String teamReviews = 'teamReviews';
  static const String teamReview = 'teamReview';
  static const String scorecard = 'scorecard';

  static const String notifications = 'notifications';
  static const String notificationDetail = 'notificationDetail';
}

/// Absolute and relative paths.
///
/// Branch roots are absolute; screens pushed on top of a branch use a
/// relative segment so they stack inside that branch and keep the bottom
/// navigation bar visible where that is intended.
abstract final class RoutePaths {
  static const String splash = '/';
  static const String login = '/login';
  static const String forgotPassword = '/forgot-password';
  static const String resetPassword = '/reset-password';

  static const String dashboard = '/dashboard';
  static const String notifications = '/notifications';

  /// Relative to [notifications].
  static const String notificationDetail = ':notificationId';

  static const String attendance = '/attendance';

  /// Relative to [attendance].
  static const String attendanceDetail = ':attendanceId';

  static const String leave = '/leave';

  /// Relative to [leave].
  static const String applyLeave = 'apply';

  /// Relative to [leave].
  static const String leaveDetail = 'request/:leaveRequestId';

  /// Relative to [leave]. Every request for a year, grouped by month.
  static const String leaveRequests = 'requests';

  static const String payslip = '/payslip';

  /// Relative to [payslip].
  static const String payslipDetail = ':payslipId';

  static const String profile = '/profile';

  /// Relative to [profile].
  static const String editProfile = 'edit';

  /// Relative to [profile].
  static const String changePassword = 'change-password';

  /// Branch root behind the tab bar's centre button. The self-service pages
  /// below are relative to it.
  static const String services = '/services';

  /// Relative to [services].
  static const String workRequests = 'requests';
  static const String schedule = 'schedule';
  static const String documents = 'documents';
  static const String fines = 'fines';
  static const String announcements = 'announcements';

  /// Relative to [announcements].
  static const String announcementDetail = ':announcementId';
  static const String team = 'team';

  /// Relative to [team].
  static const String teamRequests = 'requests/:teamKind';

  /// Relative to [teamRequests].
  static const String teamRequestDetail = 'detail';
  static const String teamAttendance = 'attendance';
  static const String teamLeave = 'leave';

  /// Relative to [teamLeave].
  static const String teamLeaveDetail = 'detail';
  static const String teamReviews = 'reviews';

  /// Relative to [teamReviews].
  static const String teamReview = ':scorecardId';

  /// Relative to [services]. The employee's own KPI scorecards.
  static const String scorecards = 'kpis';

  /// Relative to [scorecards].
  static const String scorecard = ':scorecardId';

  /// Relative to [services]. The employee's own grievances.
  static const String grievances = 'grievances';

  /// Relative to [grievances].
  static const String newGrievance = 'new';

  /// Relative to [grievances].
  static const String grievanceDetail = ':grievanceId';

  /// Relative to [grievanceDetail].
  static const String editGrievance = 'edit';
}

/// Path parameter names, so the router and the screens cannot disagree.
abstract final class RouteParams {
  static const String attendanceId = 'attendanceId';
  static const String leaveRequestId = 'leaveRequestId';

  /// Query parameter preselecting a leave type on the apply form.
  static const String leaveTypeId = 'type';
  static const String payslipId = 'payslipId';
  static const String announcementId = 'announcementId';
  static const String notificationId = 'notificationId';
  static const String grievanceId = 'grievanceId';
  static const String scorecardId = 'scorecardId';
  static const String teamKind = 'teamKind';

  /// Query parameter carrying the email through the password reset flow.
  static const String email = 'email';

  /// Query parameter carrying the reset token from the emailed link.
  static const String token = 'token';
}
