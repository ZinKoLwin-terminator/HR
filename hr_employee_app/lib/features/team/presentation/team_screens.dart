import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_button.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/core/widgets/app_empty_view.dart';
import 'package:hr_employee_app/core/widgets/app_snackbar.dart';
import 'package:hr_employee_app/core/widgets/async_value_view.dart';
import 'package:hr_employee_app/core/widgets/paginated_list_view.dart';
import 'package:hr_employee_app/core/widgets/status_chip.dart';
import 'package:hr_employee_app/features/grievance/presentation/widgets/grievance_header.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/features/performance/domain/scorecard_rules.dart';
import 'package:hr_employee_app/features/performance/presentation/widgets/scorecard_status_chip.dart';
import 'package:hr_employee_app/features/team/domain/team.dart';
import 'package:hr_employee_app/features/team/presentation/decision_dialog.dart';
import 'package:hr_employee_app/features/team/presentation/team_providers.dart';
import 'package:hr_employee_app/shared/models/paginated_state.dart';
import 'package:material_ui/material_ui.dart';

/// A manager's start page: what waits, and the team's attendance and leave.
class TeamScreen extends ConsumerWidget {
  const TeamScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => GrievanceScaffold(
    title: context.tr('My team'),
    body: AsyncValueView<TeamSummary>(
      value: ref.watch(teamSummaryProvider),
      onRetry: () => ref.invalidate(teamSummaryProvider),
      data: (TeamSummary team) => RefreshIndicator(
        onRefresh: () => ref.refresh(teamSummaryProvider.future),
        child: ListView(
          padding: EdgeInsets.all(AppSpacing.lg),
          children: <Widget>[
            if (!team.isManager)
              AppEmptyView(
                title: context.tr('No direct reports'),
                icon: Icons.groups_outlined,
              ),
            if (team.canApproveLeave) ...<Widget>[
              _Entry(
                icon: Icons.event_available_outlined,
                label: 'Leave requests',
                count: team.pendingLeave,
                onTap: () => _requests(context, TeamRequestKind.leave),
              ),
              _Entry(
                icon: Icons.calendar_month_outlined,
                label: 'Team leave',
                onTap: () => context.pushNamed(RouteNames.teamLeave),
              ),
            ],
            if (team.canApproveAttendance) ...<Widget>[
              _Entry(
                icon: Icons.edit_calendar_outlined,
                label: 'Attendance corrections',
                count: team.pendingAdjustments,
                onTap: () => _requests(context, TeamRequestKind.adjustment),
              ),
              _Entry(
                icon: Icons.more_time_rounded,
                label: 'Overtime requests',
                count: team.pendingOvertime,
                onTap: () => _requests(context, TeamRequestKind.overtime),
              ),
              _Entry(
                icon: Icons.fact_check_outlined,
                label: 'Team attendance',
                onTap: () => context.pushNamed(RouteNames.teamAttendance),
              ),
            ],
            if (team.canReviewKpi)
              _Entry(
                icon: Icons.flag_outlined,
                label: 'KPI reviews',
                count: team.pendingReviews,
                onTap: () => context.pushNamed(RouteNames.teamReviews),
              ),
          ],
        ),
      ),
    ),
  );

  static void _requests(BuildContext context, TeamRequestKind kind) =>
      context.pushNamed(
        RouteNames.teamRequests,
        pathParameters: <String, String>{RouteParams.teamKind: kind.wire},
      );
}

class _Entry extends StatelessWidget {
  const _Entry({
    required this.icon,
    required this.label,
    required this.onTap,
    this.count = 0,
  });

  final IconData icon;
  final String label;
  final int count;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(bottom: AppSpacing.sm),
    child: AppCard(
      onTap: onTap,
      child: Row(
        children: <Widget>[
          Icon(icon, color: Theme.of(context).colorScheme.primary),
          Gap.wMd,
          Expanded(child: Text(context.tr(label))),
          if (count > 0)
            StatusChip(
              label: '$count',
              tone: StatusTone.warning,
              isCompact: true,
            ),
          const Icon(Icons.chevron_right_rounded),
        ],
      ),
    ),
  );
}

/// The requests of one kind waiting for the manager.
class TeamRequestsScreen extends ConsumerStatefulWidget {
  const TeamRequestsScreen({required this.kind, super.key});

