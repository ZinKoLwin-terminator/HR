import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/features/announcements/data/announcements_repository_impl.dart';
import 'package:hr_employee_app/features/announcements/domain/announcement.dart';
import 'package:hr_employee_app/features/announcements/presentation/announcement_detail_screen.dart';
import 'package:hr_employee_app/features/announcements/presentation/announcement_providers.dart';
import 'package:hr_employee_app/features/announcements/presentation/announcements_screen.dart';
import 'package:hr_employee_app/features/notifications/domain/entities/app_notification.dart';
import 'package:hr_employee_app/features/notifications/presentation/widgets/notification_links.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';
import 'package:material_ui/material_ui.dart';

import '../../helpers/test_doubles.dart';

class _Repository implements AnnouncementsRepository {
  _Repository(this.items);

  final List<Announcement> items;
  final List<int> read = <int>[];
  final List<int> acknowledged = <int>[];

  @override
  Future<Result<PaginatedResponse<Announcement>>> getAnnouncements({
    required PageRequest page,
    bool onlyUnread = false,
  }) async => Result<PaginatedResponse<Announcement>>.success(
    PaginatedResponse<Announcement>(
      items: items,
      pageNumber: 1,
      pageSize: page.pageSize,
      totalCount: items.length,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    ),
  );

  @override
  Future<Result<Announcement>> getAnnouncement(int id) async {
    for (final Announcement a in items) {
      if (a.id == id) return Result<Announcement>.success(a);
    }
    return const Result<Announcement>.failure(NotFoundFailure());
  }

  @override
  Future<Result<void>> markRead(int id) async {
    read.add(id);
    return const Result<void>.success(null);
  }

  @override
  Future<Result<void>> acknowledge(int id) async {
    acknowledged.add(id);
    return const Result<void>.success(null);
  }

  @override
  Future<Result<Uint8List>> downloadFile(int fileId) async =>
      Result<Uint8List>.success(Uint8List(0));
}

void main() {
  final Announcement policy = Announcement(
    id: 7,
    title: 'Updated leave policy',
    summary: 'Please read and confirm.',
    body: 'Line one\nLine two',
    category: 'Policy',
    priority: 'Important',
    isPinned: true,
    requiresAck: true,
    publishedAt: DateTime(2026, 11, 9, 10),
    publishedBy: 'HR team',
  );

  Future<_Repository> pump(
    WidgetTester tester, {
    String location = '/announcements',
    AppLanguage language = AppLanguage.english,
  }) async {
    tester.view.physicalSize = const Size(1200, 4000);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final _Repository repository = _Repository(<Announcement>[policy]);
    final GoRouter router = GoRouter(
      initialLocation: location,
      routes: <RouteBase>[
        GoRoute(
          path: '/announcements',
          name: RouteNames.announcements,
          builder: (_, _) => AppLanguageScope(
            language: language,
            child: const AnnouncementsScreen(),
          ),
          routes: <RouteBase>[
            GoRoute(
              path: ':announcementId',
              name: RouteNames.announcementDetail,
              builder: (_, GoRouterState state) => AnnouncementDetailScreen(
                announcementId: int.parse(
                  state.pathParameters[RouteParams.announcementId]!,
                ),
              ),
            ),
          ],
        ),
      ],
    );
    addTearDown(router.dispose);
    await tester.pumpWidget(
      ProviderScope(
        retry: (_, _) => null,
        overrides: [
          appConfigProvider.overrideWithValue(testConfig),
          appLoggerProvider.overrideWithValue(silentLogger()),
          announcementsRepositoryProvider.overrideWithValue(repository),
        ],
        child: ScreenUtilInit(
          designSize: AppSizes.designSize,
          builder: (_, _) =>
              MaterialApp.router(theme: AppTheme.light, routerConfig: router),
        ),
      ),
    );
    await tester.pumpAndSettle();
    return repository;
  }

  test('reads the answers of the API', () {
    final Announcement a = AnnouncementsRepositoryImpl.fromJson(
      <String, dynamic>{
        'id': 7,
        'title': 'Office closed',
        'summary': 'Friday',
        'body': '',
        'category': 'Holiday',
        'priority': 'Urgent',
        'isPinned': true,
        'requiresAck': false,
        'publishedAt': '2026-11-09T03:30:00+00:00',
        'publishedBy': 'HR',
        'readAt': null,
        'acknowledgedAt': null,
        'files': <Object>[
          <String, dynamic>{
            'id': 3,
            'fileName': 'cover.png',
            'contentType': 'image/png',
            'sizeBytes': 10,
            'isCover': true,
          },
        ],
      },
    );
    expect((a.id, a.isUnread, a.cover?.id), (7, true, 3));
    expect(a.publishedAt.toUtc(), DateTime.utc(2026, 11, 9, 3, 30));
  });

  test('an announcement link opens the announcement', () {
    final NotificationDestination? destination = notificationDestination(
      AppNotification(
        id: '1',
        title: 'Office closed',
        body: 'Friday',
        type: NotificationType.announcement,
        createdAt: DateTime(2026, 11, 9),
        deepLink: 'hrapp://announcement/7',
      ),
    );
    expect(destination?.name, RouteNames.announcementDetail);
    expect(destination?.params[RouteParams.announcementId], '7');
  });

  testWidgets('lists, opens, records the read and confirms', (
    WidgetTester tester,
  ) async {
    final _Repository repository = await pump(tester);
    expect(find.text('Updated leave policy'), findsOneWidget);
    expect(find.textContaining('Please confirm'), findsOneWidget);

    await tester.tap(find.text('Updated leave policy'));
    await tester.pumpAndSettle();
    expect(find.text('Line one\nLine two'), findsOneWidget);
    expect(repository.read, <int>[7]);

    await tester.tap(find.text('I have read it'));
    await tester.pumpAndSettle();
    expect(repository.acknowledged, <int>[7]);
    expect(find.text('I have read it'), findsNothing);
  });

  testWidgets('is in Myanmar when chosen', (WidgetTester tester) async {
    await pump(tester, language: AppLanguage.myanmar);
    expect(find.text('ကြေညာချက်များ'), findsWidgets);
  });
}
