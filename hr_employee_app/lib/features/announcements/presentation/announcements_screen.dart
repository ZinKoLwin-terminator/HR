import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/core/widgets/async_value_view.dart';
import 'package:hr_employee_app/core/widgets/paginated_list_view.dart';
import 'package:hr_employee_app/core/widgets/status_chip.dart';
import 'package:hr_employee_app/features/announcements/domain/announcement.dart';
import 'package:hr_employee_app/features/announcements/presentation/announcement_providers.dart';
import 'package:hr_employee_app/features/grievance/presentation/widgets/grievance_header.dart';
import 'package:hr_employee_app/shared/models/paginated_state.dart';
import 'package:material_ui/material_ui.dart';

/// What HR has told the employee: pinned first, then newest.
class AnnouncementsScreen extends ConsumerWidget {
  const AnnouncementsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => GrievanceScaffold(
    title: context.tr('Announcements'),
    subtitle: context.tr('What HR has told you'),
    body: AsyncValueView<PaginatedState<Announcement>>(
      value: ref.watch(announcementsProvider),
      loading: const PaginatedListSkeleton(lines: 2),
      onRetry: () => ref.invalidate(announcementsProvider),
      data: (PaginatedState<Announcement> state) =>
          PaginatedListView<Announcement>(
            items: state.items,
            hasMore: state.hasMore,
            isLoadingMore: state.isLoadingMore,
            loadMoreFailure: state.loadMoreFailure,
            padding: EdgeInsets.all(AppSpacing.lg),
            separator: SizedBox(height: AppSpacing.md),
            emptyTitle: context.tr('No announcements'),
            emptyMessage: context.tr('Announcements from HR appear here.'),
            emptyIcon: Icons.campaign_outlined,
            onRefresh: () => ref.read(announcementsProvider.notifier).refresh(),
            onLoadMore: () =>
                ref.read(announcementsProvider.notifier).loadMore(),
            itemBuilder: (_, Announcement a, _) => AnnouncementTile(
              announcement: a,
              onTap: () async {
                await context.pushNamed(
                  RouteNames.announcementDetail,
                  pathParameters: <String, String>{
                    RouteParams.announcementId: '${a.id}',
                  },
                );
                // The read and the confirmation change the list.
                ref.invalidate(announcementsProvider);
              },
            ),
          ),
    ),
  );
}

StatusTone priorityTone(String priority) => switch (priority) {
  'Urgent' => StatusTone.negative,
  'Important' => StatusTone.warning,
  _ => StatusTone.neutral,
};

/// The glyph that stands for a category on the tile and the detail page.
IconData categoryIcon(String category) => switch (category) {
  'Policy' => Icons.policy_outlined,
  'Event' => Icons.event_outlined,
  'Holiday' => Icons.beach_access_outlined,
  'Safety' => Icons.health_and_safety_outlined,
  _ => Icons.campaign_outlined,
};

/// The icon plate colours for a priority: urgent and important announcements
/// stand out from the gold of the ordinary ones.
(Color ink, Color surface) priorityColors(
  AppPalette palette,
  String priority,
) => switch (priority) {
  'Urgent' => (palette.danger, palette.dangerSurface),
  'Important' => (palette.warning, palette.warningSurface),
  _ => (palette.brandInk, palette.primarySurface),
};

/// One announcement in a list: an icon plate, the headline and a summary.
/// Unread ones are bold, with a gold dot.
class AnnouncementTile extends StatelessWidget {
  const AnnouncementTile({
    required this.announcement,
    required this.onTap,
    super.key,
  });

  final Announcement announcement;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final Announcement a = announcement;
    final AppPalette palette = context.palette;
    final TextTheme text = Theme.of(context).textTheme;
    final (Color ink, Color surface) = priorityColors(palette, a.priority);
    final TextStyle? muted = text.bodySmall?.copyWith(
      color: palette.textTertiary,
    );

    return AppCard(
      onTap: onTap,
      padding: EdgeInsets.all(AppSpacing.md + AppSpacing.xs),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Stack(
            clipBehavior: Clip.none,
            children: <Widget>[
              Container(
                height: 44.r,
                width: 44.r,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: surface,
                  borderRadius: AppRadius.field,
                ),
                child: Icon(categoryIcon(a.category), color: ink, size: 22.r),
              ),
              if (a.isUnread)
                Positioned(
                  top: -3,
                  right: -3,
                  child: Container(
                    height: 12.r,
                    width: 12.r,
                    decoration: BoxDecoration(
                      color: AppColors.goldDeep,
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
                Row(
                  children: <Widget>[
                    if (a.isPinned) ...<Widget>[
                      Icon(
                        Icons.push_pin_rounded,
                        size: 14.r,
                        color: palette.brandInk,
                        semanticLabel: context.tr('Pinned'),
                      ),
                      Gap.wXs,
                    ],
                    Expanded(
                      child: Text(
                        a.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: text.titleSmall?.copyWith(
                          fontWeight: a.isUnread
                              ? FontWeight.w800
                              : FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
                if (a.summary.isNotEmpty) ...<Widget>[
                  Gap.xs,
                  Text(
                    a.summary,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: text.bodyMedium?.copyWith(
                      color: palette.textSecondary,
                      height: 1.35,
                    ),
                  ),
                ],
                Gap.sm,
                Wrap(
                  spacing: AppSpacing.sm,
                  runSpacing: AppSpacing.xs,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: <Widget>[
                    if (a.priority != 'Normal')
                      StatusChip(
                        label: context.tr(a.priority),
                        tone: priorityTone(a.priority),
                        isCompact: true,
                      ),
                    if (a.needsAck)
                      StatusChip(
                        label: context.tr('Please confirm'),
                        tone: StatusTone.warning,
                        icon: Icons.task_alt_rounded,
                        isCompact: true,
                      ),
                    Text(
                      <String>[
                        DateFormatter.dayMonthYear(a.publishedAt),
                        context.tr(a.category),
                      ].join(' · '),
                      style: muted,
                    ),
                  ],
                ),
              ],
            ),
          ),
          Gap.wXs,
          Padding(
            padding: EdgeInsets.only(top: AppSpacing.sm),
            child: Icon(
              Icons.chevron_right_rounded,
              color: palette.textTertiary,
            ),
          ),
        ],
      ),
    );
  }
}
