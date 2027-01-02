import 'package:integration_test/integration_test_driver.dart';

/// Lets `flutter drive` run an emulator test from an APK that is already
/// built (`HRMS_E2E_32BIT` in `tool/run-leaver-test.sh`).
Future<void> main() => integrationDriver();
