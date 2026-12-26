import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/app/app.dart';
import 'package:hr_employee_app/app/config/app_config.dart';
import 'package:hr_employee_app/app/router/app_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/network/offline_cache.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/services/device_info_service.dart';
import 'package:hr_employee_app/core/storage/preferences_service.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';

/// The only server these tests may reach: the mobile API on this PC, as the
/// Android emulator sees it.
const String _localApi = 'http://10.0.2.2:5000/api/v1';

/// How long the login screen waits for the person at the emulator.
const Duration _signInPatience = Duration(minutes: 8);

const Duration _patience = Duration(seconds: 40);

typedef Json = Map<String, dynamic>;

/// Prepares the live binding: real frames, and touches on the emulator reach
/// the app so that a person can sign in.
void prepareBinding() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized()
    ..shouldPropagateDevicePointerEvents = true
    ..framePolicy = LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;
}

/// Stops every request that could change data before it leaves the phone.
///
/// Signing in and renewing the session are the only requests besides GET that
/// pass.
class ReadOnlyGuard extends Interceptor {
  final List<String> blocked = <String>[];

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    const Set<String> session = <String>{
      ApiEndpoints.login,
      ApiEndpoints.refreshToken,
    };
    if (options.method == 'GET' || session.contains(options.path)) {
      handler.next(options);
      return;
    }
    // Ids are left out: this ends up in the test log.
    blocked.add(
      '${options.method} ${options.path.replaceAll(RegExp(r'\d+'), '#')}',
    );
    handler.reject(
      DioException(requestOptions: options, message: 'Read-only test run.'),
    );
  }
}

/// The running app, and the same server asked directly.
///
/// Failure messages name the field, never its value: the log must not carry an
/// employee's name or pay.
class E2eApp {
  E2eApp._(this.tester, this._container, this._guard);

  final WidgetTester tester;
  final ProviderContainer _container;
  final ReadOnlyGuard _guard;

