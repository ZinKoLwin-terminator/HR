import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/features/leave/domain/entities/unpaid_day.dart';
import 'package:material_ui/material_ui.dart';

/// Warns which days a request makes unpaid, because there is leave on both
/// sides of a holiday or weekend. Nothing when there are none.
class UnpaidDaysNotice extends StatelessWidget {
  const UnpaidDaysNotice({
    required this.days,
    required this.isPossible,
    super.key,
  });

  final List<UnpaidDayForecast> days;

  /// For the applicant, whose undecided requests count too: the days are only
  /// possible ones. The approver is told what this approval does.
  final bool isPossible;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;
    final List<UnpaidDayForecast> unpaid = <UnpaidDayForecast>[
      for (final UnpaidDayForecast day in days)
        if (!day.isMonthClosed) day,
    ];
    final String closed = <String>[
      for (final UnpaidDayForecast day in days)
        if (day.isMonthClosed) DateFormatter.weekdayDayMonth(day.date),
    ].join(', ');
    if (days.isEmpty) {
      return const SizedBox.shrink();
    }

    return Semantics(
      liveRegion: true,
      child: Container(
        padding: EdgeInsets.all(AppSpacing.md),
        decoration: BoxDecoration(
          color: palette.warningSurface,
          borderRadius: AppRadius.field,
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Icon(
              Icons.money_off_rounded,
              size: AppSizes.iconMd,
              color: palette.warning,
            ),
            Gap.wSm,
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  if (unpaid.isNotEmpty) ...<Widget>[
                    Text(
                      context.tr(
                        isPossible
                            ? 'May become unpaid if this is approved'
                            : 'Will become unpaid when you approve',
                      ),
                      style: textStyles.labelLarge?.copyWith(
                        fontWeight: FontWeight.w700,
                        // Burmese wraps here, and its lines would touch.
                        height: 1.6,
                      ),
                    ),
                    for (final UnpaidDayForecast day in unpaid)
                      Text(
                        <String>[
                          DateFormatter.weekdayDayMonth(day.date),
                          ?day.applicationNo,
                        ].join(' · '),
                        style: textStyles.bodyMedium,
                      ),
                    Gap.xxs,
                    Text(
                      context.tr(
                        'There is leave on both sides of a holiday or weekend.',
                      ),
                      style: textStyles.bodySmall?.copyWith(
                        color: palette.textSecondary,
                      ),
                    ),
                  ],
                  if (closed.isNotEmpty) ...<Widget>[
                    if (unpaid.isNotEmpty) Gap.xs,
                    Text(
                      context.tr(
                        '{0} stays paid: the payroll of that month is '
                        'finished.',
                        <Object>[closed],
                      ),
                      style: textStyles.bodySmall?.copyWith(
                        color: palette.textSecondary,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The days of approved leave the rule found, and what became of each.
class UnpaidDaysList extends StatelessWidget {
  const UnpaidDaysList({required this.days, super.key});

  final List<UnpaidDay> days;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text(
          context.tr('Leave around days off'),
          style: textStyles.titleSmall?.copyWith(fontWeight: FontWeight.w800),
        ),
        Gap.xxs,
        Text(
          context.tr('There is leave on both sides of a holiday or weekend.'),
          style: textStyles.bodySmall?.copyWith(color: palette.textTertiary),
        ),
        for (final UnpaidDay day in days) ...<Widget>[
          Gap.sm,
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Expanded(
                child: Text(
                  DateFormatter.weekdayDayMonth(day.date),
                  style: textStyles.bodyMedium?.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              Gap.wSm,
              Expanded(
                flex: 2,
                child: Text(
                  _outcome(context, day),
                  textAlign: TextAlign.end,
                  style: textStyles.bodyMedium?.copyWith(
                    color: day.outcome == UnpaidDayOutcome.unpaid
                        ? palette.danger
                        : palette.textSecondary,
                  ),
                ),
              ),
            ],
          ),
        ],
      ],
    );
  }

  static String _outcome(BuildContext context, UnpaidDay day) =>
      switch (day.outcome) {
        UnpaidDayOutcome.unpaid => context.tr('Unpaid'),
        UnpaidDayOutcome.waived =>
          (day.reason ?? '').isEmpty
              ? context.tr('Kept paid')
              : context.tr('Kept paid: {0}', <Object>[day.reason!]),
        UnpaidDayOutcome.monthClosed => context.tr(
          'Paid: the payroll of that month was finished',
        ),
        UnpaidDayOutcome.unknown => context.tr('Ask HR about this day'),
      };
}
