import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/constants/app_constants.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:material_ui/material_ui.dart';

/// States the password rules up front.
///
/// Showing the policy before submission is a usability choice: a validator
/// that only complains after a failed attempt makes the user guess.
class PasswordPolicyHint extends StatelessWidget {
  const PasswordPolicyHint({super.key});

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Icon(
          Icons.info_outline_rounded,
          size: AppSizes.iconSm,
          color: palette.textTertiary,
        ),
        Gap.wXs,
        Expanded(
          child: Text(
            context.tr(
              'At least {0} characters, including a letter and a number.',
              <Object>[ValidationRules.minPasswordLength],
            ),
            style: Theme.of(context).textTheme.bodySmall
                ?.copyWith(color: palette.textTertiary),
          ),
        ),
      ],
    );
  }
}
