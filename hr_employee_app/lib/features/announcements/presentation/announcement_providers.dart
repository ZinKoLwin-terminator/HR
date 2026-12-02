import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/providers/paginated_list_notifier.dart';
import 'package:hr_employee_app/features/announcements/data/announcements_repository_impl.dart';
import 'package:hr_employee_app/features/announcements/domain/announcement.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';
import 'package:hr_employee_app/shared/models/paginated_state.dart';

final Provider<AnnouncementsRepository> announcementsRepositoryProvider =
    Provider<AnnouncementsRepository>(
      (Ref ref) => ref.watch(appConfigProvider).useMockData
          ? MockAnnouncementsRepository()
          : AnnouncementsRepositoryImpl(
              client: ref.watch(apiClientProvider),
              logger: ref.watch(appLoggerProvider),
            ),
    );

class AnnouncementsController extends PaginatedListNotifier<Announcement> {
  @override
  Future<Result<PaginatedResponse<Announcement>>> fetchPage(PageRequest page) =>
      ref.read(announcementsRepositoryProvider).getAnnouncements(page: page);

  @override
  Object identityOf(Announcement item) => item.id;
}

/// Dropped with its screen, so the next person to sign in never sees it.
final announcementsProvider =
    AsyncNotifierProvider.autoDispose<
      AnnouncementsController,
      PaginatedState<Announcement>
    >(AnnouncementsController.new);

/// The newest few, for the home screen. Empty when there is none or it fails:
/// the home screen never shows an error for them.
final latestAnnouncementsProvider =
    FutureProvider.autoDispose<List<Announcement>>((Ref ref) async {
      final Result<PaginatedResponse<Announcement>> page = await ref
          .watch(announcementsRepositoryProvider)
          .getAnnouncements(page: const PageRequest(pageSize: 3));
      return page.valueOrNull?.items ?? const <Announcement>[];
    });

/// One announcement. Opening it records the first read.
final announcementProvider = FutureProvider.autoDispose
    .family<Announcement, int>((Ref ref, int id) async {
      final AnnouncementsRepository repository = ref.watch(
        announcementsRepositoryProvider,
      );
      final Announcement announcement = (await repository.getAnnouncement(id))
          .valueOrThrow();
      if (announcement.isUnread) {
        // Best effort: a failure only means it is counted next time.
        await repository.markRead(id);
      }
      return announcement;
    });

/// The bytes of a file (the cover picture is shown from them).
final announcementFileProvider = FutureProvider.autoDispose
    .family<Uint8List, int>(
      (Ref ref, int fileId) async =>
          (await ref
                  .watch(announcementsRepositoryProvider)
                  .downloadFile(fileId))
              .valueOrThrow(),
    );
