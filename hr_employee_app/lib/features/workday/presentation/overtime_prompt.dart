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

  /// Whether the policy pays [suggestion] and finds it long enough to offer.
  static bool _isWorthOffering(
    OvertimeSuggestion suggestion,
    OvertimeRules rules,
  ) => rules.isEligible && suggestion.minutes >= rules.promptMinMinutes;

  /// The suggestion behind a "Request overtime" action on [record], or null.
  /// Call it while building: it watches the requests and the policy of the day,
  /// and reads the policy only for days that have unrequested overtime.
  static OvertimeSuggestion? watchMissing(
    WidgetRef ref,
    AttendanceRecord record,
  ) {
    if (OvertimeSuggestion.of(record) == null) {
      return null;
    }
    final OvertimeSuggestion? suggestion = missing(
      record,
      ref.watch(requestedOvertimeDatesProvider).value,
    );
    if (suggestion == null) {
      return null;
    }
    final OvertimeRules? rules = ref
        .watch(overtimeRulesProvider(suggestion.date))
        .value;
    return rules != null &&
            rules.showMissingRequest &&
            _isWorthOffering(suggestion, rules)
        ? suggestion
        : null;
  }

  /// Right after a check-out: opens the request, filled in, when the day ran
  /// past the shift end and the policy asks for it. Silent when the requests or
  /// the policy cannot be read.
  static Future<void> afterCheckOut(BuildContext context, WidgetRef ref) async {
    final AttendanceRecord? record = ref
        .read(todayAttendanceControllerProvider)
        .value;
    if (record == null || OvertimeSuggestion.of(record) == null) {
      return;
    }
    final WorkdayRepository repository = ref.read(workdayRepositoryProvider);
    final Set<String>? requested = (await readRequestedOvertimeDates(
      repository,
    )).valueOrNull;
    final OvertimeSuggestion? suggestion = missing(record, requested);
    if (suggestion == null) {
      return;
    }
    final OvertimeRules? rules = (await repository.getOvertimeRules(
      suggestion.date,
    )).valueOrNull;
    if (rules != null &&
        rules.promptAfterCheckOut &&
        _isWorthOffering(suggestion, rules) &&
        context.mounted) {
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
