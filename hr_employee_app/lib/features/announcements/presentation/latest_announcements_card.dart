import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/features/announcements/domain/announcement.dart';
import 'package:hr_employee_app/features/announcements/presentation/announcement_providers.dart';
import 'package:hr_employee_app/features/announcements/presentation/announcements_screen.dart';
import 'package:material_ui/material_ui.dart';

/// The newest announcements on the home screen. Hidden when there is none.
class LatestAnnouncementsCard extends ConsumerWidget {
  const LatestAnnouncementsCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final List<Announcement> items =
        ref.watch(latestAnnouncementsProvider).value ?? const <Announcement>[];
    if (items.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: EdgeInsets.only(bottom: AppSpacing.cardGap),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  context.tr('Announcements'),
                  style: Theme.of(context).textTheme.titleMedium,
                ),
              ),
              TextButton(
                onPressed: () => context.pushNamed(RouteNames.announcements),
                child: Text(context.tr('See all')),
              ),
            ],
          ),
          for (final Announcement a in items) ...<Widget>[
            AnnouncementTile(
              announcement: a,
              onTap: () async {
                await context.pushNamed(
                  RouteNames.announcementDetail,
                  pathParameters: <String, String>{
                    RouteParams.announcementId: '${a.id}',
                  },
                );
                ref.invalidate(latestAnnouncementsProvider);
              },
            ),
            SizedBox(height: AppSpacing.sm),
          ],
        ],
      ),
    );
  }
}
