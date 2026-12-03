import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/widgets/app_button.dart';
import 'package:hr_employee_app/features/auth/presentation/providers/auth_controller.dart';
import 'package:hr_employee_app/features/auth/presentation/providers/auth_state.dart';
import 'package:local_auth/local_auth.dart';
import 'package:material_ui/material_ui.dart';

/// Asks the device to confirm its owner.
abstract interface class DeviceAuth {
  /// Whether the device has a screen lock to ask for.
  Future<bool> isAvailable();

  /// True when the owner confirmed. A cancelled or failed prompt is false.
  Future<bool> confirm(String reason);
}

class LocalDeviceAuth implements DeviceAuth {
  final LocalAuthentication _auth = LocalAuthentication();

  @override
  Future<bool> isAvailable() async {
    try {
      return await _auth.isDeviceSupported();
    } on Object catch (_) {
      return false;
    }
  }

  @override
  Future<bool> confirm(String reason) async {
    try {
      // The device PIN is allowed too: a wet finger must not lock anyone out.
      return await _auth.authenticate(
        localizedReason: reason,
        persistAcrossBackgrounding: true,
      );
    } on Object catch (_) {
      return false;
    }
  }
}

final Provider<DeviceAuth> deviceAuthProvider = Provider<DeviceAuth>(
  (Ref ref) => LocalDeviceAuth(),
);

class AppLockState {
  const AppLockState({required this.isEnabled, required this.isLocked});

  final bool isEnabled;
  final bool isLocked;
}

/// A lock over an open session. It guards what is on the screen of a phone
/// that is already unlocked; the session itself is guarded by the server.
class AppLockController extends Notifier<AppLockState> {
  static const String _key = 'app.lock';

  /// Away for longer than this, the app locks.
  static const Duration grace = Duration(minutes: 1);

  DateTime? _leftAt;
  bool _isAsking = false;

  @override
  AppLockState build() {
    final bool enabled = ref.watch(preferencesServiceProvider).getBool(_key);
    return AppLockState(isEnabled: enabled, isLocked: enabled);
  }

  /// Turns the lock on or off; the owner confirms either way. False when the
  /// device has nothing to ask for or they did not confirm.
  Future<bool> setEnabled({
    required bool isEnabled,
    required String reason,
  }) async {
    final DeviceAuth auth = ref.read(deviceAuthProvider);
    if (!await auth.isAvailable() || !await auth.confirm(reason)) {
      return false;
    }
    await ref.read(preferencesServiceProvider).setBool(_key, value: isEnabled);
    state = AppLockState(isEnabled: isEnabled, isLocked: false);
    return true;
  }

  Future<void> unlock(String reason) async {
    if (_isAsking || !state.isLocked) {
      return;
    }
    _isAsking = true;
    try {
      if (await ref.read(deviceAuthProvider).confirm(reason) && ref.mounted) {
        signedIn();
      }
    } finally {
      _isAsking = false;
    }
  }

  /// The owner just proved who they are: nothing to confirm again.
  void signedIn() {
    _leftAt = null;
    state = AppLockState(isEnabled: state.isEnabled, isLocked: false);
  }

  void left(DateTime now) => _leftAt ??= now;

  void returned(DateTime now) {
    final DateTime? leftAt = _leftAt;
    _leftAt = null;
    if (state.isEnabled && leftAt != null && now.difference(leftAt) >= grace) {
      state = const AppLockState(isEnabled: true, isLocked: true);
    }
  }
}

final NotifierProvider<AppLockController, AppLockState> appLockProvider =
    NotifierProvider<AppLockController, AppLockState>(AppLockController.new);

/// Covers the app while it is locked.
class AppLockGate extends ConsumerStatefulWidget {
  const AppLockGate({required this.child, super.key});

  final Widget child;

  @override
  ConsumerState<AppLockGate> createState() => _AppLockGateState();
}

class _AppLockGateState extends ConsumerState<AppLockGate>
    with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final AppLockController lock = ref.read(appLockProvider.notifier);
    if (state == AppLifecycleState.paused) {
      lock.left(DateTime.now());
    } else if (state == AppLifecycleState.resumed) {
      lock.returned(DateTime.now());
    }
  }

  @override
  Widget build(BuildContext context) {
    final bool isLocked =
        ref.watch(appLockProvider.select((AppLockState s) => s.isLocked)) &&
        (ref.watch(authControllerProvider).value?.isAuthenticated ?? false);
    return Stack(
      fit: StackFit.expand,
      children: <Widget>[
        // Kept alive, so a half-filled form is still there after unlocking.
        ExcludeFocus(
          excluding: isLocked,
          child: ExcludeSemantics(excluding: isLocked, child: widget.child),
        ),
        if (isLocked) const _LockView(),
      ],
    );
  }
}

class _LockView extends ConsumerWidget {
  const _LockView();

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    body: SafeArea(
      child: Padding(
        padding: EdgeInsets.all(AppSpacing.xxl),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Icon(
              Icons.lock_outline_rounded,
              size: 56,
              color: Theme.of(context).colorScheme.primary,
            ),
            Gap.lg,
            Text(
              context.tr('The app is locked'),
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleLarge,
            ),
            Gap.xl,
            AppButton(
              label: context.tr('Unlock'),
              onPressed: () => ref
                  .read(appLockProvider.notifier)
                  .unlock(context.tr('Unlock')),
            ),
            Gap.sm,
            // The way out when the device cannot confirm its owner any more.
            AppButton.text(
              label: context.tr('Sign out'),
              onPressed: () =>
                  ref.read(authControllerProvider.notifier).signOut(),
            ),
          ],
        ),
      ),
    ),
  );
}
