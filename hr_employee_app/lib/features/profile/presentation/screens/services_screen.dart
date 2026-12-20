import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/widgets/pull_to_refresh.dart';
import 'package:hr_employee_app/features/grievance/presentation/widgets/grievance_header.dart';
import 'package:hr_employee_app/features/team/domain/team.dart';
import 'package:hr_employee_app/features/team/presentation/team_providers.dart';
import 'package:material_ui/material_ui.dart';

/// The self-service pages behind the tab bar's centre button, as a grid of
/// icon tiles in a few groups.
class ServicesScreen extends ConsumerWidget {
  const ServicesScreen({super.key});

  static const List<_Group> _groups = <_Group>[
    _Group(
      title: 'Pay and requests',
      services: <_Service>[
        _Service(
          icon: Icons.receipt_long_rounded,
          label: 'Payslip',
          route: RouteNames.payslip,
          tint: AppColors.steelBlue,
          // Its own branch, so switch to it rather than stack it here.
          isBranch: true,
        ),
        _Service(
          icon: Icons.edit_calendar_rounded,
          label: 'Requests',
          route: RouteNames.workRequests,
          tint: AppColors.accent,
        ),
        _Service(
          icon: Icons.gavel_rounded,
          label: 'Fines',
          route: RouteNames.fines,
          tint: AppColors.error,
        ),
      ],
    ),
    _Group(
      title: 'My work',
      services: <_Service>[
        _Service(
          icon: Icons.calendar_view_week_rounded,
          label: 'Schedule',
          route: RouteNames.schedule,
          // Indigo rather than navy, so the icon still reads in dark mode.
          tint: Color(0xFF6366F1),
        ),
        _Service(
          icon: Icons.flag_rounded,
          label: 'KPIs',
          route: RouteNames.scorecards,
          tint: AppColors.success,
        ),
        _Service(
          icon: Icons.folder_rounded,
          label: 'Documents',
          route: RouteNames.documents,
          tint: AppColors.violet,
        ),
      ],
    ),
    _Group(
      title: 'Company',
      services: <_Service>[
        _Service(
          icon: Icons.campaign_rounded,
          label: 'Announcements',
          route: RouteNames.announcements,
          tint: AppColors.warning,
        ),
        _Service(
          icon: Icons.forum_rounded,
          label: 'Grievances',
          route: RouteNames.grievances,
          tint: AppColors.info,
        ),
      ],
    ),
  ];

  /// The approvals a manager can act on, one tile each, for what their role
  /// allows (see `TeamSummary`). Empty for somebody who manages nobody.
  static _Group? _approvalGroup(TeamSummary team) {
    if (!team.isManager) {
      return null;
    }
    return _Group(
      title: 'Approval',
      services: <_Service>[
        if (team.canApproveLeave) ...<_Service>[
          _Service(
            icon: Icons.event_available_rounded,
            label: 'Leave requests',
            route: RouteNames.teamRequests,
            pathParameters: <String, String>{
              RouteParams.teamKind: TeamRequestKind.leave.wire,
            },
            tint: AppColors.success,
            count: team.pendingLeave,
          ),
          const _Service(
            icon: Icons.calendar_month_rounded,
            label: 'Team leave',
            route: RouteNames.teamLeave,
            tint: AppColors.steelBlue,
          ),
        ],
        if (team.canApproveAttendance) ...<_Service>[
          _Service(
            icon: Icons.edit_calendar_rounded,
            label: 'Attendance corrections',
            route: RouteNames.teamRequests,
            pathParameters: <String, String>{
              RouteParams.teamKind: TeamRequestKind.adjustment.wire,
            },
            tint: AppColors.accent,
            count: team.pendingAdjustments,
          ),
          _Service(
            icon: Icons.more_time_rounded,
            label: 'Overtime requests',
            route: RouteNames.teamRequests,
            pathParameters: <String, String>{
              RouteParams.teamKind: TeamRequestKind.overtime.wire,
            },
            tint: AppColors.warning,
            count: team.pendingOvertime,
          ),
          const _Service(
            icon: Icons.fact_check_rounded,
            label: 'Team attendance',
            route: RouteNames.teamAttendance,
            tint: AppColors.info,
          ),
        ],
        if (team.canReviewKpi)
          _Service(
            icon: Icons.flag_rounded,
            label: 'KPI reviews',
            route: RouteNames.teamReviews,
            tint: AppColors.violet,
            count: team.pendingReviews,
          ),
      ],
    );
  }

