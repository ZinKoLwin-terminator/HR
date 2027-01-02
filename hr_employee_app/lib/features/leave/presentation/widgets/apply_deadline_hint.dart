import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/features/leave/domain/entities/apply_deadline.dart';
import 'package:material_ui/material_ui.dart';

/// Says until when the request on the form may be sent, or that it is too late.
class ApplyDeadlineHint extends StatelessWidget {
  const ApplyDeadlineHint({required this.deadline, super.key});

  final ApplyDeadline deadline;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final bool isTooLate = deadline.isTooLate;

    return Semantics(
      liveRegion: true,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Icon(
            isTooLate ? Icons.error_outline_rounded : Icons.schedule_rounded,
            size: AppSizes.iconMd,
            color: isTooLate ? palette.danger : palette.textSecondary,
          ),
          Gap.wSm,
          Expanded(
            child: Text(
              context.tr(
                isTooLate
                    ? 'Too late to apply: the deadline was {0}, {1}.'
                    : 'Apply before {0}, {1}.',
                <Object>[
                  DateFormatter.weekdayDayMonth(deadline.before),
                  DateFormatter.time(deadline.before),
                ],
              ),
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                color: isTooLate ? palette.danger : palette.textSecondary,
                // Burmese wraps here, and its lines would touch.
                height: 1.6,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
