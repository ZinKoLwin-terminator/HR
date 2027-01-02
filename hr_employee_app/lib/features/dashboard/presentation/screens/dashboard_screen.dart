import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/widgets/app_loading_indicator.dart';
import 'package:hr_employee_app/core/widgets/app_snackbar.dart';
import 'package:hr_employee_app/core/widgets/async_value_view.dart';
import 'package:hr_employee_app/core/widgets/responsive_layout.dart';
import 'package:hr_employee_app/features/announcements/presentation/latest_announcements_card.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_rules.dart';
import 'package:hr_employee_app/features/attendance/domain/usecases/punch_attendance_usecase.dart';
import 'package:hr_employee_app/features/attendance/presentation/providers/attendance_controllers.dart';
import 'package:hr_employee_app/features/attendance/presentation/widgets/place_choice_sheet.dart';
import 'package:hr_employee_app/features/attendance/presentation/widgets/punch_problem_dialog.dart';
import 'package:hr_employee_app/features/dashboard/domain/entities/dashboard_summary.dart';
import 'package:hr_employee_app/features/dashboard/domain/usecases/get_dashboard_summary_usecase.dart';
import 'package:hr_employee_app/features/dashboard/presentation/providers/dashboard_controller.dart';
import 'package:hr_employee_app/features/dashboard/presentation/widgets/dashboard_bento.dart';
import 'package:hr_employee_app/features/dashboard/presentation/widgets/dashboard_header.dart';
import 'package:hr_employee_app/features/dashboard/presentation/widgets/quick_actions_grid.dart';
import 'package:hr_employee_app/features/dashboard/presentation/widgets/recent_notifications_list.dart';
import 'package:hr_employee_app/features/notifications/domain/entities/app_notification.dart';
import 'package:hr_employee_app/features/workday/presentation/overtime_prompt.dart';
import 'package:material_ui/material_ui.dart';

/// The home screen.
///
/// One aggregate request fills it (see `GetDashboardSummaryUseCase`), so the
/// first screen after sign-in costs a single round trip.
class DashboardScreen extends ConsumerWidget {
  const DashboardScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<DashboardSummary> summary = ref.watch(
      dashboardControllerProvider,
    );

    // The scaffold keeps the neutral background: the header paints its own
    // status-bar area, so there is no coloured strip left for the scaffold
    // to match.
    return Scaffold(
      body: AsyncValueView<DashboardSummary>(
        value: summary,
        loadingMessages: const <String>[
          'Loading your day…',
          "Checking today's attendance…",
          'Counting your leave…',
        ],
        loading: const _DashboardSkeleton(),
        onRetry: () => ref.invalidate(dashboardControllerProvider),
        data: (DashboardSummary data) => _DashboardBody(summary: data),
      ),
    );
  }
}

class _DashboardBody extends ConsumerStatefulWidget {
  const _DashboardBody({required this.summary});

  final DashboardSummary summary;

  @override
  ConsumerState<_DashboardBody> createState() => _DashboardBodyState();
}

class _DashboardBodyState extends ConsumerState<_DashboardBody> {
  Future<void> _punch(
    PunchDirection direction, {
    AttendancePlace? place,
  }) async {
    var chosen = place;
    if (direction == PunchDirection.checkIn && chosen == null) {
      // Where the check-in is made, when the server allows more than one place today.
      final PlaceChoice choice = await PlaceChoiceSheet.ask(context, ref);
      if (!choice.proceed || !mounted) {
        return;
      }
      chosen = choice.place;
    }

    final bool succeeded = await ref
        .read(punchControllerProvider.notifier)
        .punch(direction, place: chosen);

    if (!mounted) {
      return;
    }
    if (succeeded) {
      AppSnackBar.success(
        context,
        direction == PunchDirection.checkIn ? 'Checked in.' : 'Checked out.',
      );
      if (direction == PunchDirection.checkOut) {
        await OvertimePrompt.afterCheckOut(context, ref);
      }
      return;
    }

    final Failure? failure = ref.read(punchControllerProvider).failureOrNull;
    if (failure != null) {
      await PunchProblemDialog.handle(
        context,
        ref,
        failure,
        retry: () => _punch(direction, place: chosen),
      );
    }
  }

