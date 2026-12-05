import 'dart:typed_data';

import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';

/// A file of an announcement: a PDF, or a picture. The cover is shown on top.
class AnnouncementFile {
  const AnnouncementFile({
    required this.id,
    required this.fileName,
    required this.contentType,
    required this.sizeBytes,
    this.isCover = false,
  });

  final int id;
  final String fileName;
  final String contentType;
  final int sizeBytes;
  final bool isCover;

  bool get isPicture => contentType.startsWith('image/');
}

/// Something HR told the employee. Plain text; the list leaves [body] empty.
class Announcement {
  const Announcement({
    required this.id,
    required this.title,
    required this.summary,
    required this.category,
    required this.priority,
    required this.publishedAt,
    this.body = '',
    this.isPinned = false,
    this.requiresAck = false,
    this.publishedBy,
    this.readAt,
    this.acknowledgedAt,
    this.files = const <AnnouncementFile>[],
  });

  final int id;
  final String title;
  final String summary;
  final String body;

  /// `General`, `Policy`, `Event`, `Holiday` or `Safety`.
  final String category;

  /// `Normal`, `Important` or `Urgent`.
  final String priority;
  final bool isPinned;

  /// HR asks the employee to confirm they read it.
  final bool requiresAck;
  final DateTime publishedAt;
  final String? publishedBy;
  final DateTime? readAt;
  final DateTime? acknowledgedAt;
  final List<AnnouncementFile> files;

  bool get isUnread => readAt == null;

  bool get needsAck => requiresAck && acknowledgedAt == null;

  AnnouncementFile? get cover {
    for (final AnnouncementFile file in files) {
      if (file.isCover) return file;
    }
    return null;
  }

  Announcement copyWith({DateTime? readAt, DateTime? acknowledgedAt}) =>
      Announcement(
        id: id,
        title: title,
        summary: summary,
        body: body,
        category: category,
        priority: priority,
        isPinned: isPinned,
        requiresAck: requiresAck,
        publishedAt: publishedAt,
        publishedBy: publishedBy,
        readAt: readAt ?? this.readAt,
        acknowledgedAt: acknowledgedAt ?? this.acknowledgedAt,
        files: files,
      );
}

/// The employee's announcements: only those for them, pinned first, then
/// newest. Anything else is "not found".
abstract interface class AnnouncementsRepository {
  Future<Result<PaginatedResponse<Announcement>>> getAnnouncements({
    required PageRequest page,
    bool onlyUnread = false,
  });

  Future<Result<Announcement>> getAnnouncement(int id);

  /// Records the first read. Idempotent.
  Future<Result<void>> markRead(int id);

  /// Confirms one that asks for it. Idempotent.
  Future<Result<void>> acknowledge(int id);

  Future<Result<Uint8List>> downloadFile(int fileId);
}
