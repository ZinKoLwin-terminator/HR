import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart';
import 'package:hr_employee_app/core/network/protected_photo.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/storage/token_storage.dart';

/// Loads protected profile photos through the authenticated client.
final Provider<ProtectedPhotoLoader> protectedPhotoLoaderProvider =
    Provider<ProtectedPhotoLoader>((Ref ref) {
      final TokenStorage tokenStorage = ref.watch(tokenStorageProvider);
      return ProtectedPhotoLoader(
        ref.watch(apiClientProvider),
        apiBaseUrl: ref.watch(appConfigProvider).apiBaseUrl,
        hasSession: () async => await tokenStorage.read() != null,
        logger: ref.watch(appLoggerProvider),
      );
    });

/// The bytes of the protected photo at a path, or null when there is none.
///
/// Kept in memory only, keyed by the path: the key in the path changes when HR
/// uploads a new photo, so a new photo is a new entry. A loaded photo is kept
/// for the session (sign-out and sign-in invalidate the whole family); a
/// failure is not kept, so the photo is tried again the next time a screen
/// shows it. It never throws, so Riverpod never retries it in a loop.
final protectedPhotoProvider = FutureProvider.autoDispose
    .family<Uint8List?, String>((Ref ref, String path) async {
      final ProtectedPhotoLoader loader = ref.watch(
        protectedPhotoLoaderProvider,
      );
      final KeepAliveLink keepAlive = ref.keepAlive();
      final Uint8List? bytes = await loader.load(path);
      if (bytes == null) {
        keepAlive.close();
      }
      return bytes;
    });
