import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/app/config/app_config.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/network/api_client.dart';
import 'package:hr_employee_app/core/network/api_interceptor.dart';
import 'package:hr_employee_app/core/network/dio_factory.dart';
import 'package:hr_employee_app/core/network/protected_photo.dart';
import 'package:hr_employee_app/core/providers/protected_photo_providers.dart';
import 'package:hr_employee_app/core/services/session_event_bus.dart';
import 'package:hr_employee_app/core/storage/secure_storage_service.dart';
import 'package:hr_employee_app/core/storage/token_storage.dart';
import 'package:hr_employee_app/core/widgets/app_avatar.dart';
import 'package:hr_employee_app/features/profile/domain/entities/employee_profile.dart';
import 'package:hr_employee_app/features/profile/presentation/widgets/profile_header.dart';
import 'package:material_ui/material_ui.dart';

import '../helpers/test_doubles.dart';

/// A fictional key in the shape the API uses: 32 lowercase hex characters.
const String _key = '0123456789abcdef0123456789abcdef';
const String _photoPath = '/api/v1/employees/me/photo/$_key';

/// A 1x1 transparent PNG.
final Uint8List _png = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA'
  '60e6kgAAAABJRU5ErkJggg==',
);

/// Records each request and answers with [answer].
class _Server implements HttpClientAdapter {
  _Server(this.answer);

  ResponseBody Function(RequestOptions options) answer;
  final List<RequestOptions> requests = <RequestOptions>[];

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<List<int>>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    return answer(options);
  }

  static ResponseBody image(Uint8List bytes) => ResponseBody.fromBytes(
    bytes,
    200,
    headers: <String, List<String>>{
      Headers.contentTypeHeader: <String>['image/png'],
    },
  );

  static ResponseBody status(int code) => ResponseBody.fromString(
    '{"success":false}',
    code,
    headers: <String, List<String>>{
      Headers.contentTypeHeader: <String>[Headers.jsonContentType],
    },
  );
}

/// A loader whose answer the test decides, recording what it was asked for.
class _FakeLoader implements ProtectedPhotoLoader {
  _FakeLoader(this.bytes);

  final Uint8List? bytes;
  final List<String> asked = <String>[];

  @override
  Future<Uint8List?> load(String photoPath) async {
    asked.add(photoPath);
    return bytes;
  }
}

AppConfig _configWithBase(String baseUrl) => AppConfig(
  environment: testConfig.environment,
  apiBaseUrl: baseUrl,
  useMockData: false,
  enableVerboseLogging: false,
  connectTimeout: testConfig.connectTimeout,
  receiveTimeout: testConfig.receiveTimeout,
  sendTimeout: testConfig.sendTimeout,
  defaultPageSize: testConfig.defaultPageSize,
);