  /// The groups to show: the approval one comes last, and only for a manager.
  static List<_Group> _groupsFor(WidgetRef ref) {
    final TeamSummary? team = ref.watch(teamSummaryProvider).value;
    final _Group? approval = team == null ? null : _approvalGroup(team);
    return <_Group>[..._groups, ?approval];
  }

  static void _push(BuildContext context, _Service service) =>
      context.pushNamed(service.route, pathParameters: service.pathParameters);

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return GrievanceScaffold(
      title: context.tr('Services'),
      subtitle: context.tr('Requests, schedule, documents and more'),
      body: PullToRefresh(
        onRefresh: () => ref.refresh(teamSummaryProvider.future),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: EdgeInsets.fromLTRB(
            AppSpacing.lg,
            AppSpacing.lg,
            AppSpacing.lg,
            AppSpacing.xxxl,
          ),
          children: <Widget>[
            for (final _Group group in _groupsFor(ref)) ...<Widget>[
              _GroupCard(group: group),
              Gap.md,
            ],
          ],
        ),
      ),
    );
  }
}

/// One group: its title and a row of tiles, in a white card.
class _GroupCard extends StatelessWidget {
  const _GroupCard({required this.group});

  /// Tiles per row. Three keeps the labels on one line at phone width.
  static const int _columns = 3;

  final _Group group;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;

    return Container(
      padding: EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.sm,
      ),
      decoration: BoxDecoration(
        color: palette.surface,
        borderRadius: BorderRadius.circular(AppRadius.xl),
        boxShadow: const <BoxShadow>[
          BoxShadow(
            color: AppColors.shadow,
            blurRadius: 16,
            offset: Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Padding(
            padding: EdgeInsets.symmetric(horizontal: AppSpacing.xs),
            child: Text(
              context.tr(group.title),
              style: Theme.of(context).textTheme.titleSmall
                  ?.copyWith(fontWeight: FontWeight.w800),
            ),
          ),
          Gap.sm,
          GridView.count(
            crossAxisCount: _columns,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            padding: EdgeInsets.zero,
            childAspectRatio: 1.05,
            children: <Widget>[
              for (final _Service service in group.services)
                _ServiceTile(service: service),
            ],
          ),
        ],
      ),
    );
  }
}

/// A tinted round icon with its label underneath.
class _ServiceTile extends StatelessWidget {
  const _ServiceTile({required this.service});

  final _Service service;

  @override
  Widget build(BuildContext context) {
    final String label = context.tr(service.label);

    return Semantics(
      button: true,
      label: label,
      child: ExcludeSemantics(
        child: InkWell(
          borderRadius: BorderRadius.circular(AppRadius.lg),
          onTap: () {
            if (service.isBranch) {
              context.goNamed(service.route);
            } else {
              ServicesScreen._push(context, service);
            }
          },
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: <Widget>[
              Container(
                height: 52,
                width: 52,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: service.tint.withValues(alpha: 0.12),
                ),
                alignment: Alignment.center,
                child: Badge(
                  isLabelVisible: service.count > 0,
                  label: Text('${service.count}'),
                  child: Icon(service.icon, size: 26, color: service.tint),
                ),
              ),
              Gap.sm,
              Text(
                label,
                textAlign: TextAlign.center,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.labelMedium
                    ?.copyWith(fontWeight: FontWeight.w700),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Group {
  const _Group({required this.title, required this.services});

  final String title;
  final List<_Service> services;
}

class _Service {
  const _Service({
    required this.icon,
    required this.label,
    required this.route,
    required this.tint,
    this.pathParameters = const <String, String>{},
    this.count = 0,
    this.isBranch = false,
  });

  final IconData icon;
  final String label;
  final String route;
  final Color tint;
  final Map<String, String> pathParameters;

  /// Waiting items, shown as a badge on the icon.
  final int count;
  final bool isBranch;
}
