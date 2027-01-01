import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_record.dart';

/// The request the overtime minutes of an attendance record stand for: from
/// the shift end to the check-out. Times are `HH:mm`.
class OvertimeSuggestion {
  const OvertimeSuggestion({
    required this.date,
    required this.from,
    required this.to,
    required this.minutes,
  });

  /// The shortest request any overtime policy takes.
  static const int minMinutes = 15;

  /// The day the overtime started: the next day after an overnight shift.
  final DateTime date;
  final String from;
  final String to;
  final int minutes;

  /// Null when the day is open or shows too little overtime.
  static OvertimeSuggestion? of(AttendanceRecord record) {
    final DateTime? out = record.checkOutAt?.toLocal();
    if (out == null || record.overtimeMinutes < minMinutes) {
      return null;
    }
    final DateTime start = out.subtract(
      Duration(minutes: record.overtimeMinutes),
    );
    return OvertimeSuggestion(
      date: DateFormatter.dateOnly(start),
      from: _time(start),
      to: _time(out),
      minutes: record.overtimeMinutes,
    );
  }

  static String _time(DateTime at) {
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(at.hour)}:${two(at.minute)}';
  }
}