  final TeamRequestKind kind;

  @override
  ConsumerState<TeamRequestsScreen> createState() => _TeamRequestsScreenState();
}

class _TeamRequestsScreenState extends ConsumerState<TeamRequestsScreen> {
  int? _busyId;

  Future<void> _decide(TeamRequest request, {required bool approve}) async {
    final String? remarks = await DecisionDialog.show(
      context,
      title: approve ? 'Approve this request?' : 'Reject this request?',
      confirmLabel: approve ? 'Approve' : 'Reject',
      isReasonRequired: !approve,
    );
    if (remarks == null || !mounted) {
      return;
    }
    setState(() => _busyId = request.id);
    final Result<void> result = await ref
        .read(teamRepositoryProvider)
        .decide(
          widget.kind,
          request,
          approve: approve,
          remarks: remarks.isEmpty ? null : remarks,
        );
    if (!mounted) {
      return;
    }
    setState(() => _busyId = null);
    // Also after a refusal: the request may have been decided elsewhere.
    ref.invalidate(teamRequestsProvider(widget.kind));
    ref.invalidate(teamSummaryProvider);
    final Failure? failure = result.failureOrNull;
    if (failure == null) {
      AppSnackBar.success(
        context,
        context.tr(approve ? 'Approved.' : 'Rejected.'),
      );
    } else {
      AppSnackBar.failure(context, failure);
    }
  }

  @override
  Widget build(BuildContext context) => GrievanceScaffold(
    title: context.tr(switch (widget.kind) {
      TeamRequestKind.leave => 'Leave requests',
      TeamRequestKind.adjustment => 'Attendance corrections',
      TeamRequestKind.overtime => 'Overtime requests',
    }),
    body: AsyncValueView<List<TeamRequest>>(
      value: ref.watch(teamRequestsProvider(widget.kind)),
      onRetry: () => ref.invalidate(teamRequestsProvider(widget.kind)),
      data: (List<TeamRequest> requests) => RefreshIndicator(
        onRefresh: () => ref.refresh(teamRequestsProvider(widget.kind).future),
        child: requests.isEmpty
            ? ListView(
                children: <Widget>[
                  AppEmptyView(
                    title: context.tr('Nothing is waiting'),
                    icon: Icons.task_alt_rounded,
                  ),
                ],
              )
            : ListView.separated(
                padding: EdgeInsets.all(AppSpacing.lg),
                itemCount: requests.length,
                separatorBuilder: (_, _) => Gap.md,
                itemBuilder: (_, int index) => _RequestCard(
                  request: requests[index],
                  isBusy: _busyId != null,
                  onDecide: (bool approve) =>
                      _decide(requests[index], approve: approve),
                ),
              ),
      ),
    ),
  );
}

class _RequestCard extends StatelessWidget {
  const _RequestCard({
    required this.request,
    required this.isBusy,
    required this.onDecide,
  });

  final TeamRequest request;
  final bool isBusy;
  final ValueChanged<bool> onDecide;

