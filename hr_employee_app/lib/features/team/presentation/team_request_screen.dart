import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_button.dart';
import 'package:hr_employee_app/core/widgets/app_snackbar.dart';
import 'package:hr_employee_app/features/leave/domain/entities/unpaid_day.dart';
import 'package:hr_employee_app/features/leave/presentation/widgets/unpaid_days.dart';
import 'package:hr_employee_app/features/team/domain/team.dart';
import 'package:hr_employee_app/features/team/presentation/decision_dialog.dart';
import 'package:hr_employee_app/features/team/presentation/team_providers.dart';
import 'package:hr_employee_app/shared/helpers/currency_formatter.dart';
import 'package:material_ui/material_ui.dart';

/// The icon and colour of a kind of request.
(IconData, Color) teamKindIcon(TeamRequestKind kind) => switch (kind) {
  TeamRequestKind.leave => (Icons.event_note_outlined, AppColors.success),
  TeamRequestKind.adjustment => (Icons.edit_calendar_outlined, AppColors.info),
  TeamRequestKind.overtime => (Icons.more_time_rounded, AppColors.accent),
};

/// The day count of a leave request (`1 day(s)` becomes `1 day`), or null for
/// the kinds whose detail is not a count of days.
String? teamDayPill(
  BuildContext context,
  TeamRequestKind kind,
  TeamRequest request,
) {
  if (kind != TeamRequestKind.leave) {
    return null;
  }
  final num? days = num.tryParse(
    RegExp(r'^\d+(\.\d+)?').stringMatch(request.detail) ?? '',
  );
  return days == null ? request.detail : context.trDays(days);
}

/// One request in full, laid out like the employee's own leave page: a band
/// with the status, the request and its progress on raised cards, and the two
/// ways to answer it underneath.
class TeamRequestScreen extends ConsumerStatefulWidget {
  const TeamRequestScreen({
    required this.kind,
    required this.request,
    super.key,
  });

  final TeamRequestKind kind;
  final TeamRequest request;

  @override
  ConsumerState<TeamRequestScreen> createState() => _TeamRequestScreenState();
}

class _TeamRequestScreenState extends ConsumerState<TeamRequestScreen> {
  /// How far the cards ride up over the band's foot.
  static const double _overlap = 32;

  bool _isBusy = false;

  Future<void> _decide({required bool approve}) async {
    final String? remarks = await DecisionDialog.show(
      context,
      title: approve ? 'Approve this request?' : 'Reject this request?',
      confirmLabel: approve ? 'Approve' : 'Reject',
      isReasonRequired: !approve,
    );
    if (remarks == null || !mounted) {
      return;
    }
    setState(() => _isBusy = true);
    final Result<void> result = await ref
        .read(teamRepositoryProvider)
        .decide(
          widget.kind,
          widget.request,
          approve: approve,
          remarks: remarks.isEmpty ? null : remarks,
        );
    if (!mounted) {
      return;
    }
    setState(() => _isBusy = false);
    // Also after a refusal: the request may have been decided elsewhere.
    ref.invalidate(teamRequestsProvider(widget.kind));
    ref.invalidate(teamSummaryProvider);
    ref.invalidate(teamUnpaidDaysProvider);
    final Failure? failure = result.failureOrNull;
    if (failure == null) {
      AppSnackBar.success(
        context,
        context.tr(approve ? 'Approved.' : 'Rejected.'),
      );
      await Navigator.of(context).maybePop();
    } else {
      AppSnackBar.failure(context, failure);
    }
  }

