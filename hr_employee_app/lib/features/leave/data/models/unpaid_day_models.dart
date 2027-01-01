import 'package:hr_employee_app/core/network/api_client.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/features/leave/domain/entities/unpaid_day.dart';

/// Reads the unpaid days of the API (`docs/api_contracts.md` §5). A server that
/// does not send them has none, and a day without a readable date is left out.
abstract final class UnpaidDayModels {
  static List<UnpaidDay> days(Object? data) => <UnpaidDay>[
    for (final (Map<String, dynamic> json, DateTime date) in _dated(data))
      UnpaidDay(
        date: date,
        outcome: switch (json['outcome']) {
          'Unpaid' => UnpaidDayOutcome.unpaid,
          'Waived' => UnpaidDayOutcome.waived,
          'MonthClosed' => UnpaidDayOutcome.monthClosed,
          _ => UnpaidDayOutcome.unknown,
        },
        reason: json['reason'] as String?,
      ),
  ];

  static List<UnpaidDayForecast> forecasts(Object? data) => <UnpaidDayForecast>[
    for (final (Map<String, dynamic> json, DateTime date) in _dated(data))
      UnpaidDayForecast(
        date: date,
        applicationNo: json['applicationNo'] as String?,
        isMonthClosed: json['monthClosed'] == true,
      ),
  ];

  static Iterable<(Map<String, dynamic>, DateTime)> _dated(Object? data) sync* {
    if (data == null) {
      return;
    }
    for (final Map<String, dynamic> json in Decode.objectList(data)) {
      if (DateFormatter.parseApiDate('${json['date']}')
          case final DateTime date) {
        yield (json, date);
      }
    }
  }
}