  void _openNotification(AppNotification notification) {
    context.pushNamed(
      RouteNames.notificationDetail,
      pathParameters: <String, String>{
        RouteParams.notificationId: notification.id,
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final DashboardSummary summary = widget.summary;
    final AppPalette palette = context.palette;
    final ColorScheme colors = Theme.of(context).colorScheme;
    final bool isPunching = ref.watch(punchControllerProvider).isSubmitting;

    final Widget header = DashboardHeader(
      profile: summary.profile,
      unreadCount: summary.unreadNotificationCount,
      attendance: summary.todayAttendance,
      isPunching: isPunching,
      onCheckIn: () => _punch(PunchDirection.checkIn),
      onCheckOut: () => _punch(PunchDirection.checkOut),
      onViewAttendance: () => context.goNamed(RouteNames.attendance),
      onNotificationsTap: () => context.pushNamed(RouteNames.notifications),
      onProfileTap: () => context.goNamed(RouteNames.profile),
    );

    final Widget cards = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        DashboardBento(
          balances: summary.leaveBalances,
          totalRemainingDays: summary.totalRemainingLeaveDays,
          maxVisibleBalances: GetDashboardSummaryUseCase.visibleLeaveBalances,
          onLeaveTap: () => context.goNamed(RouteNames.leave),
          onPayslipsTap: () => context.goNamed(RouteNames.payslip),
        ),
        SizedBox(height: AppSpacing.md),
        QuickActionsGrid(
          actions: <QuickAction>[
            QuickAction(
              label: context.tr('Apply leave'),
              icon: Icons.post_add_rounded,
              onTap: () => context.pushNamed(RouteNames.applyLeave),
            ),
            QuickAction(
              label: context.tr('My leave'),
              icon: Icons.event_available_rounded,
              tint: colors.secondary,
              onTap: () => context.goNamed(RouteNames.leave),
            ),
            QuickAction(
              label: context.tr('Attendance'),
              icon: Icons.history_rounded,
              tint: palette.warning,
              onTap: () => context.goNamed(RouteNames.attendance),
            ),
          ],
        ),
        SizedBox(height: AppSpacing.cardGap),
        const LatestAnnouncementsCard(),
        RecentNotificationsList(
          notifications: summary.recentNotifications,
          onSeeAll: () => context.pushNamed(RouteNames.notifications),
          onNotificationTap: _openNotification,
        ),
      ],
    );

    // Wide landscape: the header (with the punch controls) takes the left
    // pane and the cards the right, each scrolling on its own.
    if (ResponsiveLayout.isWide(context)) {
      return AnnotatedRegion<SystemUiOverlayStyle>(
        value: SystemUiOverlayStyle.dark,
        child: RefreshIndicator(
          onRefresh: () =>
              ref.read(dashboardControllerProvider.notifier).refresh(),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Expanded(
                flex: 5,
                child: SingleChildScrollView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  child: header,
                ),
              ),
              Expanded(
                flex: 6,
                child: SingleChildScrollView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: EdgeInsets.fromLTRB(
                    AppSpacing.lg,
                    AppSpacing.xl,
                    AppSpacing.lg,
                    AppSpacing.xxxl,
                  ),
                  child: cards,
                ),
              ),
            ],
          ),
        ),
      );
    }

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.dark,
      child: RefreshIndicator(
        onRefresh: () =>
            ref.read(dashboardControllerProvider.notifier).refresh(),
        child: CustomScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          slivers: <Widget>[
            // Header and body are one sliver, not two, because the body is
            // pulled up over the header: a viewport paints its slivers back
            // to front, so as separate slivers the header would paint over
            // the sheet that is meant to overlap it.
            SliverToBoxAdapter(
              child: Column(
                children: <Widget>[
                  header,
                  // A transform rather than a negative margin: it moves the
                  // painted sheet without taking the gap out of the scroll
                  // extent, so the last card still clears the bottom bar.
                  Transform.translate(
                    offset: const Offset(0, -DashboardHeader.overlap),
                    child: _Sheet(child: cards),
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

/// The page body: a Cloud-coloured sheet with rounded top corners that rides
/// up over the header's foot.
class _Sheet extends StatelessWidget {
  const _Sheet({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: BoxDecoration(
        color: Theme.of(context).scaffoldBackgroundColor,
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(AppRadius.xl * 1.2),
        ),
      ),
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          AppSpacing.lg,
          AppSpacing.lg,
          AppSpacing.lg,
          AppSpacing.xxxl,
        ),
        child: child,
      ),
    );
  }
}

/// First-load placeholder.
///
/// Mirrors the real layout — gradient header, then overlapping cards — so the
/// page does not jump when the data arrives.
class _DashboardSkeleton extends StatelessWidget {
  const _DashboardSkeleton();

  @override
  Widget build(BuildContext context) {
    // A scroll view, so that a short screen cuts the cards off as it does on
    // the real page instead of overflowing. It is a picture: never scrolled.
    return SingleChildScrollView(
      physics: const NeverScrollableScrollPhysics(),
      child: Column(
        children: <Widget>[
          // Roughly the real header's height, so the page does not jump far
          // when the data arrives.
          const ColoredBox(
            color: AppColors.brand,
            child: SafeArea(
              bottom: false,
              child: SizedBox(width: double.infinity, height: 440),
            ),
          ),
          Transform.translate(
            offset: const Offset(0, -DashboardHeader.overlap),
            child: _Sheet(
              child: Column(
                children: <Widget>[
                  const AppSkeletonCard(lines: 4),
                  SizedBox(height: AppSpacing.cardGap),
                  const AppSkeletonCard(lines: 2),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
