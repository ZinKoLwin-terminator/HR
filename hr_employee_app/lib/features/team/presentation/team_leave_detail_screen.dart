import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_avatar.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/core/widgets/status_chip.dart';
import 'package:hr_employee_app/features/grievance/presentation/widgets/grievance_header.dart';
import 'package:hr_employee_app/features/leave/presentation/widgets/unpaid_days.dart';
import 'package:hr_employee_app/features/team/domain/team.dart';
import 'package:hr_employee_app/shared/helpers/currency_formatter.dart';
import 'package:material_ui/material_ui.dart';

/// One team member's leave in full, for reading only: who, which type, when,
/// why, and how it was decided. The decision itself is made from the pending
/// list, so there is nothing to press here.
class TeamLeaveDetailScreen extends StatelessWidget {
  const TeamLeaveDetailScreen({required this.leave, super.key});

  final TeamLeave leave;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;
    final bool isApproved = leave.status == 'Approved';
    final bool isRejected = leave.status == 'Rejected';
    final bool isCancelled = leave.status == 'Cancelled';
    final StatusTone tone = isApproved
        ? StatusTone.positive
        : isRejected
        ? StatusTone.negative
        : isCancelled
        ? StatusTone.neutral
        : StatusTone.warning;
    // Submitted is "Pending" everywhere else in the app.
    final String status = isApproved || isRejected || isCancelled
        ? leave.status
        : 'Pending';
    // "Approved by", "Rejected by" or "Cancelled by".
    final String verb = isRejected
        ? 'Rejected'
        : isCancelled
        ? 'Cancelled'
        : 'Approved';
    final bool isSettled = isApproved || isRejected || isCancelled;
    final num days = leave.isHalfDay
        ? 0.5
        : (leave.days ?? leave.end.difference(leave.start).inDays + 1);
    final String length = leave.isHalfDay
        ? context.tr('Half day')
        : DayCountFormatter.format(days);
    final bool isSingleDay = DateFormatter.isSameDay(leave.start, leave.end);
    final bool isDecided =
        leave.actionedByName != null || leave.actionedOn != null;
    final String remarks = (leave.approverRemarks ?? '').trim();

