import 'package:flutter_riverpod/flutter_riverpod.dart';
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

/// One announcement in a list: bold while unread.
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
    final TextTheme text = Theme.of(context).textTheme;
    final TextStyle? muted = text.bodySmall?.copyWith(
      color: context.palette.textSecondary,
    );
    return AppCard(
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              if (a.isPinned) ...<Widget>[
                Icon(
                  Icons.push_pin_rounded,
                  size: 16,
                  semanticLabel: context.tr('Pinned'),
                ),
                Gap.wXs,
              ],
              Expanded(
                child: Text(
                  a.title,
                  style: a.isUnread
                      ? text.titleSmall?.copyWith(fontWeight: FontWeight.w800)
                      : text.titleSmall,
                ),
              ),
              if (a.priority != 'Normal')
                StatusChip(
                  label: context.tr(a.priority),
                  tone: priorityTone(a.priority),
                  isCompact: true,
                ),
            ],
          ),
          Gap.xs,
          Text(a.summary, maxLines: 2, overflow: TextOverflow.ellipsis),
          Gap.xs,
          Text(
            <String>[
              DateFormatter.dayMonthYear(a.publishedAt),
              context.tr(a.category),
              if (a.isUnread) context.tr('New'),
              if (a.needsAck) context.tr('Please confirm'),
            ].join(' · '),
            style: muted,
          ),
        ],
      ),
    );
  }
}
