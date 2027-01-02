import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/app_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/core/services/push_notification_service.dart';
import 'package:hr_employee_app/features/auth/presentation/providers/auth_controller.dart';
import 'package:hr_employee_app/features/auth/presentation/providers/splash_gate.dart';
import 'package:hr_employee_app/features/dashboard/presentation/providers/dashboard_controller.dart';
import 'package:hr_employee_app/features/notifications/presentation/providers/notification_controllers.dart';
import 'package:hr_employee_app/features/notifications/presentation/providers/notification_providers.dart';
import 'package:hr_employee_app/features/notifications/presentation/widgets/notification_links.dart';
import 'package:material_ui/material_ui.dart';

/// Where the banner of a push received while the app is open is shown.
final GlobalKey<ScaffoldMessengerState> appMessengerKey =
    GlobalKey<ScaffoldMessengerState>();

/// Connects push to the signed-in session: registers the phone, shows what
/// arrives while the app is open and follows a tap. Watched by the app.
final Provider<void> pushCoordinatorProvider = Provider<void>((Ref ref) {
  final PushNotificationService push = ref.watch(
    pushNotificationServiceProvider,
  );
  final bool signedIn = ref.watch(currentUserProvider) != null;
  if (!signedIn) {
    return;
  }

  void refresh() {
    ref.invalidate(unreadNotificationCountProvider);
    ref.invalidate(notificationsControllerProvider);
    ref.invalidate(dashboardControllerProvider);
  }

  void open(PushMessage message) {
    final GoRouter router = ref.read(routerProvider);
    final NotificationDestination? destination = destinationOfLink(
      message.deepLink,
    );
    if (destination == null) {
      unawaited(router.pushNamed(RouteNames.notifications));
    } else {
      unawaited(
        router.pushNamed(destination.name, pathParameters: destination.params),
      );
    }
  }

  // A tap that started the app waits for the splash, which would otherwise
  // replace the screen it opened.
  PushMessage? waiting;
  ref.listen<bool>(splashGateProvider, (bool? previous, bool finished) {
    final PushMessage? message = waiting;
    if (finished && message != null) {
      waiting = null;
      WidgetsBinding.instance.addPostFrameCallback((_) => open(message));
    }
  });

  final List<StreamSubscription<Object>> subscriptions =
      <StreamSubscription<Object>>[
        push.onTokenRefresh.listen((String _) {
          ref
              .read(authControllerProvider.notifier)
              .registerForPushNotifications()
              .ignore();
        }),
        push.onMessage.listen((PushMessage message) {
          refresh();
          appMessengerKey.currentState?.showSnackBar(
            SnackBar(
              content: Text('${message.title}\n${message.body}', maxLines: 3),
              action: SnackBarAction(
                label: 'View',
                onPressed: () => open(message),
              ),
            ),
          );
        }),
        push.onMessageOpened.listen((PushMessage message) {
          refresh();
          if (ref.read(splashGateProvider)) {
            open(message);
          } else {
            waiting = message;
          }
        }),
      ];
  ref.onDispose(() {
    for (final StreamSubscription<Object> subscription in subscriptions) {
      unawaited(subscription.cancel());
    }
  });

  unawaited(() async {
    await push.initialise();
    await push.requestPermission();
    if (ref.mounted) {
      await ref
          .read(authControllerProvider.notifier)
          .registerForPushNotifications();
    }
  }());
});