  @override
  Widget build(BuildContext context) {
    final TextTheme textStyles = Theme.of(context).textTheme;
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            '${request.employeeName} · ${request.employeeCode}',
            style: textStyles.titleSmall,
          ),
          Text('${request.title} · ${request.detail}'),
          Text(
            DateFormatter.dateRange(request.start, request.end),
            style: textStyles.bodySmall,
          ),
          if (request.reason.isNotEmpty) ...<Widget>[
            Gap.xs,
            Text(request.reason, style: textStyles.bodySmall),
          ],
          Gap.md,
          Row(
            children: <Widget>[
              Expanded(
                child: AppButton.secondary(
                  label: context.tr('Reject'),
                  isEnabled: !isBusy,
                  onPressed: () => onDecide(false),
                ),
              ),
              Gap.wMd,
              Expanded(
                child: AppButton(
                  label: context.tr('Approve'),
                  isEnabled: !isBusy,
                  onPressed: () => onDecide(true),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Who of the team came in on a day.
class TeamAttendanceScreen extends ConsumerStatefulWidget {
  const TeamAttendanceScreen({super.key});

  @override
  ConsumerState<TeamAttendanceScreen> createState() =>
      _TeamAttendanceScreenState();
}

class _TeamAttendanceScreenState extends ConsumerState<TeamAttendanceScreen> {
  DateTime _date = DateFormatter.dateOnly(DateTime.now());

  void _move(int days) {
    final DateTime next = DateTime(_date.year, _date.month, _date.day + days);
    if (!next.isAfter(DateTime.now())) {
      setState(() => _date = next);
    }
  }

  @override
  Widget build(BuildContext context) => GrievanceScaffold(
    title: context.tr('Team attendance'),
    body: Column(
      children: <Widget>[
        _Stepper(
          label: DateFormatter.weekdayDayMonth(_date),
          onBack: () => _move(-1),
          onForward: DateFormatter.isToday(_date) ? null : () => _move(1),
        ),
        Expanded(
          child: AsyncValueView<List<TeamAttendance>>(
            value: ref.watch(teamAttendanceProvider(_date)),
            onRetry: () => ref.invalidate(teamAttendanceProvider(_date)),
            data: (List<TeamAttendance> people) => people.isEmpty
                ? AppEmptyView(
                    title: context.tr('No direct reports'),
                    icon: Icons.groups_outlined,
                  )
                : ListView(
                    padding: EdgeInsets.all(AppSpacing.lg),
                    children: <Widget>[
                      for (final TeamAttendance p in people)
                        Padding(
                          padding: EdgeInsets.only(bottom: AppSpacing.sm),
                          child: AppCard(
                            child: Row(
                              children: <Widget>[
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: <Widget>[
                                      Text(p.employeeName),
                                      Text(
                                        '${p.employeeCode} · '
                                        '${p.checkIn ?? '—'} – '
                                        '${p.checkOut ?? '—'}',
                                        style: Theme.of(context)
                                            .textTheme
                                            .bodySmall,
                                      ),
                                    ],
                                  ),
                                ),
                                StatusChip(
                                  label: p.lateMinutes > 0
                                      ? '${context.tr(p.status)} '
                                            '${p.lateMinutes}m'
                                      : context.tr(p.status),
                                  tone: switch (p.status) {
                                    'Present' => StatusTone.positive,
                                    'Late' => StatusTone.warning,
                                    'Absent' => StatusTone.negative,
                                    'No record' => StatusTone.neutral,
                                    _ => StatusTone.info,
                                  },
                                  isCompact: true,
                                ),
                              ],
                            ),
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

/// The team's submitted and approved leave of a month.
class TeamLeaveScreen extends ConsumerStatefulWidget {
  const TeamLeaveScreen({super.key});

  @override
  ConsumerState<TeamLeaveScreen> createState() => _TeamLeaveScreenState();
}

class _TeamLeaveScreenState extends ConsumerState<TeamLeaveScreen> {
  DateTime _month = DateTime(DateTime.now().year, DateTime.now().month);

  void _move(int months) =>
      setState(() => _month = DateTime(_month.year, _month.month + months));

  @override
  Widget build(BuildContext context) => GrievanceScaffold(
    title: context.tr('Team leave'),
    body: Column(
      children: <Widget>[
        _Stepper(
          label: DateFormatter.monthYear(_month),
          onBack: () => _move(-1),
          onForward: () => _move(1),
        ),
        Expanded(
          child: AsyncValueView<List<TeamLeave>>(
            value: ref.watch(teamLeaveProvider(_month)),
            onRetry: () => ref.invalidate(teamLeaveProvider(_month)),
            data: (List<TeamLeave> leave) => leave.isEmpty
                ? AppEmptyView(
                    title: context.tr('No leave in this month'),
                    icon: Icons.event_available_outlined,
                  )
                : ListView(
                    padding: EdgeInsets.all(AppSpacing.lg),
                    children: <Widget>[
                      for (final TeamLeave l in leave)
                        Padding(
                          padding: EdgeInsets.only(bottom: AppSpacing.sm),
                          child: AppCard(
                            child: Row(
                              children: <Widget>[
                                Expanded(
                                  child: Text(
                                    '${l.employeeName}\n${l.leaveType}'
                                    '${l.isHalfDay ? ' (½)' : ''} · '
                                    '${DateFormatter.dateRange(l.start, l.end)}',
                                  ),
                                ),
                                StatusChip(
                                  label: context.tr(l.status),
                                  tone: l.status == 'Approved'
                                      ? StatusTone.positive
                                      : StatusTone.warning,
                                  isCompact: true,
                                ),
                              ],
                            ),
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

class _Stepper extends StatelessWidget {
  const _Stepper({
    required this.label,
    required this.onBack,
    required this.onForward,
  });

  final String label;
  final VoidCallback? onBack;
  final VoidCallback? onForward;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisAlignment: MainAxisAlignment.center,
    children: <Widget>[
      IconButton(
        onPressed: onBack,
        icon: const Icon(Icons.chevron_left_rounded),
      ),
      Text(label, style: Theme.of(context).textTheme.titleSmall),
      IconButton(
        onPressed: onForward,
        icon: const Icon(Icons.chevron_right_rounded),
      ),
    ],
  );
}

/// The scorecards waiting for the manager's review.
class TeamReviewsScreen extends ConsumerWidget {
  const TeamReviewsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => GrievanceScaffold(
    title: context.tr('KPI reviews'),
    body: AsyncValueView<PaginatedState<TeamReview>>(
      value: ref.watch(teamReviewsProvider),
      loading: const PaginatedListSkeleton(lines: 2),
      onRetry: () => ref.invalidate(teamReviewsProvider),
      data: (PaginatedState<TeamReview> state) => PaginatedListView<TeamReview>(
        items: state.items,
        hasMore: state.hasMore,
        isLoadingMore: state.isLoadingMore,
        loadMoreFailure: state.loadMoreFailure,
        padding: EdgeInsets.all(AppSpacing.lg),
        separator: SizedBox(height: AppSpacing.md),
        emptyTitle: context.tr('Nothing is waiting'),
        emptyIcon: Icons.task_alt_rounded,
        onRefresh: () => ref.read(teamReviewsProvider.notifier).refresh(),
        onLoadMore: () => ref.read(teamReviewsProvider.notifier).loadMore(),
        itemBuilder: (BuildContext context, TeamReview review, _) => AppCard(
          onTap: () => context.pushNamed(
            RouteNames.teamReview,
            pathParameters: <String, String>{
              RouteParams.scorecardId: '${review.summary.id}',
            },
          ),
          child: Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  '${review.employeeName}\n${review.summary.periodName}',
                ),
              ),
              if (review.summary.overallScore case final double score)
                Text(ScorecardRules.score(score)),
              Gap.wSm,
              ScorecardStatusChip(status: review.summary.status),
            ],
          ),
        ),
      ),
    ),
  );
}

/// One scorecard for its reviewer: results and evidence, an overall rating and
/// comment, and the decision.
class TeamReviewScreen extends ConsumerStatefulWidget {
  const TeamReviewScreen({required this.scorecardId, super.key});

  final int scorecardId;

  @override
  ConsumerState<TeamReviewScreen> createState() => _TeamReviewScreenState();
}

class _TeamReviewScreenState extends ConsumerState<TeamReviewScreen> {
  final TextEditingController _rating = TextEditingController();
  bool _isBusy = false;

  @override
  void dispose() {
    _rating.dispose();
    super.dispose();
  }

  Future<void> _take(ReviewStep step) async {
    num? rating;
    if (step == ReviewStep.approve && _rating.text.trim().isNotEmpty) {
      rating = ScorecardRules.parse(_rating.text);
      if (rating == null || rating < 1 || rating > 5) {
        AppSnackBar.error(context, context.tr('Enter a rating from 1 to 5.'));
        return;
      }
    }
    String? comment;
    if (step != ReviewStep.start) {
      final String label = switch (step) {
        ReviewStep.approve => 'Approve',
        ReviewStep.giveBack => 'Return',
        _ => 'Reject',
      };
      comment = await DecisionDialog.show(
        context,
        title: label,
        confirmLabel: label,
        isReasonRequired: step.needsReason,
      );
      if (comment == null || !mounted) {
        return;
      }
    }
    setState(() => _isBusy = true);
    final Failure? failure = await ref
        .read(teamReviewProvider(widget.scorecardId).notifier)
        .take(
          step,
          comment: (comment?.isEmpty ?? true) ? null : comment,
          rating: rating,
        );
    if (!mounted) {
      return;
    }
    setState(() => _isBusy = false);
    if (failure == null) {
      AppSnackBar.success(context, context.tr('Done.'));
    } else {
      AppSnackBar.failure(context, failure);
      if (failure is ConflictFailure) {
        ref.invalidate(teamReviewProvider(widget.scorecardId));
      }
    }
  }

  Future<void> _open(KpiAttachment file) async {
    final Result<void> result = await ref
        .read(teamRepositoryProvider)
        .openEvidence(file);
    if (result.failureOrNull case final Failure failure when mounted) {
      AppSnackBar.failure(context, failure);
    }
  }

  @override
  Widget build(BuildContext context) {
    final AsyncValue<TeamReviewDetail> value = ref.watch(
      teamReviewProvider(widget.scorecardId),
    );
    return GrievanceScaffold(
      title: value.value?.employeeName ?? context.tr('KPI reviews'),
      subtitle: value.value?.card.summary.periodName,
      body: AsyncValueView<TeamReviewDetail>(
        value: value,
        onRetry: () => ref.invalidate(teamReviewProvider(widget.scorecardId)),
        data: (TeamReviewDetail review) => ListView(
          padding: EdgeInsets.all(AppSpacing.lg),
          children: <Widget>[
            AppCard(
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      review.card.summary.overallScore == null
                          ? '—'
                          : ScorecardRules.score(
                              review.card.summary.overallScore!,
                            ),
                      style: Theme.of(context).textTheme.headlineSmall,
                    ),
                  ),
                  ScorecardStatusChip(status: review.card.status),
                ],
              ),
            ),
            if (review.card.employeeComment case final String text) ...<Widget>[
              Gap.md,
              AppCard(child: Text(text)),
            ],
            for (final ScorecardItem item in review.card.items)
              _ReviewItem(item: item, onOpen: _open),
            if (review.isWaiting) ..._actions(review),
          ],
        ),
      ),
    );
  }

  List<Widget> _actions(TeamReviewDetail review) => <Widget>[
    Gap.lg,
    if (review.card.status != ScorecardStatus.underReview) ...<Widget>[
      AppButton.secondary(
        label: context.tr('Start review'),
        isEnabled: !_isBusy,
        onPressed: () => _take(ReviewStep.start),
      ),
      Gap.md,
    ],
    TextField(
      key: const ValueKey<String>('review-rating'),
      controller: _rating,
      enabled: !_isBusy,
      keyboardType: const TextInputType.numberWithOptions(decimal: true),
      decoration: InputDecoration(
        labelText: context.tr('Your rating (1 to 5)'),
      ),
    ),
    Gap.md,
    AppButton(
      label: context.tr('Approve'),
      isLoading: _isBusy,
      onPressed: () => _take(ReviewStep.approve),
    ),
    Gap.sm,
    Row(
      children: <Widget>[
        Expanded(
          child: AppButton.secondary(
            label: context.tr('Return'),
            isEnabled: !_isBusy,
            onPressed: () => _take(ReviewStep.giveBack),
          ),
        ),
        Gap.wMd,
        Expanded(
          child: AppButton.danger(
            label: context.tr('Reject'),
            isEnabled: !_isBusy,
            onPressed: () => _take(ReviewStep.reject),
          ),
        ),
      ],
    ),
  ];
}

class _ReviewItem extends StatelessWidget {
  const _ReviewItem({required this.item, required this.onOpen});

  final ScorecardItem item;
  final ValueChanged<KpiAttachment> onOpen;

  @override
  Widget build(BuildContext context) {
    final TextTheme textStyles = Theme.of(context).textTheme;
    final double? achievement = item.achievementPct;
    return Padding(
      padding: EdgeInsets.only(top: AppSpacing.md),
      child: AppCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(item.kpiName, style: textStyles.titleSmall),
            Text(
              'Target ${ScorecardRules.targetText(item)} · '
              'Result ${ScorecardRules.actualText(item) ?? '—'} · '
              'Weight ${ScorecardRules.number(item.weight)}%',
              style: textStyles.bodySmall,
            ),
            if (achievement != null)
              Text('${ScorecardRules.score(achievement)}%'),
            if (item.employeeComment case final String text)
              Text(text, style: textStyles.bodySmall),
            for (final KpiAttachment file in item.attachments)
              TextButton.icon(
                onPressed: () => onOpen(file),
                icon: const Icon(Icons.attach_file_rounded),
                label: Text(file.fileName),
              ),
          ],
        ),
      ),
    );
  }
}
