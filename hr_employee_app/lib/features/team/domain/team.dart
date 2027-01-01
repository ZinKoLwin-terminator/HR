import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/features/leave/domain/entities/unpaid_day.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';

/// What the signed-in person may do for their direct reports, and how much
/// waits for them. The server decides it, and checks again on every action.
class TeamSummary {
  const TeamSummary({
    this.directReports = 0,
    this.canApproveLeave = false,
    this.canApproveAttendance = false,
    this.canReviewKpi = false,
    this.pendingLeave = 0,
    this.pendingAdjustments = 0,
    this.pendingOvertime = 0,
    this.pendingReviews = 0,
  });

  final int directReports;
  final bool canApproveLeave;
  final bool canApproveAttendance;
  final bool canReviewKpi;
  final int pendingLeave;
  final int pendingAdjustments;
  final int pendingOvertime;
  final int pendingReviews;

  bool get isManager => canApproveLeave || canApproveAttendance || canReviewKpi;

  int get pending =>
      pendingLeave + pendingAdjustments + pendingOvertime + pendingReviews;
}

enum TeamRequestKind {
  leave('leave'),
  adjustment('adjustment'),
  overtime('overtime');

  const TeamRequestKind(this.wire);

  final String wire;
}

/// A request waiting for a decision.
class TeamRequest {
  const TeamRequest({
    required this.id,
    required this.employeeName,
    required this.employeeCode,
    required this.title,
    required this.detail,
    required this.start,
    required this.end,
    required this.reason,
    required this.rowVersion,
  });

  final int id;
  final String employeeName;
  final String employeeCode;
  final String title;
  final String detail;
  final DateTime start;
  final DateTime end;
  final String reason;
  final String rowVersion;
}

class TeamAttendance {
  const TeamAttendance({
    required this.employeeName,
    required this.employeeCode,
    required this.status,
    required this.lateMinutes,
    this.checkIn,
    this.checkOut,
  });

  final String employeeName;
  final String employeeCode;
  final String status;
  final int lateMinutes;
  final String? checkIn;
  final String? checkOut;
}

class TeamLeave {
  const TeamLeave({
    required this.employeeName,
    required this.leaveType,
    required this.status,
    required this.start,
    required this.end,
    required this.isHalfDay,
    this.applicationNo = '',
    this.employeeCode = '',
    this.days,
    this.reason = '',
    this.appliedOn,
    this.actionedByName,
    this.actionedOn,
    this.approverRemarks,
    this.unpaidDays = const <UnpaidDay>[],
  });

  final String employeeName;
  final String leaveType;

  /// `Submitted`, `Approved`, `Rejected` or `Cancelled`.
  final String status;
  final DateTime start;
  final DateTime end;
  final bool isHalfDay;

  // The rest is for the detail page. An older server does not send it.
  final String applicationNo;
  final String employeeCode;
  final num? days;
  final String reason;
  final DateTime? appliedOn;

  /// Who decided it, when, and what they wrote; null until it is decided.
  final String? actionedByName;
  final DateTime? actionedOn;
  final String? approverRemarks;

  /// The days the sandwich rule found, once approved.
  final List<UnpaidDay> unpaidDays;
}

/// A scorecard waiting for review.
class TeamReview {
  const TeamReview({required this.employeeName, required this.summary});

  final String employeeName;
  final ScorecardSummary summary;
}

class TeamReviewDetail {
  const TeamReviewDetail({required this.employeeName, required this.card});

  final String employeeName;
  final Scorecard card;

  /// The manager stage: only then the reviewer has something to do here. The
  /// HR final review is on the web.
  bool get isWaiting =>
      card.status == ScorecardStatus.submitted ||
      card.status == ScorecardStatus.resubmitted ||
      card.status == ScorecardStatus.underReview;
}

enum ReviewStep {
  start('start'),
  approve('approve'),
  giveBack('return'),
  reject('reject');

  const ReviewStep(this.wire);

  final String wire;

  bool get needsReason => this == giveBack || this == reject;
}

abstract interface class TeamRepository {
  Future<Result<TeamSummary>> getSummary();

  Future<Result<List<TeamRequest>>> getRequests(TeamRequestKind kind);

  /// The days that become unpaid when this leave request is approved now.
  Future<Result<List<UnpaidDayForecast>>> getUnpaidDays(int leaveRequestId);

  Future<Result<void>> decide(
    TeamRequestKind kind,
    TeamRequest request, {
    required bool approve,
    String? remarks,
  });

  Future<Result<List<TeamAttendance>>> getAttendance(DateTime date);

  Future<Result<List<TeamLeave>>> getLeave(DateTime from, DateTime to);

  Future<Result<PaginatedResponse<TeamReview>>> getReviews(PageRequest page);

  Future<Result<TeamReviewDetail>> getReview(int id);

  Future<Result<TeamReviewDetail>> review(
    TeamReviewDetail review,
    ReviewStep step, {
    String? comment,
    num? rating,
  });

  Future<Result<void>> openEvidence(KpiAttachment attachment);
}
