import 'package:hr_employee_app/core/utils/date_formatter.dart';

/// Whether the pay date has come. A payslip can be read as soon as HR approves
/// the payroll, which is often some days before.
bool isPayDateReached(DateTime payDate, {DateTime? now}) {
  final DateTime today = now ?? DateTime.now();
  return !payDate.isAfter(DateTime(today.year, today.month, today.day));
}

/// `Paid 30 Nov 2026`, or `Pay date 31 Dec 2026` while that is still to come.
String payDateLine(DateTime payDate, {DateTime? now}) =>
    '${isPayDateReached(payDate, now: now) ? 'Paid' : 'Pay date'} '
    '${DateFormatter.dayMonthYear(payDate)}';