    return GrievanceScaffold(
      title: context.tr('Leave request'),
      subtitle: leave.employeeName,
      body: ListView(
        padding: EdgeInsets.fromLTRB(
          AppSpacing.lg,
          AppSpacing.lg,
          AppSpacing.lg,
          AppSpacing.xxxl,
        ),
        children: <Widget>[
          AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    AppAvatar(name: leave.employeeName, size: 44),
                    Gap.wMd,
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            leave.employeeName,
                            style: textStyles.titleMedium?.copyWith(
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          if (leave.employeeCode.isNotEmpty)
                            Text(
                              leave.employeeCode,
                              style: textStyles.bodySmall?.copyWith(
                                color: palette.textTertiary,
                              ),
                            ),
                        ],
                      ),
                    ),
                    StatusChip(
                      label: context.tr(status),
                      tone: tone,
                      isCompact: true,
                    ),
                  ],
                ),
                Gap.md,
                Row(
                  children: <Widget>[
                    Icon(
                      Icons.event_note_outlined,
                      size: AppSizes.iconSm,
                      color: palette.success,
                    ),
                    Gap.wXs,
                    Expanded(
                      child: Text(
                        leave.leaveType,
                        style: textStyles.titleSmall?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
                Gap.md,
                Container(
                  padding: EdgeInsets.all(AppSpacing.md),
                  decoration: BoxDecoration(
                    color: palette.cloud,
                    borderRadius: AppRadius.field,
                    border: Border.all(color: palette.border),
                  ),
                  child: Row(
                    children: <Widget>[
                      Expanded(
                        child: _DateEnd(
                          caption: isSingleDay ? 'ON' : 'FROM',
                          date: leave.start,
                        ),
                      ),
                      Container(
                        padding: EdgeInsets.symmetric(
                          horizontal: AppSpacing.md,
                          vertical: AppSpacing.xs,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.brand,
                          borderRadius: BorderRadius.circular(AppRadius.pill),
                        ),
                        child: Text(
                          length,
                          style: textStyles.labelMedium?.copyWith(
                            color: AppColors.textOnPrimary,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      Expanded(
                        child: isSingleDay
                            ? const SizedBox.shrink()
                            : _DateEnd(
                                caption: 'TO',
                                date: leave.end,
                                alignEnd: true,
                              ),
                      ),
                    ],
                  ),
                ),
                if (leave.reason.isNotEmpty) ...<Widget>[
                  Gap.md,
                  _Labelled(label: 'Reason', value: leave.reason),
                ],
                if (leave.applicationNo.isNotEmpty ||
                    leave.appliedOn != null) ...<Widget>[
                  Gap.md,
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      if (leave.applicationNo.isNotEmpty)
                        Expanded(
                          child: _Labelled(
                            label: 'Application no.',
                            value: leave.applicationNo,
                          ),
                        ),
                      if (leave.appliedOn != null)
                        Expanded(
                          child: _Labelled(
                            label: 'Applied on',
                            value: DateFormatter.dayMonthYear(leave.appliedOn!),
                          ),
                        ),
                    ],
                  ),
                ],
              ],
            ),
          ),
          Gap.md,
          AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Text(
                  context.tr('Decision'),
                  style: textStyles.titleSmall?.copyWith(
                    fontWeight: FontWeight.w800,
                  ),
                ),
                Gap.sm,
                if (!isSettled)
                  Text(
                    context.tr('Waiting for a decision.'),
                    style: textStyles.bodyMedium?.copyWith(
                      color: palette.textSecondary,
                    ),
                  )
                else ...<Widget>[
                  if (!isDecided && remarks.isEmpty)
                    Text(
                      context.tr('No decision details were recorded.'),
                      style: textStyles.bodyMedium?.copyWith(
                        color: palette.textSecondary,
                      ),
                    ),
                  if (leave.actionedByName != null)
                    _Labelled(
                      label: '$verb by',
                      value: leave.actionedOn == null
                          ? leave.actionedByName!
                          : '${leave.actionedByName} · '
                                '${DateFormatter.dayMonthYear(leave.actionedOn!)}',
                    )
                  else if (leave.actionedOn != null)
                    _Labelled(
                      label: '$verb on',
                      value: DateFormatter.dayMonthYear(leave.actionedOn!),
                    ),
                  if (remarks.isNotEmpty) ...<Widget>[
                    Gap.md,
                    _Labelled(label: 'Remarks', value: remarks),
                  ],
                ],
              ],
            ),
          ),
          if (leave.unpaidDays.isNotEmpty) ...<Widget>[
            Gap.md,
            AppCard(child: UnpaidDaysList(days: leave.unpaidDays)),
          ],
        ],
      ),
    );
  }
}

/// A small caption over its value.
class _Labelled extends StatelessWidget {
  const _Labelled({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final TextTheme textStyles = Theme.of(context).textTheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          context.tr(label),
          style: textStyles.labelSmall?.copyWith(
            color: context.palette.textTertiary,
          ),
        ),
        Gap.xxs,
        Text(value, style: textStyles.bodyMedium),
      ],
    );
  }
}

/// A small caption over a date, one end of the leave's date box.
class _DateEnd extends StatelessWidget {
  const _DateEnd({
    required this.caption,
    required this.date,
    this.alignEnd = false,
  });

  final String caption;
  final DateTime date;
  final bool alignEnd;

  @override
  Widget build(BuildContext context) {
    final TextTheme textStyles = Theme.of(context).textTheme;
    return Column(
      crossAxisAlignment: alignEnd
          ? CrossAxisAlignment.end
          : CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          context.tr(caption),
          style: textStyles.labelSmall?.copyWith(
            fontSize: 9,
            letterSpacing: 0.8,
            fontWeight: FontWeight.w700,
            color: context.palette.textTertiary,
          ),
        ),
        Text(
          DateFormatter.weekdayDayMonth(date),
          style: textStyles.titleSmall?.copyWith(fontWeight: FontWeight.w800),
        ),
      ],
    );
  }
}
