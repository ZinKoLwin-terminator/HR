// The token API, not register(): sending by installation id is opt-in (AndroidManifest) and the server sends to tokens.
// ignore_for_file: deprecated_member_use
import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:hr_employee_app/core/services/push_notification_service.dart';
import 'package:hr_employee_app/core/utils/app_logger.dart';

/// Push through Firebase Cloud Messaging (on iOS, by way of APNs).
///
/// A build without the platform's Firebase file (`google-services.json` or
/// `GoogleService-Info.plist`) still runs: every method then does nothing.
/// The token is never logged.
class FirebasePushNotificationService implements PushNotificationService {
  FirebasePushNotificationService(this._logger);

  final AppLogger _logger;

  Future<bool>? _ready;

  Future<bool> _isReady() => _ready ??= _start();

  Future<bool> _start() async {
    try {
      await Firebase.initializeApp();
      return true;
    } on Object catch (error) {
      _logger.warning('Push notifications are off: ${error.runtimeType}');
      return false;
    }
  }

  @override
  Future<void> initialise() async {
    await _isReady();
  }

  @override
  Future<bool> requestPermission() async {
    if (!await _isReady()) {
      return false;
    }
    final NotificationSettings settings = await FirebaseMessaging.instance
        .requestPermission();
    return settings.authorizationStatus == AuthorizationStatus.authorized ||
        settings.authorizationStatus == AuthorizationStatus.provisional;
  }

  @override
  Future<String?> token() async {
    if (!await _isReady()) {
      return null;
    }
    try {
      return await FirebaseMessaging.instance.getToken();
    } on Object catch (error) {
      // Offline, no Google Play services, or iOS without an APNs token yet.
      _logger.warning('No push token: ${error.runtimeType}');
      return null;
    }
  }

  @override
  Stream<String> get onTokenRefresh async* {
    if (await _isReady()) {
      yield* FirebaseMessaging.instance.onTokenRefresh;
    }
  }

  @override
  Stream<PushMessage> get onMessage async* {
    if (await _isReady()) {
      yield* FirebaseMessaging.onMessage.map(_read);
    }
  }

  @override
  Stream<PushMessage> get onMessageOpened async* {
    if (!await _isReady()) {
      return;
    }
    // The tap that started the app; Firebase hands it out only once.
    final RemoteMessage? initial = await FirebaseMessaging.instance
        .getInitialMessage();
    if (initial != null) {
      yield _read(initial);
    }
    yield* FirebaseMessaging.onMessageOpenedApp.map(_read);
  }

  @override
  Future<void> clearToken() async {
    if (await _isReady()) {
      await FirebaseMessaging.instance.deleteToken();
    }
  }

  @override
  Future<void> dispose() async {}

  PushMessage _read(RemoteMessage message) =>
      PushMessage.fromData(message.data);
}
