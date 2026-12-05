import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/core/constants/storage_keys.dart';
import 'package:hr_employee_app/core/l10n/strings_my.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:material_ui/material_ui.dart';

/// The languages of the app. English is the text in the code itself.
enum AppLanguage {
  english('en', 'English'),
  myanmar('my', 'မြန်မာ');

  const AppLanguage(this.code, this.label);

  final String code;
  final String label;

  static AppLanguage fromCode(String? code) => values.firstWhere(
    (AppLanguage l) => l.code == code,
    orElse: () => english,
  );
}

class AppLanguageController extends Notifier<AppLanguage> {
  static const String _key = PreferenceKeys.localeTag;

  @override
  AppLanguage build() => AppLanguage.fromCode(
    ref.watch(preferencesServiceProvider).getString(_key),
  );

  Future<void> select(AppLanguage language) async {
    state = language;
    await ref.read(preferencesServiceProvider).setString(_key, language.code);
  }
}

final NotifierProvider<AppLanguageController, AppLanguage> appLanguageProvider =
    NotifierProvider<AppLanguageController, AppLanguage>(
      AppLanguageController.new,
    );

/// Hands the chosen language to the widgets below. Without one the app is in
/// English, so a widget can be tested alone.
class AppLanguageScope extends InheritedWidget {
  const AppLanguageScope({
    required this.language,
    required super.child,
    super.key,
  });

  final AppLanguage language;

  static AppLanguage of(BuildContext context) =>
      context
          .dependOnInheritedWidgetOfExactType<AppLanguageScope>()
          ?.language ??
      AppLanguage.english;

  @override
  bool updateShouldNotify(AppLanguageScope oldWidget) =>
      language != oldWidget.language;
}

/// [english] in [language]: the English itself where there is no translation.
/// `{0}`, `{1}` are replaced by [args].
String translate(
  AppLanguage language,
  String english, [
  List<Object> args = const <Object>[],
]) {
  String text = language == AppLanguage.myanmar
      ? stringsMy[english] ?? english
      : english;
  for (final (int i, Object arg) in args.indexed) {
    text = text.replaceAll('{$i}', '$arg');
  }
  return text;
}

extension TranslateX on BuildContext {
  String tr(String english, [List<Object> args = const <Object>[]]) =>
      translate(AppLanguageScope.of(this), english, args);
}
