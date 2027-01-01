import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_record.dart';
import 'package:hr_employee_app/features/attendance/presentation/providers/attendance_controllers.dart';
import 'package:hr_employee_app/features/workday/domain/overtime_suggestion.dart';
import 'package:hr_employee_app/features/workday/domain/workday.dart';
import 'package:hr_employee_app/features/workday/presentation/work_requests_screen.dart';
import 'package:hr_employee_app/features/workday/presentation/workday_providers.dart';
import 'package:material_ui/material_ui.dart';

/// Offers to request the overtime an attendance record shows. The server never
/// pays recorded overtime without an approved request.
abstract final class OvertimePrompt {
  /// The suggestion for [record], unless that day already has a request or the
  /// requests are not known (yet).
  static OvertimeSuggestion? missing(
    AttendanceRecord? record,
    Set<String>? requestedDates,
  ) {
    if (record == null || requestedDates == null) {
      return null;
    }
    final OvertimeSuggestion? suggestion = OvertimeSuggestion.of(record);
    return suggestion == null ||
            requestedDates.contains(DateFormatter.toApiDate(suggestion.date))
        ? null
        : suggestion;
  }

  /// Right after a check-out: opens the request, filled in, when the day ran
  /// past the shift end. Silent when the requests cannot be read.
  static Future<void> afterCheckOut(BuildContext context, WidgetRef ref) async {
    final AttendanceRecord? record = ref
        .read(todayAttendanceControllerProvider)
        .value;
    if (record == null || OvertimeSuggestion.of(record) == null) {
      return;
    }
    final Set<String>? requested = (await readRequestedOvertimeDates(
      ref.read(workdayRepositoryProvider),
    )).valueOrNull;
    final OvertimeSuggestion? suggestion = missing(record, requested);
    if (suggestion != null && context.mounted) {
      await show(context, suggestion);
    }
  }

  static Future<void> show(
    BuildContext context,
    OvertimeSuggestion suggestion,
  ) => WorkRequestForm.show(
    context,
    WorkRequestKind.overtime,
    date: suggestion.date,
    from: suggestion.from,
    to: suggestion.to,
    note: context.tr(
      'You worked {0} past the shift end. Overtime is paid only when approved.',
      <Object>[DateFormatter.duration(suggestion.minutes)],
    ),
  );
}
