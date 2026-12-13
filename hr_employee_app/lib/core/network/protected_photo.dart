import 'dart:typed_data';

import 'package:hr_employee_app/core/network/api_client.dart';
import 'package:hr_employee_app/core/utils/app_logger.dart';

/// Rules for a profile photo that the mobile API serves only with the bearer
/// token.
///
/// `profilePhotoUrl` comes in three shapes:
///   * null — there is no photo, initials are shown;
///   * an absolute `http(s)://` URL — older data, loaded as a plain image;
///   * a path such as `/api/v1/employees/me/photo/{key}` — protected: it is
///     fetched through the authenticated client so the token is sent, and the
///     key changes whenever HR uploads a new photo.
abstract final class ProtectedPhotoPath {
  /// The prefix the API puts in front of a protected photo path.
  static const String apiPrefix = '/api/v1';

  /// Letters, digits, `-`, `_` and `/` only: no `..`, no query, no host.
  static final RegExp _safePath = RegExp(r'^/api/v1(/[A-Za-z0-9_\-]+)+$');

  /// True when [url] must be loaded through the authenticated client.
  ///
  /// Anything that starts with the API prefix counts, even a malformed one:
  /// it must never be handed to a plain image loader, and [ProtectedPhotoLoader]
  /// turns a malformed path into "no photo".
  static bool isProtected(String? url) =>
      url != null && url.trim().startsWith('$apiPrefix/');

  /// True when [path] is a well-formed protected path.
  static bool isWellFormed(String path) => _safePath.hasMatch(path);

  /// The path to request with a client whose base URL is [apiBaseUrl].
  ///
  /// The client joins its base URL and the path as text, so a base that
  /// already ends in `/api/v1` (the usual case) must not get it a second
  /// time: `https://host/api/v1` + `/employees/me/photo/{key}`. A base
  /// without it (`https://host`) takes the path as it is.
  static String requestPath(String apiBaseUrl, String photoPath) {
    String basePath = Uri.tryParse(apiBaseUrl.trim())?.path ?? '';
    while (basePath.endsWith('/')) {
      basePath = basePath.substring(0, basePath.length - 1);
    }
    if (basePath.endsWith(apiPrefix) && photoPath.startsWith('$apiPrefix/')) {
      return photoPath.substring(apiPrefix.length);
    }
    return photoPath;
  }
}

/// Fetches the bytes of a protected profile photo.
///
/// The request goes through [ApiClient], so the `AuthInterceptor` attaches
/// the bearer token and refreshes it once on a 401. Every failure (404 for a
/// key that is no longer current, 401 after the refresh, no network, an
/// empty body) answers null: the caller shows initials, never an error.
/// Neither the bytes nor the path are logged, because the path carries the
/// photo key.
///
/// Without a session ([_hasSession] false, e.g. just after sign-out) no
/// request is made: an unauthenticated 401 would otherwise be reported as an
/// expired session.
class ProtectedPhotoLoader {
  const ProtectedPhotoLoader(
    this._client, {
    required this._apiBaseUrl,
    required this._hasSession,
    this._logger,
  });

  final ApiClient _client;
  final String _apiBaseUrl;
  final Future<bool> Function() _hasSession;
  final AppLogger? _logger;

  Future<Uint8List?> load(String photoPath) async {
    final String path = photoPath.trim();
    if (!ProtectedPhotoPath.isWellFormed(path)) {
      return null;
    }
    try {
      if (!await _hasSession()) {
        return null;
      }
      final Uint8List bytes = await _client.downloadBytes(
        ProtectedPhotoPath.requestPath(_apiBaseUrl, path),
      );
      return bytes.isEmpty ? null : bytes;
    } on Object catch (error) {
      _logger?.warning(
        'Profile photo could not be loaded: ${error.runtimeType}',
      );
      return null;
    }
  }
}
