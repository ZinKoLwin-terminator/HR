/// Every path the app calls, relative to `AppConfig.apiBaseUrl`.
///
/// No URL is written anywhere else in the codebase: changing a route means
/// changing exactly one line here. Paths that take an identifier are exposed
/// as functions so the id cannot be concatenated incorrectly at the call site.
///
/// The contract these paths implement is documented in
/// `docs/api_contracts.md`. The mobile API (`mobile-api/` in this repository)
/// serves all of them under `/api/v1`, grievances included, except
/// [resetPassword] (the reset mail links to the web app) and [registerDevice]
/// (no push provider yet). [forgotPassword] mails that web reset link.
abstract final class ApiEndpoints {
  /// Answers 204 to anyone. Called once at launch to open the connection.
  static const String ping = '/ping';

  // --- Authentication -------------------------------------------------
  static const String login = '/auth/login';
  static const String refreshToken = '/auth/refresh';
  static const String logout = '/auth/logout';
  static const String forgotPassword = '/auth/forgot-password';

  /// Asks an administrator to set a new password (employee ID or phone number).
  static const String requestPasswordReset = '/auth/request-password-reset';
  static const String resetPassword = '/auth/reset-password';
  static const String changePassword = '/auth/change-password';

  /// Paths that must never carry an `Authorization` header, and that the
  /// interceptor must not attempt to retry after a token refresh.
  static const Set<String> unauthenticated = <String>{
    login,
    refreshToken,
    forgotPassword,
    requestPasswordReset,
    resetPassword,
  };

  // --- Dashboard ------------------------------------------------------
  static const String dashboardSummary = '/dashboard/summary';

  // --- Attendance -----------------------------------------------------
  static const String attendanceToday = '/attendance/today';
  static const String attendanceCheckIn = '/attendance/check-in';
  static const String attendanceCheckOut = '/attendance/check-out';
  static const String attendanceLocationPolicy = '/attendance/location-policy';
  static const String attendanceHistory = '/attendance/history';
  static const String attendanceSummary = '/attendance/summary';

  static String attendanceById(String id) => '/attendance/$id';

  // --- Leave ----------------------------------------------------------
  static const String leaveTypes = '/leave/types';
  static const String leaveBalances = '/leave/balances';
  static const String leaveRequests = '/leave/requests';
  static const String leaveUnpaidDays = '/leave/unpaid-days';
  static const String leaveApplyDeadline = '/leave/apply-deadline';

  static String leaveRequestById(String id) => '/leave/requests/$id';

  static String cancelLeaveRequest(String id) => '/leave/requests/$id/cancel';

  // --- Payslip --------------------------------------------------------
  static const String payslips = '/payslips';

  static String payslipById(String id) => '/payslips/$id';

  static String payslipPdf(String id) => '/payslips/$id/pdf';

  // --- Announcements (for the caller; api_contracts.md §15) -------------
  static const String announcements = '/announcements';
  static String announcement(int id) => '/announcements/$id';
  static String announcementRead(int id) => '/announcements/$id/read';
  static String announcementAcknowledge(int id) =>
      '/announcements/$id/acknowledge';
  static String announcementFile(int fileId) => '/announcements/files/$fileId';

  // --- Fines (the employee's own; api_contracts.md §14) ----------------
  static const String fines = '/fines';
  static const String fineTotals = '/fines/totals';

  // --- Profile --------------------------------------------------------
  static const String myProfile = '/employees/me';
  static const String myContact = '/employees/me/contact';
  static const String myEmergencyContact = '/employees/me/emergency-contact';
  static const String myPhoto = '/employees/me/photo';

  // --- Grievances (the employee's own; see docs/api_contracts.md §10) --
  static const String grievanceOptions = '/grievances/options';
  static const String myGrievances = '/grievances/my';

  static String myGrievanceById(int id) => '/grievances/my/$id';

  static String submitMyGrievance(int id) => '/grievances/my/$id/submit';

  static String myGrievanceMessages(int id) => '/grievances/my/$id/messages';

  static String markMyGrievanceSeen(int id) => '/grievances/my/$id/seen';

  // --- Requests, roster and documents (api_contracts.md §12) ------------
  static const String attendanceAdjustments = '/attendance-adjustments';
  static const String overtime = '/overtime';
  static const String overtimeLimits = '/overtime/limits';
  static const String schedule = '/schedule';
  static const String holidays = '/holidays';
  static const String myDocuments = '/employees/me/documents';

  static String myGrievanceAttachments(int id) =>
      '/grievances/my/$id/attachments';

  static String myGrievanceAttachment(int id) =>
      '/grievances/my/attachments/$id';

  // --- Team, for managers (api_contracts.md §13) -------------------------
  static const String teamSummary = '/team/summary';
  static const String teamAttendance = '/team/attendance';
  static const String teamLeave = '/team/leave';
  static const String teamReviews = '/team/reviews';

  static String teamRequests(String kind) => '/team/requests/$kind';

  static String teamUnpaidDays(int id) =>
      '/team/requests/leave/$id/unpaid-days';

  static String teamDecision(String kind, int id, String decision) =>
      '/team/requests/$kind/$id/$decision';

  static String teamReview(int id) => '/team/reviews/$id';

  static String teamReviewStep(int id, String step) =>
      '/team/reviews/$id/$step';

  static String teamEvidence(int id) => '/team/reviews/attachments/$id';

  // --- Performance (the employee's own KPIs; see api_contracts.md §11) -
  static const String scorecards = '/performance/scorecards';

  static String scorecardById(int id) => '/performance/scorecards/$id';

  static String scorecardResults(int id) =>
      '/performance/scorecards/$id/results';

  static String submitScorecard(int id) => '/performance/scorecards/$id/submit';

  static String kpiItemAttachments(int itemId) =>
      '/performance/scorecard-items/$itemId/attachments';

  static String kpiAttachment(int id) => '/performance/attachments/$id';

  // --- Notifications --------------------------------------------------
  static const String notifications = '/notifications';
  static const String unreadNotificationCount = '/notifications/unread-count';
  static const String markAllNotificationsRead = '/notifications/read-all';
  static const String registerDevice = '/devices/register';

  static String markNotificationRead(String id) => '/notifications/$id/read';
}

/// Query-string parameter names, kept in one place for the same reason as the
/// paths above.
abstract final class ApiQueryKeys {
  static const String pageNumber = 'pageNumber';
  static const String pageSize = 'pageSize';
  static const String fromDate = 'fromDate';
  static const String toDate = 'toDate';
  static const String year = 'year';
  static const String month = 'month';
  static const String status = 'status';
  static const String onlyUnread = 'onlyUnread';
}

/// Header names used by the client.
abstract final class ApiHeaders {
  static const String authorization = 'Authorization';
  static const String accept = 'Accept';
  static const String contentType = 'Content-Type';
  static const String idempotencyKey = 'Idempotency-Key';
  static const String appVersion = 'X-App-Version';
  static const String platform = 'X-Platform';
  static const String deviceId = 'X-Device-Id';
}
