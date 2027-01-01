import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';

/// A request of the employee that a manager decides: an attendance correction
/// or overtime. Times are `HH:mm`.
class WorkRequest {
  const WorkRequest({
    required this.id,
    required this.date,
    required this.status,
    required this.reason,
    this.from,
    this.to,
    this.decidedBy,
    this.remarks,
  });

  final int id;
  final DateTime date;

  /// `Pending`, `Approved` or `Rejected`.
  final String status;
  final String reason;

  /// The correct check-in, or the start of the overtime.
  final String? from;

  /// The correct check-out, or the end of the overtime.
  final String? to;
  final String? decidedBy;
  final String? remarks;
}

/// Which kind of [WorkRequest].
enum WorkRequestKind { correction, overtime }

class WorkRequestInput {
  const WorkRequestInput({
    required this.date,
    required this.reason,
    this.from,
    this.to,
  });

  final DateTime date;
  final String reason;
  final String? from;
  final String? to;
}

/// What the employee's overtime policy of a date says about offering to request
/// overtime. HR sets it per policy; the app holds no rules of its own.
class OvertimeRules {
  const OvertimeRules({
    required this.isEligible,
    required this.promptAfterCheckOut,
    required this.showMissingRequest,
    required this.promptMinMinutes,
  });

  /// False when the policy pays the employee no overtime.
  final bool isEligible;

  /// Open the request right after a check-out past the shift end.
  final bool promptAfterCheckOut;

  /// Keep a "Request overtime" action on days nobody requested.
  final bool showMissingRequest;

  /// The least recorded overtime to offer a request for.
  final int promptMinMinutes;
}

/// One day of the roster. [kind] is `Shift`, `Off`, `Holiday`, `Leave` or
/// `NoShift`.
class ScheduleDay {
  const ScheduleDay({
    required this.date,
    required this.kind,
    required this.label,
  });

  final DateTime date;
  final String kind;
  final String label;
}

class Holiday {
  const Holiday({required this.date, required this.name, required this.type});

  final DateTime date;
  final String name;
  final String type;
}

class EmployeeDocument {
  const EmployeeDocument({
    required this.type,
    required this.title,
    required this.fileName,
    required this.uploadedOn,
    this.expiryDate,
  });

  final String type;
  final String title;
  final String fileName;
  final DateTime uploadedOn;
  final DateTime? expiryDate;
}

/// The employee's requests, roster, holidays and documents.
abstract interface class WorkdayRepository {
  Future<Result<PaginatedResponse<WorkRequest>>> getRequests(
    WorkRequestKind kind, {
    required PageRequest page,
  });

  Future<Result<void>> create(WorkRequestKind kind, WorkRequestInput input);

  /// The rules of the overtime policy in force on [date].
  Future<Result<OvertimeRules>> getOvertimeRules(DateTime date);

  /// The week holding [day], from its Monday.
  Future<Result<List<ScheduleDay>>> getSchedule(DateTime day);

  Future<Result<List<Holiday>>> getHolidays(int year);

  Future<Result<List<EmployeeDocument>>> getDocuments();
}

/// Whether [day] falls in the month of [now] (today when omitted).
bool isInCurrentMonth(DateTime day, [DateTime? now]) {
  final DateTime today = now ?? DateTime.now();
  return day.year == today.year && day.month == today.month;
}

/// What is missing in a request, as the text to show; null when it may go.
/// The server checks the rest.
String? workRequestProblem(
  WorkRequestKind kind, {
  required DateTime? date,
  required String? from,
  required String? to,
  required String reason,
  DateTime? now,
}) {
  if (date == null) {
    return 'Choose a date.';
  }
  if (kind == WorkRequestKind.correction && !isInCurrentMonth(date, now)) {
    return 'A correction can only be asked for a day of the current month.';
  }
  if (kind == WorkRequestKind.correction && from == null && to == null) {
    return 'Choose at least one time.';
  }
  if (kind == WorkRequestKind.overtime && (from == null || to == null)) {
    return 'Choose both times.';
  }
  return reason.trim().isEmpty ? 'Give a reason.' : null;
}
