import 'package:freezed_annotation/freezed_annotation.dart';

part 'unpaid_day.freezed.dart';

/// What became of a day of approved leave that the "sandwich" rule found: leave
/// on both sides of a holiday or weekend.
enum UnpaidDayOutcome {
  /// Payroll deducts it.
  unpaid,

  /// An approver kept it paid, with a reason.
  waived,

  /// It stays paid, because the payroll of its month was finished.
  monthClosed,

  /// A value this version does not know.
  unknown,
}

/// A day of approved leave the rule found.
@freezed
abstract class UnpaidDay with _$UnpaidDay {
  const factory UnpaidDay({
    required DateTime date,
    required UnpaidDayOutcome outcome,
    String? reason,
  }) = _UnpaidDay;
}

/// A day that becomes unpaid because of a request that is not approved yet.
@freezed
abstract class UnpaidDayForecast with _$UnpaidDayForecast {
  const factory UnpaidDayForecast({
    required DateTime date,

    /// Set when the day belongs to other leave of the employee.
    String? applicationNo,

    /// The day stays paid, because the payroll of its month is finished.
    @Default(false) bool isMonthClosed,
  }) = _UnpaidDayForecast;
}
