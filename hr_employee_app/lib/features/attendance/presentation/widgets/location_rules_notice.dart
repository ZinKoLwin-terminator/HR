import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_policy.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_rules.dart';
import 'package:material_ui/material_ui.dart';

/// Says that a punch carries a position, and where a check-in is accepted.
/// Nothing is shown where positions are not collected.
class LocationRulesNotice extends StatelessWidget {
  const LocationRulesNotice({required this.rules, super.key});

  final AttendanceLocationRules? rules;

  @override
  Widget build(BuildContext context) {
    final AttendanceLocationRules? value = rules;
    if (value == null || !value.policy.collectsLocation) {
      return const SizedBox.shrink();
    }

    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;
    final bool required = value.policy == AttendanceLocationPolicy.required;

    return Padding(
      padding: EdgeInsets.only(bottom: AppSpacing.md),
      child: Semantics(
        container: true,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Icon(
              Icons.location_on_outlined,
              size: 20,
              color: required ? palette.warning : palette.info,
            ),
            Gap.wSm,
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    context.tr(
                      required ? 'Check in at your work site' : 'Your location is recorded when you check in or out',
                    ),
                    style: textStyles.labelLarge,
                  ),
                  if (required)
                    for (final AttendanceSite site in value.sites)
                      Text(
                        context.tr('Within {0} m of {1}', <Object>[
                          site.radiusMeters,
                          site.name,
                        ]),
                        style: textStyles.bodySmall?.copyWith(
                          color: palette.textTertiary,
                        ),
                      ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
