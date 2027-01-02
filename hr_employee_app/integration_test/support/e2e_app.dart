import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/app/app.dart';
import 'package:hr_employee_app/app/config/app_config.dart';
import 'package:hr_employee_app/app/router/app_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/core/constants/storage_keys.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/l10n/strings_my.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/network/offline_cache.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/services/device_info_service.dart';
import 'package:hr_employee_app/core/services/file_picker_service.dart';
import 'package:hr_employee_app/core/storage/preferences_service.dart';
import 'package:hr_employee_app/core/storage/secure_storage_service.dart';
import 'package:hr_employee_app/core/storage/token_storage.dart';
import 'package:hr_employee_app/core/widgets/app_text_field.dart';
import 'package:hr_employee_app/features/app_lock/app_lock.dart';
import 'package:hr_employee_app/features/leave/presentation/providers/leave_providers.dart';
import 'package:hr_employee_app/features/payslip/data/datasources/payslip_document_store.dart';
import 'package:hr_employee_app/features/payslip/data/repositories/payslip_repository_impl.dart';
import 'package:hr_employee_app/features/payslip/presentation/providers/payslip_providers.dart';
import 'package:hr_employee_app/features/profile/presentation/screens/services_screen.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';

/// The only server these tests may reach: the mobile API on this PC, as the
/// Android emulator sees it. Only the scripts in `tool/` name another port.
const int _localPort = int.fromEnvironment('HRMS_E2E_PORT', defaultValue: 5000);

/// A phone on the USB cable reaches this PC as itself, through `adb reverse`.
const String _localHost = bool.fromEnvironment('HRMS_E2E_PHONE')
    ? '127.0.0.1'
    : '10.0.2.2';
const String localApi = 'http://$_localHost:$_localPort/api/v1';

/// How long the login screen waits for the person at the emulator.
const Duration _signInPatience = Duration(minutes: 8);

const Duration _patience = Duration(seconds: 40);

/// Set by hand for a run that changes the local database, after a backup.
const bool writesAllowed = int.fromEnvironment('HRMS_E2E_ALLOW_WRITES') == 1;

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
/// pass, unless the run is a write run (see [writesAllowed]).
class ReadOnlyGuard extends Interceptor {
  ReadOnlyGuard({required this.allowWrites});

  final bool allowWrites;
  final List<String> blocked = <String>[];

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    const Set<String> session = <String>{
      ApiEndpoints.login,
      ApiEndpoints.refreshToken,
    };
    if (allowWrites ||
        options.method == 'GET' ||
        session.contains(options.path)) {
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
  ///
  /// Without [needsSignIn] the login screen is a fine place to be.
  ///
  /// [filePicker] stands in for the phone's own, which a test cannot operate.
  ///
  /// So do [deviceAuth], for the screen lock, and [payslipFiles], for the app
  /// that shows a PDF.
  ///
  /// With [allowWrites] the app may change data, and only in a run started
  /// with `--dart-define=HRMS_E2E_ALLOW_WRITES=1`.
  static Future<E2eApp> open(
    WidgetTester tester, {
    bool allowWrites = false,
    Duration signInPatience = _signInPatience,
    bool needsSignIn = true,
    FilePickerService? filePicker,
    DeviceAuth? deviceAuth,
    PayslipDocumentStore? payslipFiles,
  }) async {
    if (allowWrites && !writesAllowed) {
      fail(
        'This test changes the local HR database. Back it up, then add '
        '--dart-define=HRMS_E2E_ALLOW_WRITES=1.',
      );
    }
    final AppConfig built = AppConfig.fromDartDefine();
    if (built.useMockData || built.apiBaseUrl != localApi) {
      fail(
        'Run against the local API only: --dart-define=USE_MOCK_DATA=false '
        '--dart-define=API_BASE_URL=$localApi',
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
        if (filePicker != null)
          filePickerServiceProvider.overrideWithValue(filePicker),
        if (deviceAuth != null)
          deviceAuthProvider.overrideWithValue(deviceAuth),
        if (payslipFiles != null)
          payslipRepositoryProvider.overrideWith(
            (Ref ref) => PayslipRepositoryImpl(
              remote: ref.watch(payslipRemoteDataSourceProvider),
              logger: ref.watch(appLoggerProvider),
              documentStore: payslipFiles,
            ),
          ),
      ],
    );
    final ReadOnlyGuard guard = ReadOnlyGuard(allowWrites: allowWrites);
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
    if (needsSignIn && home.evaluate().isEmpty) {
      await app.waitForSignIn(signInPatience);
    }
    return app;
  }

  bool get isAtLogin => <String>[
    'Welcome back',
    stringsMy['Welcome back']!,
  ].any((String title) => find.text(title).evaluate().isNotEmpty);

  /// The device's own encrypted storage, where the session is kept.
  /// Still usable when the test that opened the app is over.
  late final SecureStorageService storage = _container.read(
    secureStorageServiceProvider,
  );

  TokenStorage get tokens => _container.read(tokenStorageProvider);

  String get deviceId => _container.read(deviceInfoProvider).deviceId;

  /// What the phone keeps of the session. Never print it.
  Future<Map<String, String>> readSession() async => <String, String>{
    for (final String key in _sessionKeys) key: ?await storage.read(key),
  };

  /// Puts back what [readSession] gave, or with nothing leaves the phone
  /// signed out. The session on the server stays as it is.
  Future<void> writeSession(Map<String, String> session) async {
    for (final String key in _sessionKeys) {
      if (session[key] case final String value) {
        await storage.write(key, value);
      } else {
        await storage.delete(key);
      }
    }
  }

  static const List<String> _sessionKeys = <String>[
    SecureStorageKeys.accessToken,
    SecureStorageKeys.refreshToken,
    SecureStorageKeys.accessTokenExpiresAt,
    SecureStorageKeys.refreshTokenExpiresAt,
    SecureStorageKeys.cachedUser,
  ];

  /// Shows the page that is open in [language]. The choice is not kept on the
  /// phone.
  Future<void> useLanguage(AppLanguage language) async {
    await _container.read(appLanguageProvider.notifier).select(language);
    await settle();
  }

  /// Signs out as an employee does, from the profile.
  Future<void> signOut() async {
    await goHome();
    await openTab('Profile');
    await tapText('Sign out');
    await waitFor('the question', find.text('Sign out?'));
    await tap(
      'the confirmation',
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.text('Sign out'),
      ),
    );
    await waitUntil('the login screen', () => isAtLogin);
  }