void main() {
  group('ProtectedPhotoPath', () {
    test('recognises only paths under /api/v1/ as protected', () {
      expect(ProtectedPhotoPath.isProtected(_photoPath), isTrue);
      expect(ProtectedPhotoPath.isProtected(null), isFalse);
      expect(
        ProtectedPhotoPath.isProtected('https://cdn.example.com/a.jpg'),
        isFalse,
      );
      expect(ProtectedPhotoPath.isProtected('/uploads/a.jpg'), isFalse);
    });

    test('rejects paths that could leave the photo endpoint', () {
      expect(ProtectedPhotoPath.isWellFormed(_photoPath), isTrue);
      expect(
        ProtectedPhotoPath.isWellFormed('/api/v1/employees/../auth/x'),
        isFalse,
      );
      expect(
        ProtectedPhotoPath.isWellFormed('/api/v1/employees/me/photo/a?x=1'),
        isFalse,
      );
      expect(ProtectedPhotoPath.isWellFormed('/api/v1/'), isFalse);
    });

    test('does not repeat /api/v1 when the base URL already ends in it', () {
      const String expected = '/employees/me/photo/$_key';
      expect(
        ProtectedPhotoPath.requestPath(
          'https://hr.example.com/api/v1',
          _photoPath,
        ),
        expected,
      );
      expect(
        ProtectedPhotoPath.requestPath(
          'https://hr.example.com/api/v1/',
          _photoPath,
        ),
        expected,
      );
      expect(
        ProtectedPhotoPath.requestPath(
          'http://10.0.2.2:5000/mobile/api/v1',
          _photoPath,
        ),
        expected,
      );
    });

    test('keeps the whole path when the base URL has no /api/v1', () {
      expect(
        ProtectedPhotoPath.requestPath('https://hr.example.com', _photoPath),
        _photoPath,
      );
      expect(
        ProtectedPhotoPath.requestPath('https://hr.example.com/', _photoPath),
        _photoPath,
      );
    });
  });

  group('ProtectedPhotoLoader', () {
    late _Server server;
    late TokenStorage tokens;

    Future<ProtectedPhotoLoader> loaderFor(String baseUrl) async {
      final AppConfig config = _configWithBase(baseUrl);
      final Dio dio = DioFactory.createAuthenticatedClient(
        config: config,
        tokenStorage: tokens,
        sessionEvents: SessionEventBus(),
        logger: silentLogger(),
        appVersion: '1.0.0',
        deviceId: 'test-device',
      )..httpClientAdapter = server;
      return ProtectedPhotoLoader(
        ApiClient(dio),
        apiBaseUrl: config.apiBaseUrl,
        hasSession: () async => await tokens.read() != null,
        logger: silentLogger(),
      );
    }

    setUp(() async {
      server = _Server((_) => _Server.image(_png));
      tokens = TokenStorage(InMemorySecureStorageService());
      await tokens.save(
        AuthTokens(
          accessToken: 'fictional-access-token',
          refreshToken: 'fictional-refresh-token',
          accessTokenExpiresAt: DateTime.now().toUtc().add(
            const Duration(hours: 1),
          ),
          refreshTokenExpiresAt: DateTime.now().toUtc().add(
            const Duration(days: 7),
          ),
        ),
      );
    });

    test('fetches the bytes through the authenticated client', () async {
      final ProtectedPhotoLoader loader = await loaderFor(
        'https://hr.example.com/api/v1',
      );

      final Uint8List? bytes = await loader.load(_photoPath);

      expect(bytes, _png);
      final RequestOptions request = server.requests.single;
      expect(request.method, 'GET');
      expect(request.responseType, ResponseType.bytes);
      expect(request.headers['Authorization'], 'Bearer fictional-access-token');
      expect(
        request.uri.toString(),
        'https://hr.example.com/api/v1/employees/me/photo/$_key',
      );
    });

    test('resolves against a base URL without /api/v1', () async {
      final ProtectedPhotoLoader loader = await loaderFor(
        'https://hr.example.com',
      );

      await loader.load(_photoPath);

      expect(
        server.requests.single.uri.toString(),
        'https://hr.example.com/api/v1/employees/me/photo/$_key',
      );
    });

    test('answers null for a key that is no longer current (404)', () async {
      server.answer = (_) => _Server.status(404);
      final ProtectedPhotoLoader loader = await loaderFor(
        'https://hr.example.com/api/v1',
      );

      expect(await loader.load(_photoPath), isNull);
    });

    test('answers null when the network fails', () async {
      server.answer = (RequestOptions options) =>
          throw DioException.connectionError(
            requestOptions: options,
            reason: 'down',
          );
      final ProtectedPhotoLoader loader = await loaderFor(
        'https://hr.example.com/api/v1',
      );

      expect(await loader.load(_photoPath), isNull);
    });

    test('makes no request without a session', () async {
      await tokens.clear();
      final ProtectedPhotoLoader loader = await loaderFor(
        'https://hr.example.com/api/v1',
      );

      expect(await loader.load(_photoPath), isNull);
      expect(server.requests, isEmpty);
    });

    test('makes no request for a malformed path', () async {
      final ProtectedPhotoLoader loader = await loaderFor(
        'https://hr.example.com/api/v1',
      );

      expect(await loader.load('/api/v1/employees/../auth/logout'), isNull);
      expect(server.requests, isEmpty);
    });
  });

  test('request logs hide the photo key', () {
    final String logged = LoggingInterceptor.redactUri(
      Uri.parse('https://hr.example.com/api/v1/employees/me/photo/$_key'),
    );

    expect(logged, isNot(contains(_key)));
    expect(logged, 'https://hr.example.com/api/v1/employees/me/photo/***');
  });

  group('protectedPhotoProvider', () {
    test('keeps a loaded photo and asks again after a failure', () async {
      final _FakeLoader loaded = _FakeLoader(_png);
      final ProviderContainer container = ProviderContainer(
        overrides: [protectedPhotoLoaderProvider.overrideWithValue(loaded)],
      );
      addTearDown(container.dispose);

      expect(
        await container.read(protectedPhotoProvider(_photoPath).future),
        _png,
      );
      await container.pump();
      expect(
        await container.read(protectedPhotoProvider(_photoPath).future),
        _png,
      );
      expect(loaded.asked, <String>[_photoPath]);

      final _FakeLoader failing = _FakeLoader(null);
      final ProviderContainer other = ProviderContainer(
        overrides: [protectedPhotoLoaderProvider.overrideWithValue(failing)],
      );
      addTearDown(other.dispose);

      expect(
        await other.read(protectedPhotoProvider(_photoPath).future),
        isNull,
      );
      await other.pump();
      expect(
        await other.read(protectedPhotoProvider(_photoPath).future),
        isNull,
      );
      expect(failing.asked, <String>[_photoPath, _photoPath]);
    });
  });

  group('AppAvatar', () {
    Future<void> pumpAvatar(
      WidgetTester tester, {
      required String? imageUrl,
      ProtectedPhotoLoader? loader,
    }) async {
      await tester.pumpWidget(
        ProviderScope(
          retry: (_, _) => null,
          overrides: [
            if (loader != null)
              protectedPhotoLoaderProvider.overrideWithValue(loader),
          ],
          child: ScreenUtilInit(
            designSize: AppSizes.designSize,
            builder: (_, _) => MaterialApp(
              theme: AppTheme.light,
              home: Scaffold(
                body: AppAvatar(name: 'Aung Kyaw', imageUrl: imageUrl),
              ),
            ),
          ),
        ),
      );
      await tester.pump();
    }

    testWidgets('shows initials when there is no photo', (
      WidgetTester tester,
    ) async {
      await pumpAvatar(tester, imageUrl: null);

      expect(find.text('AK'), findsOneWidget);
      expect(find.byType(Image), findsNothing);
    });

    testWidgets('shows a protected photo from memory', (
      WidgetTester tester,
    ) async {
      final _FakeLoader loader = _FakeLoader(_png);
      await pumpAvatar(tester, imageUrl: _photoPath, loader: loader);

      expect(loader.asked, <String>[_photoPath]);
      final Image image = tester.widget<Image>(find.byType(Image));
      expect(image.image, isA<MemoryImage>());
      expect(find.byType(CachedNetworkImage), findsNothing);
    });

    testWidgets('falls back to initials when the photo cannot be loaded', (
      WidgetTester tester,
    ) async {
      await pumpAvatar(tester, imageUrl: _photoPath, loader: _FakeLoader(null));

      expect(find.text('AK'), findsOneWidget);
      expect(find.byType(Image), findsNothing);
    });

    testWidgets('falls back to initials when the bytes are not an image', (
      WidgetTester tester,
    ) async {
      await pumpAvatar(
        tester,
        imageUrl: _photoPath,
        loader: _FakeLoader(Uint8List.fromList(utf8.encode('not an image'))),
      );
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 100)),
      );
      await tester.pump();

      expect(find.text('AK'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('loads an absolute URL as before, without the loader', (
      WidgetTester tester,
    ) async {
      final _FakeLoader loader = _FakeLoader(_png);
      await pumpAvatar(
        tester,
        imageUrl: 'https://cdn.example.com/photo.jpg',
        loader: loader,
      );

      expect(find.byType(CachedNetworkImage), findsOneWidget);
      expect(loader.asked, isEmpty);
    });
  });

  group('ProfileHeader photo', () {
    EmployeeProfile profileWith(String? photo) => EmployeeProfile(
      userId: 'u-1',
      employeeId: 'EMP-0001',
      fullName: 'Aung Kyaw',
      email: 'aung.kyaw@example.com',
      profilePhotoUrl: photo,
    );

    Future<void> pumpHeader(
      WidgetTester tester, {
      required String? photo,
      ProtectedPhotoLoader? loader,
    }) async {
      await tester.pumpWidget(
        ProviderScope(
          retry: (_, _) => null,
          overrides: [
            if (loader != null)
              protectedPhotoLoaderProvider.overrideWithValue(loader),
          ],
          child: ScreenUtilInit(
            designSize: AppSizes.designSize,
            builder: (_, _) => MaterialApp(
              theme: AppTheme.light,
              home: Scaffold(
                body: SingleChildScrollView(
                  child: ProfileHeader(profile: profileWith(photo)),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();
    }

    testWidgets('shows initials when there is no photo', (
      WidgetTester tester,
    ) async {
      await pumpHeader(tester, photo: null);

      expect(find.text('AK'), findsOneWidget);
      expect(find.byType(Image), findsNothing);
    });

    testWidgets('shows a protected photo from memory', (
      WidgetTester tester,
    ) async {
      final _FakeLoader loader = _FakeLoader(_png);
      await pumpHeader(tester, photo: _photoPath, loader: loader);

      expect(loader.asked, <String>[_photoPath]);
      final Image image = tester.widget<Image>(find.byType(Image));
      expect(image.image, isA<MemoryImage>());
    });

    testWidgets('falls back to initials on a 404 or any failure', (
      WidgetTester tester,
    ) async {
      await pumpHeader(tester, photo: _photoPath, loader: _FakeLoader(null));

      expect(find.text('AK'), findsOneWidget);
      expect(find.byType(Image), findsNothing);
    });

    testWidgets('loads an absolute URL as before, without the loader', (
      WidgetTester tester,
    ) async {
      final _FakeLoader loader = _FakeLoader(_png);
      await pumpHeader(
        tester,
        photo: 'https://cdn.example.com/photo.jpg',
        loader: loader,
      );

      final Image image = tester.widget<Image>(find.byType(Image));
      expect(image.image, isA<NetworkImage>());
      expect(loader.asked, isEmpty);
    });
  });
}
