import 'dart:convert';
import 'dart:typed_data';

import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/repository_guard.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/network/api_client.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/utils/app_logger.dart';
import 'package:hr_employee_app/features/announcements/domain/announcement.dart';
import 'package:hr_employee_app/shared/helpers/mock_support.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';

/// Calls the mobile API (`docs/api_contracts.md` §15).
class AnnouncementsRepositoryImpl
    with RepositoryGuard
    implements AnnouncementsRepository {
  AnnouncementsRepositoryImpl({required this._client, required this.logger});

  final ApiClient _client;

  @override
  final AppLogger logger;

  @override
  Future<Result<PaginatedResponse<Announcement>>> getAnnouncements({
    required PageRequest page,
    bool onlyUnread = false,
  }) => guard(
    operation: 'getAnnouncements',
    () => _client.getPage<Announcement>(
      ApiEndpoints.announcements,
      page: page,
      queryParameters: <String, dynamic>{'onlyUnread': onlyUnread},
      fromItem: fromJson,
    ),
  );

  @override
  Future<Result<Announcement>> getAnnouncement(int id) => guard(
    operation: 'getAnnouncement',
    () => _client.get<Announcement>(
      ApiEndpoints.announcement(id),
      decode: (Object? data) => fromJson(Decode.object(data)),
    ),
  );

  @override
  Future<Result<void>> markRead(int id) => guard(
    operation: 'markAnnouncementRead',
    () => _client.postVoid(ApiEndpoints.announcementRead(id)),
  );

  @override
  Future<Result<void>> acknowledge(int id) => guard(
    operation: 'acknowledgeAnnouncement',
    () => _client.postVoid(ApiEndpoints.announcementAcknowledge(id)),
  );

  @override
  Future<Result<Uint8List>> downloadFile(int fileId) => guard(
    operation: 'downloadAnnouncementFile',
    () => _client.downloadBytes(ApiEndpoints.announcementFile(fileId)),
  );

  static Announcement fromJson(Map<String, dynamic> json) => Announcement(
    id: (json['id'] as num).toInt(),
    title: '${json['title']}',
    summary: '${json['summary']}',
    body: json['body'] as String? ?? '',
    category: '${json['category']}',
    priority: '${json['priority']}',
    isPinned: json['isPinned'] as bool? ?? false,
    requiresAck: json['requiresAck'] as bool? ?? false,
    publishedAt: DateTime.parse('${json['publishedAt']}').toLocal(),
    publishedBy: json['publishedBy'] as String?,
    readAt: _time(json['readAt']),
    acknowledgedAt: _time(json['acknowledgedAt']),
    files: <AnnouncementFile>[
      for (final Map<String, dynamic> file in Decode.objectList(
        json['files'] ?? <Object>[],
      ))
        AnnouncementFile(
          id: (file['id'] as num).toInt(),
          fileName: '${file['fileName']}',
          contentType: '${file['contentType']}',
          sizeBytes: (file['sizeBytes'] as num).toInt(),
          isCover: file['isCover'] as bool? ?? false,
        ),
    ],
  );

  static DateTime? _time(Object? value) =>
      value == null ? null : DateTime.parse('$value').toLocal();
}

/// Sample data. NOT A BACKEND.
class MockAnnouncementsRepository implements AnnouncementsRepository {
  MockAnnouncementsRepository()
    : _items = <Announcement>[
        Announcement(
          id: 2,
          title: 'Updated leave policy',
          summary: 'Please read the updated leave policy and confirm it.',
          body:
              'The leave policy has been updated.\n\n'
              '• Casual leave is requested one day ahead.\n'
              '• Medical leave needs a certificate from the third day.',
          category: 'Policy',
          priority: 'Important',
          isPinned: true,
          requiresAck: true,
          publishedAt: MockSupport.daysAgo(3),
          publishedBy: 'HR team',
          files: const <AnnouncementFile>[
            AnnouncementFile(
              id: 1,
              fileName: 'leave-policy.pdf',
              contentType: 'application/pdf',
              sizeBytes: 120000,
            ),
          ],
        ),
        Announcement(
          id: 1,
          title: 'Fire drill on Friday',
          summary: 'A fire drill takes place on Friday at 3 PM.',
          body:
              'Leave by the nearest stairs and meet at the car park. '
              'Do not use the lifts.',
          category: 'Safety',
          priority: 'Urgent',
          publishedAt: MockSupport.daysAgo(1),
          publishedBy: 'HR team',
        ),
      ];

  final List<Announcement> _items;

  @override
  Future<Result<PaginatedResponse<Announcement>>> getAnnouncements({
    required PageRequest page,
    bool onlyUnread = false,
  }) async {
    await MockSupport.delay();
    final List<Announcement> shown = _items
        .where((Announcement a) => !onlyUnread || a.isUnread)
        .toList();
    return Result<PaginatedResponse<Announcement>>.success(
      PaginatedResponse<Announcement>(
        items: MockSupport.page(shown, page.pageNumber, page.pageSize),
        pageNumber: page.pageNumber,
        pageSize: page.pageSize,
        totalCount: shown.length,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      ),
    );
  }

  @override
  Future<Result<Announcement>> getAnnouncement(int id) async {
    await MockSupport.delay();
    for (final Announcement a in _items) {
      if (a.id == id) return Result<Announcement>.success(a);
    }
    return const Result<Announcement>.failure(NotFoundFailure());
  }

  @override
  Future<Result<void>> markRead(int id) async {
    _update(id, (Announcement a) => a.copyWith(readAt: DateTime.now()));
    return const Result<void>.success(null);
  }

  @override
  Future<Result<void>> acknowledge(int id) async {
    _update(id, (Announcement a) => a.copyWith(acknowledgedAt: DateTime.now()));
    return const Result<void>.success(null);
  }

  @override
  Future<Result<Uint8List>> downloadFile(int fileId) async {
    await MockSupport.delay();
    return Result<Uint8List>.success(
      Uint8List.fromList(utf8.encode('%PDF-1.4\n% fictional sample\n')),
    );
  }

  void _update(int id, Announcement Function(Announcement a) change) {
    final int index = _items.indexWhere((Announcement a) => a.id == id);
    if (index >= 0) _items[index] = change(_items[index]);
  }
}
