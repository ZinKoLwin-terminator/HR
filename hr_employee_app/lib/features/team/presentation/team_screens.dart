import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_avatar.dart';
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
import 'package:hr_employee_app/features/team/presentation/team_request_screen.dart';
import 'package:hr_employee_app/shared/helpers/currency_formatter.dart';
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

/// The requests of one kind waiting for the manager, one short row each. A row
/// opens the request, where it is read in full and decided.
class TeamRequestsScreen extends ConsumerWidget {
  const TeamRequestsScreen({required this.kind, super.key});

  final TeamRequestKind kind;

  @override
  Widget build(BuildContext context, WidgetRef ref) => GrievanceScaffold(
    title: context.tr(_kindTitle(kind)),
    body: AsyncValueView<List<TeamRequest>>(
      value: ref.watch(teamRequestsProvider(kind)),
      onRetry: () => ref.invalidate(teamRequestsProvider(kind)),
      data: (List<TeamRequest> requests) => RefreshIndicator(
        onRefresh: () => ref.refresh(teamRequestsProvider(kind).future),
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
                separatorBuilder: (_, _) => Gap.sm,
                itemBuilder: (_, int index) => _RequestTile(
                  kind: kind,
                  request: requests[index],
                  onTap: () => context.pushNamed(
                    RouteNames.teamRequestDetail,
                    pathParameters: <String, String>{
                      RouteParams.teamKind: kind.wire,
                    },
                    extra: requests[index],
                  ),
                ),
              ),
      ),
    ),
  );
}

String _kindTitle(TeamRequestKind kind) => switch (kind) {
  TeamRequestKind.leave => 'Leave requests',
  TeamRequestKind.adjustment => 'Attendance corrections',
  TeamRequestKind.overtime => 'Overtime requests',
};

/// A request in the list: who, what and when in three short lines.
class _RequestTile extends StatelessWidget {
  const _RequestTile({
    required this.kind,
    required this.request,
    required this.onTap,
  });

  final TeamRequestKind kind;
  final TeamRequest request;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;
    final (IconData icon, Color accent) = teamKindIcon(kind);
    final String? dayPill = teamDayPill(kind, request);
    final String when = DateFormatter.isSameDay(request.start, request.end)
        ? DateFormatter.weekdayDayMonth(request.start)
        : DateFormatter.dateRange(request.start, request.end);

