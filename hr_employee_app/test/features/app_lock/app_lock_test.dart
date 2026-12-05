import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/storage/preferences_service.dart';
import 'package:hr_employee_app/features/app_lock/app_lock.dart';

class _Device implements DeviceAuth {
  bool available = true;
  bool confirms = true;

  @override
  Future<bool> isAvailable() async => available;

  @override
  Future<bool> confirm(String reason) async => confirms;
}

void main() {
  late _Device device;
  late ProviderContainer container;
  final DateTime noon = DateTime(2026, 6, 10, 12);

  AppLockController lock() => container.read(appLockProvider.notifier);
  AppLockState state() => container.read(appLockProvider);

  Future<void> start({required bool isOn}) async {
    device = _Device();
    final InMemoryPreferencesService preferences = InMemoryPreferencesService();
    await preferences.setBool('app.lock', value: isOn);
    container = ProviderContainer(
      overrides: [
        preferencesServiceProvider.overrideWithValue(preferences),
        deviceAuthProvider.overrideWithValue(device),
      ],
    );
    addTearDown(container.dispose);
  }

  test('is off until turned on, and then starts locked', () async {
    await start(isOn: false);
    expect(state().isLocked, isFalse);

    await start(isOn: true);
    expect(state().isLocked, isTrue);
  });

  test('stays locked until the owner confirms', () async {
    await start(isOn: true);
    device.confirms = false;
    await lock().unlock('Unlock');
    expect(state().isLocked, isTrue);

    device.confirms = true;
    await lock().unlock('Unlock');
    expect(state().isLocked, isFalse);
  });

  test('locks after a minute away, not after a glance', () async {
    await start(isOn: true);
    lock()
      ..signedIn()
      ..left(noon)
      ..returned(noon.add(const Duration(seconds: 59)));
    expect(state().isLocked, isFalse);

    lock()
      ..left(noon)
      ..returned(noon.add(const Duration(minutes: 1)));
    expect(state().isLocked, isTrue);
  });

  test('cannot be turned off by someone who is not the owner', () async {
    await start(isOn: true);
    device.confirms = false;

    expect(await lock().setEnabled(isEnabled: false, reason: ''), isFalse);
    expect(state().isEnabled, isTrue);
  });

  test('cannot be turned on without a screen lock', () async {
    await start(isOn: false);
    device.available = false;

    expect(await lock().setEnabled(isEnabled: true, reason: ''), isFalse);
    expect(state().isEnabled, isFalse);
  });
}
