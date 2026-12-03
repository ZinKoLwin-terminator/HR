import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/core/errors/error_mapper.dart';
import 'package:hr_employee_app/core/exceptions/app_exception.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/storage/secure_storage_service.dart';

/// True while the screens show saved answers because the server could not be
/// reached.
class OfflineNotice extends Notifier<bool> {
  @override
  bool build() => false;

  void show({required bool isOffline}) {
    if (ref.mounted && state != isOffline) {
      state = isOffline;
    }
  }
}

final NotifierProvider<OfflineNotice, bool> offlineNoticeProvider =
    NotifierProvider<OfflineNotice, bool>(OfflineNotice.new);

/// The last answers of a few reads, kept encrypted on the device.
///
/// Only what [maxAgeOf] lists is ever kept: never payslips, fines, grievances,
/// scorecards, documents, profile details or anything about the team.
class OfflineCache {
  OfflineCache(this._storage, {this._now = DateTime.now});

  static const String _storageKey = 'cache.responses';
  static const int _maxEntries = 20;
  static const int _maxEntryLength = 64 * 1024;

  final SecureStorageService _storage;
  final DateTime Function() _now;

  Map<String, dynamic>? _entries;

  /// Goes up with every [clear], so an answer that was still on its way when
  /// the person signed out is not kept for the next one.
  int generation = 0;

  /// How long an answer of [path] may stand in; null when it is never kept.
  /// Zero is "the same day only": yesterday's check-in is not today's.
  static Duration? maxAgeOf(String path) => switch (path) {
    ApiEndpoints.dashboardSummary ||
    ApiEndpoints.attendanceToday => Duration.zero,
    ApiEndpoints.attendanceHistory ||
    ApiEndpoints.attendanceSummary ||
    ApiEndpoints.leaveTypes ||
    ApiEndpoints.leaveBalances ||
    ApiEndpoints.schedule ||
    ApiEndpoints.holidays => const Duration(days: 7),
    _ => null,
  };

  static String keyOf(RequestOptions options) {
    final List<String> query = <String>[
      for (final MapEntry<String, dynamic> e in options.queryParameters.entries)
        '${e.key}=${e.value}',
    ]..sort();
    return '${options.path}?${query.join('&')}';
  }

  Future<Map<String, dynamic>> _load() async {
    final Map<String, dynamic>? loaded = _entries;
    if (loaded != null) {
      return loaded;
    }
    Map<String, dynamic> entries = <String, dynamic>{};
    try {
      final String? text = await _storage.read(_storageKey);
      if (text != null) {
        entries = jsonDecode(text) as Map<String, dynamic>;
      }
    } on Object catch (_) {
      // Unreadable: start again.
    }
    return _entries ??= entries;
  }

  Future<void> put(
    RequestOptions options,
    Object? data,
    int forGeneration,
  ) async {
    final String text = jsonEncode(data);
    if (text.length > _maxEntryLength) {
      return;
    }
    final Map<String, dynamic> entries = await _load();
    if (forGeneration != generation) {
      return;
    }
    final String key = keyOf(options);
    entries
      ..remove(key)
      ..[key] = <String, dynamic>{'at': _now().toIso8601String(), 'data': text};
    while (entries.length > _maxEntries) {
      entries.remove(entries.keys.first);
    }
    await _storage.write(_storageKey, jsonEncode(entries));
    if (forGeneration != generation) {
      // Cleared while this was being written.
      await _storage.delete(_storageKey);
    }
  }

  /// The kept answer, or null when there is none that may still be shown.
  Future<Object?> read(RequestOptions options) async {
    final Duration? maxAge = maxAgeOf(options.path);
    final Object? entry = (await _load())[keyOf(options)];
    if (maxAge == null || entry is! Map<String, dynamic>) {
      return null;
    }
    final DateTime? at = DateTime.tryParse('${entry['at']}');
    final DateTime now = _now();
    if (at == null) {
      return null;
    }
    final bool isFresh = maxAge == Duration.zero
        ? at.year == now.year && at.month == now.month && at.day == now.day
        : now.difference(at) < maxAge;
    return isFresh ? jsonDecode('${entry['data']}') as Object? : null;
  }

  Future<void> clear() async {
    generation++;
    _entries = <String, dynamic>{};
    await _storage.delete(_storageKey);
  }
}

/// Keeps answers, and hands one back when the server cannot be reached. A
/// refusal from the server (401, 403, 500...) is never papered over.
class OfflineCacheInterceptor extends Interceptor {
  OfflineCacheInterceptor(this._cache, {required this._onOffline});

  static const String _generation = 'hr.cache.generation';

  final OfflineCache _cache;
  final void Function({required bool isOffline}) _onOffline;

  static bool _isKept(RequestOptions options) =>
      options.method == 'GET' && OfflineCache.maxAgeOf(options.path) != null;

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    options.extra[_generation] = _cache.generation;
    handler.next(options);
  }

  @override
  void onResponse(
    Response<dynamic> response,
    ResponseInterceptorHandler handler,
  ) {
    _onOffline(isOffline: false);
    final RequestOptions options = response.requestOptions;
    final Object? generation = options.extra[_generation];
    if (_isKept(options) && generation is int) {
      // Not awaited: a full or broken storage is not the caller's problem.
      _cache.put(options, response.data, generation).ignore();
    }
    handler.next(response);
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final AppException cause = ErrorMapper.fromDio(err);
    final bool isUnreachable =
        cause is NetworkException || cause is RequestTimeoutException;
    if (!isUnreachable || !_isKept(err.requestOptions)) {
      handler.next(err);
      return;
    }
    Object? kept;
    try {
      kept = await _cache.read(err.requestOptions);
    } on Object catch (_) {
      kept = null;
    }
    if (kept == null ||
        err.requestOptions.extra[_generation] != _cache.generation) {
      handler.next(err);
      return;
    }
    _onOffline(isOffline: true);
    handler.resolve(
      Response<dynamic>(
        requestOptions: err.requestOptions,
        statusCode: 200,
        data: kept,
      ),
    );
  }
}
