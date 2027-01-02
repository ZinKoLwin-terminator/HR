import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/app/config/app_config.dart';
import 'package:hr_employee_app/core/platform/platform_info.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/services/firebase_push_notification_service.dart';
import 'package:hr_employee_app/core/services/push_notification_service.dart';
import 'package:hr_employee_app/core/utils/app_logger.dart';
import 'package:hr_employee_app/features/notifications/data/datasources/notification_mock_datasource.dart';
import 'package:hr_employee_app/features/notifications/data/datasources/notification_remote_datasource.dart';
import 'package:hr_employee_app/features/notifications/data/repositories/notification_repository_impl.dart';
import 'package:hr_employee_app/features/notifications/domain/repositories/notification_repository.dart';
import 'package:hr_employee_app/features/notifications/domain/usecases/notification_usecases.dart';

/// Dependency injection for the notifications feature.

/// The push provider.
///
/// Firebase on a phone; nothing with mock data or on another platform.
final Provider<PushNotificationService> pushNotificationServiceProvider =
    Provider<PushNotificationService>((Ref ref) {
      final AppLogger logger = ref.watch(appLoggerProvider);
      final bool isPhone = PlatformInfo.isAndroid || PlatformInfo.isIOS;
      final PushNotificationService service =
          isPhone && !ref.watch(appConfigProvider).useMockData
          ? FirebasePushNotificationService(logger)
          : NoopPushNotificationService(logger);
      ref.onDispose(service.dispose);
      return service;
    });

final Provider<NotificationRemoteDataSource>
notificationRemoteDataSourceProvider = Provider<NotificationRemoteDataSource>((
  Ref ref,
) {
  final AppConfig config = ref.watch(appConfigProvider);
  if (config.useMockData) {
    return const NotificationMockDataSource();
  }
  return NotificationRemoteDataSourceImpl(ref.watch(apiClientProvider));
});

final Provider<NotificationRepository> notificationRepositoryProvider =
    Provider<NotificationRepository>(
      (Ref ref) => NotificationRepositoryImpl(
        remote: ref.watch(notificationRemoteDataSourceProvider),
        deviceInfo: ref.watch(deviceInfoProvider),
        logger: ref.watch(appLoggerProvider),
      ),
    );

final Provider<GetNotificationsUseCase> getNotificationsUseCaseProvider =
    Provider<GetNotificationsUseCase>(
      (Ref ref) =>
          GetNotificationsUseCase(ref.watch(notificationRepositoryProvider)),
    );

final Provider<GetUnreadNotificationCountUseCase>
getUnreadNotificationCountUseCaseProvider =
    Provider<GetUnreadNotificationCountUseCase>(
      (Ref ref) => GetUnreadNotificationCountUseCase(
        ref.watch(notificationRepositoryProvider),
      ),
    );

final Provider<MarkNotificationAsReadUseCase>
markNotificationAsReadUseCaseProvider = Provider<MarkNotificationAsReadUseCase>(
  (Ref ref) =>
      MarkNotificationAsReadUseCase(ref.watch(notificationRepositoryProvider)),
);

final Provider<MarkAllNotificationsAsReadUseCase>
markAllNotificationsAsReadUseCaseProvider =
    Provider<MarkAllNotificationsAsReadUseCase>(
      (Ref ref) => MarkAllNotificationsAsReadUseCase(
        ref.watch(notificationRepositoryProvider),
      ),
    );

final Provider<RegisterPushDeviceUseCase> registerPushDeviceUseCaseProvider =
    Provider<RegisterPushDeviceUseCase>(
      (Ref ref) =>
          RegisterPushDeviceUseCase(ref.watch(notificationRepositoryProvider)),
    );
