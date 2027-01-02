import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:intl/intl.dart';

import 'e2e_app.dart';

/// `2026-12-26`, as the API writes a day.
String dateText(DateTime day) => DateFormat('yyyy-MM-dd').format(day);

/// The days the requests in [rows] are for.
Set<String> datesOf(List<Json> rows) => <String>{
  for (final Json row in rows) '${row['date']}',
};

/// Casual leave, or another type without a document while less than a day of it
/// is left: in January half a day is all that has been earned.
Future<Json> leaveTypeForADay(E2eApp app) async {
  final Map<String, num> left = <String, num>{
    for (final Json b in await app.getList(
      ApiEndpoints.leaveBalances,
      <String, dynamic>{'year': DateTime.now().year},
    ))
      '${b['leaveTypeId']}': b['remainingDays'] as num,
  };
  final List<Json> types = <Json>[
    for (final Json t in await app.getList(ApiEndpoints.leaveTypes))
      if ((left['${t['id']}'] ?? 0) >= 1 && t['requiresAttachment'] != true) t,
  ];
  return types.firstWhere(
    (Json t) => t['code'] == 'CL',
    orElse: () => types.first,
  );
}

/// The first working day after today, this year, without leave on it.
Future<DateTime?> freeWorkingDay(E2eApp app, List<Json> requests) async {
  final DateTime now = DateTime.now();
  for (int week = 0; week < 6; week++) {
    final DateTime monday = DateTime(
      now.year,
      now.month,
      now.day - (now.weekday - 1) + week * 7,
    );
    final Json schedule = await app.getObject(
      ApiEndpoints.schedule,
      <String, dynamic>{'weekStart': dateText(monday)},
    );
    for (final Json row in asRows(schedule['days'])) {
      final DateTime day = DateTime.parse('${row['date']}');
      final bool isTaken = requests.any(
        (Json r) =>
            const <String>['Pending', 'Approved'].contains(r['status']) &&
            !day.isBefore(DateTime.parse('${r['startDate']}')) &&
            !day.isAfter(DateTime.parse('${r['endDate']}')),
      );
      if (row['kind'] == 'Shift' &&
          day.isAfter(now) &&
          day.year == now.year &&
          !isTaken) {
        return day;
      }
    }
  }
  return null;
}

/// A day of this month the employee came to work, not in [taken].
Future<DateTime?> workedDay(E2eApp app, {required Set<String> taken}) async {
  final DateTime now = DateTime.now();
  final List<Json> days = await app.getAll(
    ApiEndpoints.attendanceHistory,
    <String, dynamic>{
      'fromDate': dateText(DateTime(now.year, now.month)),
      'toDate': dateText(now),
    },
  );
  for (final Json day in days) {
    final String date = '${day['attendanceDate']}';
    if (day['status'] == 'Present' &&
        day['checkOutAt'] != null &&
        date != dateText(now) &&
        !taken.contains(date)) {
      return DateTime.parse(date);
    }
  }
  return null;
}