  @override
  Widget build(BuildContext context) {
    final String title = context.tr(switch (widget.kind) {
      TeamRequestKind.leave => 'Leave request',
      TeamRequestKind.adjustment => 'Attendance correction',
      TeamRequestKind.overtime => 'Overtime request',
    });

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.dark,
      child: Scaffold(
        body: ListView(
          padding: EdgeInsets.zero,
          children: <Widget>[
            _Band(title: title, overlap: _overlap),
            Transform.translate(
              offset: const Offset(0, -_overlap),
              child: Padding(
                padding: EdgeInsets.symmetric(horizontal: AppSpacing.lg),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    _SummaryCard(kind: widget.kind, request: widget.request),
                    if (widget.kind == TeamRequestKind.leave)
                      _UnpaidDays(requestId: widget.request.id),
                    SizedBox(height: AppSpacing.md),
                    _ProgressCard(request: widget.request),
                    SizedBox(height: AppSpacing.xl),
                    Row(
                      children: <Widget>[
                        Expanded(
                          child: AppButton.secondary(
                            label: context.tr('Reject'),
                            icon: Icons.close_rounded,
                            isEnabled: !_isBusy,
                            onPressed: () => _decide(approve: false),
                          ),
                        ),
                        Gap.wMd,
                        Expanded(
                          child: AppButton(
                            label: context.tr('Approve'),
                            icon: Icons.check_rounded,
                            isEnabled: !_isBusy,
                            onPressed: () => _decide(approve: true),
                          ),
                        ),
                      ],
                    ),
                    SizedBox(height: AppSpacing.lg),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The brand band: back, the title, and the status as a glass pill.
class _Band extends StatelessWidget {
  const _Band({required this.title, required this.overlap});

  final String title;
  final double overlap;

  @override
  Widget build(BuildContext context) {
    const Color onBrand = AppColors.textOnPrimary;
    final TextTheme textStyles = Theme.of(context).textTheme;
    final Color tone = context.palette.warning;
    final Color pillText = Color.lerp(tone, onBrand, 0.35)!;

    return ColoredBox(
      color: AppColors.brand,
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: EdgeInsets.fromLTRB(
            AppSpacing.lg,
            AppSpacing.md,
            AppSpacing.lg,
            AppSpacing.lg + overlap,
          ),
          child: Row(
            children: <Widget>[
              if (Navigator.of(context).canPop()) ...<Widget>[
                Material(
                  color: onBrand.withValues(alpha: 0.12),
                  shape: CircleBorder(
                    side: BorderSide(color: onBrand.withValues(alpha: 0.16)),
                  ),
                  clipBehavior: Clip.antiAlias,
                  child: IconButton(
                    onPressed: () => Navigator.of(context).maybePop(),
                    icon: const Icon(Icons.arrow_back_rounded, color: onBrand),
                    iconSize: AppSizes.iconMd,
                    tooltip: MaterialLocalizations.of(context)
                        .backButtonTooltip,
                  ),
                ),
                Gap.wMd,
              ],
              Expanded(
                child: Text(
                  title,
                  style: textStyles.titleLarge?.copyWith(
                    color: onBrand,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              Container(
                padding: EdgeInsets.symmetric(
                  horizontal: AppSpacing.md,
                  vertical: AppSpacing.xs + 1,
                ),
                decoration: BoxDecoration(
                  color: tone.withValues(alpha: 0.18),
                  borderRadius: BorderRadius.circular(AppRadius.pill),
                  border: Border.all(color: tone.withValues(alpha: 0.35)),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Icon(Icons.schedule_rounded, size: 14, color: pillText),
                    Gap.wXs,
                    Text(
                      context.tr('Pending'),
                      style: textStyles.labelMedium?.copyWith(
                        color: pillText,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// White, softly raised card.
class _Card extends StatelessWidget {
  const _Card({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => Container(
    padding: EdgeInsets.all(AppSpacing.lg),
    decoration: BoxDecoration(
      color: context.palette.surface,
      borderRadius: BorderRadius.circular(AppRadius.xl),
      boxShadow: const <BoxShadow>[
        BoxShadow(
          color: AppColors.shadowLift,
          blurRadius: 18,
          offset: Offset(0, 5),
        ),
      ],
    ),
    child: child,
  );
}

/// Who asked, what for, when, and why.
class _SummaryCard extends StatelessWidget {
  const _SummaryCard({required this.kind, required this.request});

  final TeamRequestKind kind;
  final TeamRequest request;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;
    final (IconData icon, Color accent) = teamKindIcon(kind);
    final String? dayPill = teamDayPill(context, kind, request);
    final bool isSingleDay = DateFormatter.isSameDay(
      request.start,
      request.end,
    );

    return _Card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Container(
                height: 40,
                width: 40,
                decoration: BoxDecoration(
                  color: accent.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(AppRadius.md),
                ),
                child: Icon(icon, size: AppSizes.iconMd, color: accent),
              ),
              Gap.wMd,
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      request.title,
                      style: textStyles.titleMedium?.copyWith(
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    Text(
                      '${request.employeeName} · ${request.employeeCode}',
                      style: textStyles.bodySmall?.copyWith(
                        color: palette.textTertiary,
                      ),
                    ),
                  ],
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
                    date: request.start,
                  ),
                ),
                if (dayPill != null)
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
                      dayPill,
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
                          date: request.end,
                          alignEnd: true,
                        ),
                ),
              ],
            ),
          ),
          if (dayPill == null) ...<Widget>[
            Gap.sm,
            Row(
              children: <Widget>[
                Icon(
                  Icons.schedule_rounded,
                  size: AppSizes.iconSm,
                  color: palette.textTertiary,
                ),
                Gap.wXs,
                Expanded(
                  child: Text(
                    request.detail,
                    style: textStyles.bodyMedium?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
          ],
          if (request.reason.isNotEmpty) ...<Widget>[
            Gap.md,
            Text(
              context.tr('Reason'),
              style: textStyles.labelSmall?.copyWith(
                color: palette.textTertiary,
              ),
            ),
            Gap.xxs,
            Text(request.reason, style: textStyles.bodyMedium),
          ],
        ],
      ),
    );
  }
}

/// What approving does to the pay, under the request.
class _UnpaidDays extends ConsumerWidget {
  const _UnpaidDays({required this.requestId});

  final int requestId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<List<UnpaidDayForecast>?> value = ref.watch(
      teamUnpaidDaysProvider(requestId),
    );
    if (value.isLoading) {
      return const SizedBox.shrink();
    }
    final List<UnpaidDayForecast>? days = value.value;
    if (days != null && days.isEmpty) {
      return const SizedBox.shrink();
    }
    return Padding(
      padding: EdgeInsets.only(top: AppSpacing.md),
      child: days == null
          ? Text(
              context.tr('Could not check whether days become unpaid.'),
              style: Theme.of(context).textTheme.bodySmall
                  ?.copyWith(color: context.palette.textSecondary),
            )
          : UnpaidDaysNotice(days: days, isPossible: false),
    );
  }
}

/// A small caption over a date, one end of the request's date box.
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

/// Submitted by the employee, then waiting for this manager.
class _ProgressCard extends StatelessWidget {
  const _ProgressCard({required this.request});

  final TeamRequest request;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;

    return _Card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            context.tr('Progress'),
            style: Theme.of(context).textTheme.titleSmall
                ?.copyWith(fontWeight: FontWeight.w800),
          ),
          Gap.md,
          _Step(
            icon: Icons.send_rounded,
            tone: palette.textTertiary,
            title: context.tr('Submitted'),
            meta: request.employeeName,
            hasLineBelow: true,
          ),
          _Step(
            icon: Icons.schedule_rounded,
            tone: palette.warning,
            title: context.tr('Awaiting your decision'),
            meta: context.tr('With you'),
          ),
        ],
      ),
    );
  }
}

/// One step on the progress line, drawn as a light tint: both are still open.
class _Step extends StatelessWidget {
  const _Step({
    required this.icon,
    required this.tone,
    required this.title,
    required this.meta,
    this.hasLineBelow = false,
  });

  final IconData icon;
  final Color tone;
  final String title;
  final String meta;
  final bool hasLineBelow;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;

    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          SizedBox(
            width: 24,
            child: Column(
              children: <Widget>[
                Container(
                  height: 24,
                  width: 24,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: tone.withValues(alpha: 0.16),
                  ),
                  child: Icon(icon, size: 13, color: tone),
                ),
                if (hasLineBelow)
                  Expanded(
                    child: Container(
                      width: 2,
                      margin: const EdgeInsets.symmetric(vertical: 3),
                      color: palette.border,
                    ),
                  ),
              ],
            ),
          ),
          Gap.wMd,
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(
                bottom: hasLineBelow ? AppSpacing.md : 0,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    title,
                    style: textStyles.labelLarge?.copyWith(
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  Text(
                    meta,
                    style: textStyles.bodySmall?.copyWith(
                      color: palette.textTertiary,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
