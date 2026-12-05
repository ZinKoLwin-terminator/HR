import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/core/constants/storage_keys.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:material_ui/material_ui.dart';

/// Light unless the person chose dark. Not the system's setting: the brief
/// asks for the light palette.
class ThemeModeController extends Notifier<ThemeMode> {
  @override
  ThemeMode build() =>
      ref
              .watch(preferencesServiceProvider)
              .getString(PreferenceKeys.themeMode) ==
          ThemeMode.dark.name
      ? ThemeMode.dark
      : ThemeMode.light;

  Future<void> toggle() async {
    state = state == ThemeMode.dark ? ThemeMode.light : ThemeMode.dark;
    await ref
        .read(preferencesServiceProvider)
        .setString(PreferenceKeys.themeMode, state.name);
  }
}

final NotifierProvider<ThemeModeController, ThemeMode> themeModeProvider =
    NotifierProvider<ThemeModeController, ThemeMode>(ThemeModeController.new);