    return AppCard(
      onTap: onTap,
      child: Row(
        children: <Widget>[
          AppAvatar(name: request.employeeName, size: 44),
          Gap.wMd,
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  request.employeeName,
                  style: textStyles.titleSmall?.copyWith(
                    fontWeight: FontWeight.w800,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                Gap.xxs,
                Row(
                  children: <Widget>[
                    Icon(icon, size: AppSizes.iconSm, color: accent),
                    Gap.wXs,
                    Expanded(
                      child: Text(
                        request.title,
                        style: textStyles.bodyMedium?.copyWith(
                          fontWeight: FontWeight.w600,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
                Gap.xxs,
                Text(
                  dayPill == null ? when : '$when · $dayPill',
                  style: textStyles.bodySmall?.copyWith(
                    color: palette.textSecondary,
                  ),
                ),
              ],
            ),
          ),
          Icon(Icons.chevron_right_rounded, color: palette.textTertiary),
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

  Future<void> _pickDate() async {
    final DateTime now = DateTime.now();
    final DateTime? picked = await showDatePicker(
      context: context,
      initialDate: _date,
      firstDate: DateTime(now.year - 1, now.month, now.day),
      lastDate: now,
    );
    if (picked != null && mounted) {
      setState(() => _date = DateFormatter.dateOnly(picked));
    }
  }

  @override
  Widget build(BuildContext context) => GrievanceScaffold(
    title: context.tr('Team attendance'),
    body: Column(
      children: <Widget>[
        _Stepper(
          label: DateFormatter.weekdayDayMonth(_date),
          onTap: _pickDate,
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
                : _AttendanceList(people: people),
          ),
        ),
      ],
    ),
  );
}

StatusTone _attendanceTone(String status) => switch (status) {
  'Present' => StatusTone.positive,
  'Late' => StatusTone.warning,
  'Absent' => StatusTone.negative,
  'No record' => StatusTone.neutral,
  _ => StatusTone.info,
};

Color _toneColour(AppPalette palette, StatusTone tone) => switch (tone) {
  StatusTone.positive => palette.success,
  StatusTone.warning => palette.warning,
  StatusTone.negative => palette.danger,
  StatusTone.info => palette.info,
  StatusTone.neutral => palette.textTertiary,
};

/// The day's attendance: a row of counts that also filter, then one card each.
class _AttendanceList extends StatefulWidget {
  const _AttendanceList({required this.people});

  final List<TeamAttendance> people;

  @override
  State<_AttendanceList> createState() => _AttendanceListState();
}

class _AttendanceListState extends State<_AttendanceList> {
  static const List<String> _statuses = <String>[
    'Present',
    'Late',
    'Absent',
    'No record',
  ];

  String? _selected;

  int _count(String status) =>
      widget.people.where((TeamAttendance p) => p.status == status).length;

  @override
  Widget build(BuildContext context) {
    final List<TeamAttendance> shown = widget.people
        .where((TeamAttendance p) => _selected == null || p.status == _selected)
        .toList();

    return Column(
      children: <Widget>[
        Padding(
          padding: EdgeInsets.fromLTRB(
            AppSpacing.lg,
            AppSpacing.xs,
            AppSpacing.lg,
            AppSpacing.sm,
          ),
          child: Row(
            children: <Widget>[
              for (int i = 0; i < _statuses.length; i++) ...<Widget>[
                if (i > 0) Gap.wSm,
                Expanded(
                  child: _SummaryTile(
                    label: _statuses[i],
                    count: _count(_statuses[i]),
                    tone: _attendanceTone(_statuses[i]),
                    isSelected: _selected == _statuses[i],
                    onTap: () => setState(
                      () => _selected = _selected == _statuses[i]
                          ? null
                          : _statuses[i],
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
        Expanded(
          child: shown.isEmpty
              ? AppEmptyView(
                  title: context.tr('No direct reports'),
                  icon: Icons.groups_outlined,
                  isCompact: true,
                )
              : ListView.separated(
                  padding: EdgeInsets.fromLTRB(
                    AppSpacing.lg,
                    AppSpacing.sm,
                    AppSpacing.lg,
                    AppSpacing.xxxl,
                  ),
                  itemCount: shown.length,
                  separatorBuilder: (_, _) => Gap.sm,
                  itemBuilder: (_, int index) =>
                      _AttendanceTile(person: shown[index]),
                ),
        ),
      ],
    );
  }
}

/// A status and how many people have it; tapping it filters the list.
class _SummaryTile extends StatelessWidget {
  const _SummaryTile({
    required this.label,
    required this.count,
    required this.tone,
    required this.isSelected,
    required this.onTap,
  });

  final String label;
  final int count;
  final StatusTone tone;
  final bool isSelected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;
    final Color colour = _toneColour(palette, tone);

    return Material(
      color: isSelected ? colour : colour.withValues(alpha: 0.12),
      borderRadius: BorderRadius.circular(AppRadius.lg),
      child: InkWell(
        borderRadius: BorderRadius.circular(AppRadius.lg),
        onTap: onTap,
        child: Padding(
          padding: EdgeInsets.symmetric(
            vertical: AppSpacing.md,
            horizontal: AppSpacing.xs,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Text(
                '$count',
                style: textStyles.titleLarge?.copyWith(
                  fontWeight: FontWeight.w800,
                  color: isSelected ? palette.surface : palette.textPrimary,
                ),
              ),
              Gap.xxs,
              Text(
                context.tr(label),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: textStyles.labelSmall?.copyWith(
                  fontWeight: FontWeight.w700,
                  color: isSelected ? palette.surface : palette.textSecondary,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// One person's day: who, their status, and when they checked in and out.
class _AttendanceTile extends StatelessWidget {
  const _AttendanceTile({required this.person});

  final TeamAttendance person;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;
    final StatusTone tone = _attendanceTone(person.status);
    final Color colour = _toneColour(palette, tone);
    final bool hasTimes = person.checkIn != null || person.checkOut != null;

    return AppCard(
      child: Row(
        children: <Widget>[
          Stack(
            clipBehavior: Clip.none,
            children: <Widget>[
              AppAvatar(name: person.employeeName, size: 46),
              Positioned(
                right: -1,
                bottom: -1,
                child: Container(
                  width: 14,
                  height: 14,
                  decoration: BoxDecoration(
                    color: colour,
                    shape: BoxShape.circle,
                    border: Border.all(color: palette.surface, width: 2),
                  ),
                ),
              ),
            ],
          ),
          Gap.wMd,
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  person.employeeName,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: textStyles.titleSmall?.copyWith(
                    fontWeight: FontWeight.w800,
                  ),
                ),
                Gap.xxs,
                Text(
                  person.employeeCode,
                  style: textStyles.bodySmall?.copyWith(
                    color: palette.textSecondary,
                  ),
                ),
                if (hasTimes) ...<Widget>[
                  Gap.xs,
                  Row(
                    children: <Widget>[
                      _TimeLabel(
                        icon: Icons.login_rounded,
                        time: person.checkIn,
                      ),
                      Gap.wMd,
                      _TimeLabel(
                        icon: Icons.logout_rounded,
                        time: person.checkOut,
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
          Gap.wSm,
          StatusChip(
            label: person.lateMinutes > 0
                ? '${context.tr(person.status)} ${person.lateMinutes}m'
                : context.tr(person.status),
            tone: tone,
            isCompact: true,
          ),
        ],
      ),
    );
  }
}

class _TimeLabel extends StatelessWidget {
  const _TimeLabel({required this.icon, required this.time});

  final IconData icon;
  final String? time;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Icon(icon, size: AppSizes.iconSm, color: palette.textTertiary),
        Gap.wXs,
        Text(
          time ?? '—',
          style: Theme.of(context).textTheme.bodySmall?.copyWith(
            fontWeight: FontWeight.w600,
            color: palette.textPrimary,
          ),
        ),
      ],
    );
  }
}

/// The team's submitted, approved, rejected and cancelled leave of a month.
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
                : _TeamLeaveList(leave: leave),
          ),
        ),
      ],
    ),
  );
}

/// The month's leave as one card per request, earliest first, under a row of
/// status chips that count each kind and filter the list when tapped.
class _TeamLeaveList extends StatefulWidget {
  const _TeamLeaveList({required this.leave});

  final List<TeamLeave> leave;

  @override
  State<_TeamLeaveList> createState() => _TeamLeaveListState();
}

class _TeamLeaveListState extends State<_TeamLeaveList> {
  /// The statuses to filter by, in the order of the chips. `null` is all.
  static const List<(String?, String, StatusTone)> _filters =
      <(String?, String, StatusTone)>[
        (null, 'All', StatusTone.info),
        ('Submitted', 'Pending', StatusTone.warning),
        ('Approved', 'Approved', StatusTone.positive),
        ('Rejected', 'Rejected', StatusTone.negative),
        ('Cancelled', 'Cancelled', StatusTone.neutral),
      ];

  String? _selected;

  int _count(String? status) => status == null
      ? widget.leave.length
      : widget.leave.where((TeamLeave l) => l.status == status).length;

  @override
  Widget build(BuildContext context) {
    final List<TeamLeave> shown =
        widget.leave
            .where((TeamLeave l) => _selected == null || l.status == _selected)
            .toList()
          ..sort((TeamLeave a, TeamLeave b) => a.start.compareTo(b.start));

    return Column(
      children: <Widget>[
        SizedBox(
          height: 36,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            padding: EdgeInsets.symmetric(horizontal: AppSpacing.lg),
            itemCount: _filters.length,
            separatorBuilder: (_, _) => Gap.wSm,
            itemBuilder: (BuildContext context, int index) {
              final (String? status, String label, StatusTone tone) =
                  _filters[index];
              return _StatusFilterChip(
                label: label,
                count: _count(status),
                tone: tone,
                isSelected: status == _selected,
                onTap: () => setState(() => _selected = status),
              );
            },
          ),
        ),
        Expanded(
          child: shown.isEmpty
              ? AppEmptyView(
                  title: context.tr('No leave with this status'),
                  icon: Icons.event_available_outlined,
                  isCompact: true,
                )
              : ListView(
                  padding: EdgeInsets.fromLTRB(
                    AppSpacing.lg,
                    AppSpacing.md,
                    AppSpacing.lg,
                    AppSpacing.xxxl,
                  ),
                  children: <Widget>[
                    for (final TeamLeave l in shown) ...<Widget>[
                      _LeaveTile(leave: l),
                      Gap.sm,
                    ],
                  ],
                ),
        ),
      ],
    );
  }
}

/// A status and its count as a small pill, tinted by its tone and filled when
/// it is the one chosen.
class _StatusFilterChip extends StatelessWidget {
  const _StatusFilterChip({
    required this.label,
    required this.count,
    required this.tone,
    required this.isSelected,
    required this.onTap,
  });

  final String label;
  final int count;
  final StatusTone tone;
  final bool isSelected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final Color colour = switch (tone) {
      StatusTone.positive => palette.success,
      StatusTone.negative => palette.danger,
      StatusTone.neutral => palette.textSecondary,
      StatusTone.info => palette.textPrimary,
      _ => palette.warning,
    };
    final TextTheme textStyles = Theme.of(context).textTheme;

    return Material(
      color: isSelected ? colour : colour.withValues(alpha: 0.12),
      borderRadius: BorderRadius.circular(AppRadius.pill),
      child: InkWell(
        borderRadius: BorderRadius.circular(AppRadius.pill),
        onTap: onTap,
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: AppSpacing.md),
          child: Center(
            child: Text(
              '${context.tr(label)} $count',
              style: textStyles.labelLarge?.copyWith(
                color: isSelected ? palette.surface : palette.textPrimary,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// One person's leave: who, which type, when and how long, and its status.
class _LeaveTile extends StatelessWidget {
  const _LeaveTile({required this.leave});

  final TeamLeave leave;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;
    final bool isApproved = leave.status == 'Approved';
    final bool isRejected = leave.status == 'Rejected';
    final bool isCancelled = leave.status == 'Cancelled';
    final int days = leave.end.difference(leave.start).inDays + 1;
    final String length = leave.isHalfDay
        ? context.tr('Half day')
        : DayCountFormatter.format(days);

    return AppCard(
      onTap: () => context.pushNamed(RouteNames.teamLeaveDetail, extra: leave),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          AppAvatar(name: leave.employeeName, size: 44),
          Gap.wMd,
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Expanded(
                      child: Text(
                        leave.employeeName,
                        style: textStyles.titleSmall?.copyWith(
                          fontWeight: FontWeight.w800,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    Gap.wSm,
                    StatusChip(
                      // Submitted is "Pending" everywhere else in the app.
                      label: context.tr(
                        isApproved || isRejected || isCancelled
                            ? leave.status
                            : 'Pending',
                      ),
                      tone: isApproved
                          ? StatusTone.positive
                          : isRejected
                          ? StatusTone.negative
                          : isCancelled
                          ? StatusTone.neutral
                          : StatusTone.warning,
                      isCompact: true,
                    ),
                  ],
                ),
                Gap.xxs,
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
                        style: textStyles.bodyMedium?.copyWith(
                          fontWeight: FontWeight.w600,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
                Gap.xxs,
                Text(
                  '${DateFormatter.dateRange(leave.start, leave.end)} · $length',
                  style: textStyles.bodySmall?.copyWith(
                    color: palette.textSecondary,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Back, the period, forward: on a raised pill, above the list it moves.
class _Stepper extends StatelessWidget {
  const _Stepper({
    required this.label,
    required this.onBack,
    required this.onForward,
    this.onTap,
  });

  final String label;

  /// Opens a picker to jump to any period; the label is plain text without it.
  final VoidCallback? onTap;
  final VoidCallback? onBack;
  final VoidCallback? onForward;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;

    return Padding(
      padding: EdgeInsets.fromLTRB(
        AppSpacing.lg,
        AppSpacing.md,
        AppSpacing.lg,
        AppSpacing.sm,
      ),
      child: Container(
        padding: EdgeInsets.symmetric(horizontal: AppSpacing.xs),
        decoration: BoxDecoration(
          color: palette.surface,
          borderRadius: BorderRadius.circular(AppRadius.pill),
          border: Border.all(color: palette.border),
        ),
        child: Row(
          children: <Widget>[
            IconButton(
              onPressed: onBack,
              icon: const Icon(Icons.chevron_left_rounded),
              tooltip: MaterialLocalizations.of(context).previousPageTooltip,
            ),
            Expanded(
              child: InkWell(
                borderRadius: BorderRadius.circular(AppRadius.pill),
                onTap: onTap,
                child: Padding(
                  padding: EdgeInsets.symmetric(vertical: AppSpacing.sm),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: <Widget>[
                      if (onTap != null) ...<Widget>[
                        Icon(
                          Icons.calendar_month_outlined,
                          size: AppSizes.iconMd,
                          color: palette.textSecondary,
                        ),
                        Gap.wSm,
                      ],
                      Flexible(
                        child: Text(
                          label,
                          textAlign: TextAlign.center,
                          style: Theme.of(context).textTheme.titleSmall
                              ?.copyWith(fontWeight: FontWeight.w800),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            IconButton(
              onPressed: onForward,
              icon: const Icon(Icons.chevron_right_rounded),
              tooltip: MaterialLocalizations.of(context).nextPageTooltip,
            ),
          ],
        ),
      ),
    );
  }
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

  /// The step on its way to the server; its button shows the wait.
  ReviewStep? _step;

  bool get _isBusy => _step != null;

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
    setState(() => _step = step);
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
    setState(() => _step = null);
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
        isLoading: _step == ReviewStep.start,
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
      isLoading: _step == ReviewStep.approve,
      isEnabled: !_isBusy,
      onPressed: () => _take(ReviewStep.approve),
    ),
    Gap.sm,
    Row(
      children: <Widget>[
        Expanded(
          child: AppButton.secondary(
            label: context.tr('Return'),
            isLoading: _step == ReviewStep.giveBack,
            isEnabled: !_isBusy,
            onPressed: () => _take(ReviewStep.giveBack),
          ),
        ),
        Gap.wMd,
        Expanded(
          child: AppButton.danger(
            label: context.tr('Reject'),
            isLoading: _step == ReviewStep.reject,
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