  /// Waits on the login screen for a person to sign in by hand.
  Future<void> waitForSignIn(Duration patience) async {
    debugPrint('E2E: sign in on the emulator. The test is waiting.');
    await waitUntil(
      'a sign-in on the emulator',
      () => find.text('Leave left').evaluate().isNotEmpty,
      timeout: patience,
    );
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

  /// Sends a request straight to the server and returns its status, for the
  /// refusals the app does not offer and for cleaning up.
  Future<int> send(String method, String path, [Object? body]) async {
    final Response<Object?> response = await _container
        .read(dioProvider)
        .request<Object?>(
          path,
          data: body,
          options: Options(method: method, validateStatus: (_) => true),
        );
    return response.statusCode ?? 0;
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

  /// Types into the field with [label] above it.
  Future<void> typeInto(String label, String text) => typeAt(
    label,
    find.byWidgetPredicate(
      (Widget w) =>
          (w is AppTextField && w.label == label) ||
          (w is AppPasswordField && w.label == label),
    ),
    text,
  );

  Future<void> typeAt(String what, Finder field, String text) async {
    await waitFor(what, field);
    await reveal(what, field);
    // The binding opens the keyboard only for another field than last time, and
    // it was closed below: without this a second text would get lost.
    tester.binding.focusedEditable = null;
    await tester.enterText(
      find.descendant(
        of: field,
        matching: find.byType(EditableText),
        matchRoot: true,
      ),
      text,
    );
    // The keyboard would cover the buttons below the field.
    FocusManager.instance.primaryFocus?.unfocus();
    await settle();
    await waitUntil(
      'the keyboard to close',
      () => tester.view.viewInsets.bottom == 0,
    );
    // A button at the foot of the screen moves down with the keyboard.
    await settle();
  }

  /// Fills the date picker that [opener] opens, by its text field.
  Future<void> pickDate(String what, Finder opener, DateTime date) async {
    await tap(what, opener);
    final MaterialLocalizations l10n = await _pickerTexts();
    await tap(
      'the date as text',
      find.byTooltip(l10n.inputDateModeButtonLabel),
    );
    await tester.enterText(_inPicker(), l10n.formatCompactDate(date));
    await tester.pump();
    await tap('OK', find.text(l10n.okButtonLabel));
    await waitUntil('the picker to close', _noPicker);
  }

  /// Like [pickDate], for a picker of a first and a last day.
  Future<void> pickDateRange(
    String what,
    Finder opener,
    DateTime from,
    DateTime to,
  ) async {
    await tap(what, opener);
    final MaterialLocalizations l10n = await _pickerTexts();
    await tap(
      'the dates as text',
      find.byTooltip(l10n.inputDateModeButtonLabel),
    );
    await tester.enterText(_inPicker().at(0), l10n.formatCompactDate(from));
    await tester.enterText(_inPicker().at(1), l10n.formatCompactDate(to));
    await tester.pump();
    await tap('OK', find.text(l10n.okButtonLabel));
    await waitUntil('the picker to close', _noPicker);
  }

  /// Fills the time picker that [opener] opens, by its text fields.
  Future<void> pickTime(String what, Finder opener, TimeOfDay time) async {
    await tap(what, opener);
    final MaterialLocalizations l10n = await _pickerTexts();
    await tap(
      'the time as text',
      find.byTooltip(l10n.inputTimeModeButtonLabel),
    );
    final Finder half = find.text(
      time.period == DayPeriod.am
          ? l10n.anteMeridiemAbbreviation
          : l10n.postMeridiemAbbreviation,
    );
    final bool isTwelveHour = half.evaluate().isNotEmpty;
    final int hour = isTwelveHour ? time.hourOfPeriod : time.hour;
    await tester.enterText(
      _inPicker().at(0),
      '${hour == 0 && isTwelveHour ? 12 : hour}',
    );
    await tester.enterText(
      _inPicker().at(1),
      time.minute.toString().padLeft(2, '0'),
    );
    if (isTwelveHour) {
      await tap('the half of the day', half);
    }
    await tap('OK', find.text(l10n.okButtonLabel));
    await waitUntil('the picker to close', _noPicker);
  }

  Finder _inPicker() => find.descendant(
    of: find.byType(Dialog),
    matching: find.byType(EditableText),
  );

  bool _noPicker() => find.byType(Dialog).evaluate().isEmpty;

  Future<MaterialLocalizations> _pickerTexts() async {
    await waitFor('the picker', find.byType(Dialog));
    return MaterialLocalizations.of(tester.element(find.byType(Dialog).first));
  }

  /// Waits for the message at the foot of the screen. A refusal is named by
  /// the message the app showed instead.
  Future<void> waitForMessage(String part) async {
    final Finder bar = find.descendant(
      of: find.byType(SnackBar),
      matching: find.byType(Text),
    );
    bool isShown() => find.textContaining(part).evaluate().isNotEmpty;
    final Set<String> others = <String>{};
    final Stopwatch clock = Stopwatch()..start();
    while (!isShown()) {
      if (clock.elapsed > _patience) {
        fail('Waited for the message "$part", saw $others.');
      }
      final Iterable<Element> shown = bar.evaluate();
      if (shown.isNotEmpty) {
        final String? text = (shown.first.widget as Text).data;
        if (text != null && !text.contains(part)) {
          others.add(text);
          // An older message may still be leaving.
          await settle();
          if (!isShown() && clock.elapsed > const Duration(seconds: 6)) {
            fail('Expected "$part", the app says "$text".');
          }
        }
      }
      await tester.pump(const Duration(milliseconds: 100));
    }
  }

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
    final Finder hub = find.text('Pay and requests');
    if (hub.evaluate().isEmpty) {
      // The tab opens on the page left there; a second tap goes to its start.
      await tap('the Services button again', find.byTooltip('Services'));
    }
    await waitFor('the Services page', hub);
    // The approvals come last: on a short screen they are not built until the
    // list is scrolled to them, and they wait for the server.
    final Finder service = find.text(label);
    final Finder list = find.descendant(
      of: find.byType(ServicesScreen),
      matching: find.byType(ListView),
    );
    final Stopwatch clock = Stopwatch()..start();
    while (service.evaluate().isEmpty && clock.elapsed < _patience) {
      await tester.drag(list.first, const Offset(0, -150));
      await tester.pump(const Duration(milliseconds: 300));
    }
    await tapText(label);
  }

  /// Opens a page that only a link from outside the app leads to.
  Future<void> openLink(String route, Map<String, String> query) async {
    _container.read(routerProvider).goNamed(route, queryParameters: query);
    await settle();
  }

  /// Leaves whatever is open and shows the dashboard again.
  Future<void> goHome() async {
    _container.read(routerProvider).goNamed(RouteNames.dashboard);
    await settle();
    await waitFor('the dashboard', find.text('Leave left'));
    // A message at the foot moves the buttons there while it comes and goes.
    await waitUntil(
      'the last message to go',
      () => find.byType(SnackBar).evaluate().isEmpty,
    );
    await settle();
  }
}

Json asJson(Object? data) => (data! as Map<Object?, Object?>).cast();

List<Json> asRows(Object? data) =>
    (data! as List<Object?>).map(asJson).toList();
