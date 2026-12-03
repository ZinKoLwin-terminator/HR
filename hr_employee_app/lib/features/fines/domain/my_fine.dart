import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';

/// A fine of the employee. What a payroll period takes counts only once the
/// period is approved; rejected fines are never sent.
class MyFine {
  const MyFine({
    required this.id,
    required this.typeName,
    required this.date,
    required this.amount,
    required this.state,
    this.reason = '',
    this.lateMinutes,
    this.ruleText = '',
    this.deducted = 0,
    this.remaining = 0,
    this.decisionReason,
  });

  final int id;
  final String typeName;
  final DateTime date;
  final double amount;

  /// `Pending`, `Approved`, `In payroll`, `Deducted` or `Waived`.
  final String state;

  /// HR's reason; empty on a late fine.
  final String reason;

  /// Null for a fine HR entered.
  final int? lateMinutes;

  /// How a late fine was worked out, e.g. `16–30 min: 2,000`.
  final String ruleText;
  final double deducted;
  final double remaining;

  /// The reason of a waiver.
  final String? decisionReason;
}

class FineTotals {
  const FineTotals({
    required this.pending,
    required this.toDeduct,
    required this.deducted,
    required this.currencyCode,
  });

  final double pending;
  final double toDeduct;
  final double deducted;
  final String currencyCode;
}

/// The employee's own fines, newest first. Read only.
abstract interface class FinesRepository {
  Future<Result<PaginatedResponse<MyFine>>> getFines({
    required PageRequest page,
  });

  Future<Result<FineTotals>> getTotals();
}
