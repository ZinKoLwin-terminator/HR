import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/network/offline_cache.dart';
import 'package:hr_employee_app/core/storage/secure_storage_service.dart';

/// Answers with [answer], or is unreachable when it is null.
class _Server implements HttpClientAdapter {
  ResponseBody Function()? answer;
  Completer<void>? hold;
  final Completer<void> asked = Completer<void>();

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<List<int>>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    if (hold case final Completer<void> wait) {
      asked.complete();
      await wait.future;
    }
    final ResponseBody Function()? make = answer;
    if (make == null) {
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'down',
      );
    }
    return make();
  }

  static ResponseBody json(String body, [int status = 200]) =>
      ResponseBody.fromString(
        body,
        status,
        headers: <String, List<String>>{
          Headers.contentTypeHeader: <String>[Headers.jsonContentType],
        },
      );
}

void main() {
  late _Server server;
  late OfflineCache cache;
  late Dio dio;
  late DateTime now;
  bool isOffline = false;

  setUp(() {
    now = DateTime(2026, 6, 10, 22);
    isOffline = false;
    server = _Server()..answer = () => _Server.json('{"data":1}');
    cache = OfflineCache(InMemorySecureStorageService(), now: () => now);
    dio = Dio(BaseOptions(baseUrl: 'https://test.example.com'))
      ..httpClientAdapter = server
      ..interceptors.add(
        OfflineCacheInterceptor(
          cache,
          onOffline: ({required bool isOffline}) => _set(isOffline),
        ),
      );
    _set = (bool value) => isOffline = value;
  });

  Future<Object?> get(String path) async {
    final Object? data = (await dio.get<Object?>(path)).data;
    await Future<void>.delayed(Duration.zero);
    return data;
  }

  test('a saved answer stands in while the server is unreachable', () async {
    await get(ApiEndpoints.holidays);
    server.answer = null;

    expect(await get(ApiEndpoints.holidays), <String, dynamic>{'data': 1});
    expect(isOffline, isTrue);

    server.answer = () => _Server.json('{"data":2}');
    await get(ApiEndpoints.holidays);
    expect(isOffline, isFalse);
  });

  test('another query is another answer', () async {
    await get('${ApiEndpoints.holidays}?year=2026');
    server.answer = null;

    await expectLater(
      dio.get<Object?>(
        ApiEndpoints.holidays,
        queryParameters: <String, dynamic>{'year': 2025},
      ),
      throwsA(isA<DioException>()),
    );
  });

  test('payslips, grievances and team answers are never saved', () async {
    for (final String path in <String>[
      ApiEndpoints.payslips,
      ApiEndpoints.fines,
      ApiEndpoints.fineTotals,
      ApiEndpoints.myGrievances,
      ApiEndpoints.teamSummary,
      ApiEndpoints.scorecards,
      ApiEndpoints.myProfile,
      ApiEndpoints.myDocuments,
    ]) {
      server.answer = () => _Server.json('{"data":1}');
      await get(path);
      server.answer = null;
      await expectLater(get(path), throwsA(isA<DioException>()));
    }
  });

  test('a refusal of the server is never replaced', () async {
    await get(ApiEndpoints.holidays);
    server.answer = () => _Server.json('{}', 403);

    await expectLater(get(ApiEndpoints.holidays), throwsA(isA<DioException>()));
  });

  test('yesterday\'s check-in is not shown as today\'s', () async {
    await get(ApiEndpoints.attendanceToday);
    server.answer = null;
    expect(await get(ApiEndpoints.attendanceToday), isNotNull);

    now = DateTime(2026, 6, 11, 1);
    await expectLater(
      get(ApiEndpoints.attendanceToday),
      throwsA(isA<DioException>()),
    );
  });

  test('nothing is left after a sign-out, not even a late answer', () async {
    await get(ApiEndpoints.holidays);
    server.hold = Completer<void>();
    final Future<Object?> pending = dio.get<Object?>(ApiEndpoints.schedule);
    await server.asked.future;
    await cache.clear();
    server.hold!.complete();
    await pending;
    server.hold = null;
    await Future<void>.delayed(Duration.zero);
    server.answer = null;

    await expectLater(get(ApiEndpoints.holidays), throwsA(anything));
    await expectLater(get(ApiEndpoints.schedule), throwsA(anything));
  });
}

void Function(bool) _set = (_) {};