  /// Starts the app and brings it to the dashboard, waiting on the login
  /// screen for a person when no session is saved on the device.
  static Future<E2eApp> open(WidgetTester tester) async {
    final AppConfig built = AppConfig.fromDartDefine();
    if (built.useMockData || built.apiBaseUrl != _localApi) {
      fail(
        'Run against the local API only: --dart-define=USE_MOCK_DATA=false '
        '--dart-define=API_BASE_URL=$_localApi',
      );
    }
    final AppConfig config = AppConfig(
      environment: built.environment,
      apiBaseUrl: built.apiBaseUrl,
      useMockData: false,
      // Request logging would write personal data to the device log.
      enableVerboseLogging: false,
      connectTimeout: built.connectTimeout,
      receiveTimeout: built.receiveTimeout,
      sendTimeout: built.sendTimeout,
      defaultPageSize: built.defaultPageSize,
    );

    final DeviceInfo device = await DeviceInfoService(
      await SharedPreferencesService.create(),
    ).resolve();
    final ProviderContainer container = ProviderContainer(
      overrides: [
        appConfigProvider.overrideWithValue(config),
        // Default language, theme and masked pay, and the settings saved on
        // the device stay as they are.
        preferencesServiceProvider.overrideWithValue(
          InMemoryPreferencesService(),
        ),
        deviceInfoProvider.overrideWithValue(device),
      ],
    );
    final ReadOnlyGuard guard = ReadOnlyGuard();
    container.read(dioProvider).interceptors.insert(0, guard);

    final E2eApp app = E2eApp._(tester, container, guard);
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: const HrEmployeeApp(),
      ),
    );
    addTearDown(container.dispose);

    final Finder home = find.text('Leave left');
    final Finder login = find.text('Welcome back');
    await app.waitUntil(
      'the login screen or the dashboard',
      () => home.evaluate().isNotEmpty || login.evaluate().isNotEmpty,
    );
    if (home.evaluate().isEmpty) {
      debugPrint('E2E: sign in on the emulator. The test is waiting.');
      await app.waitUntil(
        'a sign-in on the emulator',
        () => home.evaluate().isNotEmpty,
        timeout: _signInPatience,
      );
    }
    return app;
  }

  /// Ends a test: nothing tried to write and every screen showed live data.
  Future<void> close() async {
    expect(_guard.blocked, isEmpty, reason: 'A read-only test tried to write.');
    expect(
      _container.read(offlineNoticeProvider),
      isFalse,
      reason: 'A screen showed saved data instead of the server answer.',
    );
    await tester.pumpWidget(const SizedBox());
  }

  // --- The server --------------------------------------------------------

  /// The `data` of one GET, as the server sent it.
  Future<Object?> get(
    String path, [
    Json query = const <String, dynamic>{},
  ]) async {
    final Response<Object?> response = await _container
        .read(dioProvider)
        .get<Object?>(path, queryParameters: query);
    final Object? data = (response.data! as Map<Object?, Object?>)['data'];
    // How much there was to compare: a list screen without rows only proves
    // its empty message.
    final Object? rows = data is Map
        ? data['totalCount'] ?? data['total']
        : null;
    if (data is List || rows != null) {
      debugPrint('E2E: $path rows=${data is List ? data.length : rows}');
    }
    return data;
  }

  Future<Json> getObject(
    String path, [
    Json query = const <String, dynamic>{},
  ]) async => asJson(await get(path, query));

  Future<List<Json>> getList(
    String path, [
    Json query = const <String, dynamic>{},
  ]) async => asRows(await get(path, query));

  /// Every row of a paged list.
  Future<List<Json>> getAll(
    String path, [
    Json query = const <String, dynamic>{},
  ]) async {
    final List<Json> rows = <Json>[];
    for (int page = 1; page <= 50; page++) {
      final Json answer = await getObject(path, <String, dynamic>{
        ...query,
        'pageNumber': page,
        'pageSize': 50,
      });
      final List<Json> items = asRows(answer['items']);
      rows.addAll(items);
      if (items.isEmpty || rows.length >= (answer['totalCount'] as num)) {
        break;
      }
    }
    return rows;
  }

  // --- The screen --------------------------------------------------------

  /// Pumps until [ready]. `pumpAndSettle` would never return: the check-in
  /// button on the dashboard animates for as long as it is shown.
  Future<void> waitUntil(
    String what,
    bool Function() ready, {
    Duration timeout = _patience,
  }) async {
    final Stopwatch clock = Stopwatch()..start();
    while (!ready()) {
      if (clock.elapsed > timeout) {
        fail('Waited ${timeout.inSeconds}s for $what.');
      }
      await tester.pump(const Duration(milliseconds: 100));
    }
  }

  Future<void> waitFor(String what, Finder finder) =>
      waitUntil(what, () => finder.evaluate().isNotEmpty);

  /// Lets a page transition or a tab change finish.
  Future<void> settle() async {
    for (int i = 0; i < 8; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
  }

  /// Finds [finder] on the current page, scrolling down the list for it.
  Future<void> reveal(String what, Finder finder) async {
    final Finder hittable = finder.hitTestable();
    for (int i = 0; i < 40 && hittable.evaluate().isEmpty; i++) {
      final Finder list = find
          .byWidgetPredicate(
            (Widget w) =>
                w is Scrollable &&
                axisDirectionToAxis(w.axisDirection) == Axis.vertical,
          )
          .hitTestable();
      if (list.evaluate().isEmpty) {
        break;
      }
      await tester.drag(list.first, const Offset(0, -250));
      await tester.pump(const Duration(milliseconds: 150));
    }
    if (hittable.evaluate().isEmpty) {
      fail('Not on the screen: $what.');
    }
  }

  /// Checks that a value from the server is readable on the page.
  Future<void> shows(String what, String text, {Finder? within}) async {
    final Finder finder = find.text(text, findRichText: true);
    if (within == null) {
      await reveal(what, finder);
      return;
    }
    if (find.descendant(of: within, matching: finder).evaluate().isEmpty) {
      fail('Not on the screen: $what.');
    }
  }

  /// Like [shows], for a value that is part of a longer line in [within].
  Future<void> showsPart(
    String what,
    String text, {
    required Finder within,
  }) async {
    final Finder finder = find.descendant(
      of: within,
      matching: find.textContaining(text, findRichText: true),
    );
    if (finder.evaluate().isEmpty) {
      fail('Not on the screen: $what.');
    }
  }

  Future<void> tap(String what, Finder finder) async {
    await waitFor(what, finder);
    await reveal(what, finder);
    await tester.tap(finder.hitTestable().first);
    await settle();
  }

  Future<void> tapText(String text) => tap('"$text"', find.text(text));

  /// Opens one of the four tabs of the bottom bar.
  Future<void> openTab(String label) => tap(
    'the $label tab',
    find.descendant(
      of: find.byWidgetPredicate(
        (Widget w) => w is Semantics && w.properties.label == label,
      ),
      matching: find.text(label),
    ),
  );

  /// Opens a page from the Services hub, as an employee does.
  Future<void> openService(String label) async {
    await tap('the Services button', find.byTooltip('Services'));
    await waitFor('the Services page', find.text('Pay and requests'));
    await tapText(label);
  }

  /// Leaves whatever is open and shows the dashboard again.
  Future<void> goHome() async {
    _container.read(routerProvider).goNamed(RouteNames.dashboard);
    await settle();
    await waitFor('the dashboard', find.text('Leave left'));
  }
}

Json asJson(Object? data) => (data! as Map<Object?, Object?>).cast();

List<Json> asRows(Object? data) =>
    (data! as List<Object?>).map(asJson).toList();
