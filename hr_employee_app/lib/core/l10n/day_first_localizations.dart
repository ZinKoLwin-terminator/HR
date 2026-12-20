import 'package:flutter/foundation.dart' show SynchronousFuture;
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

/// The Material widgets' English strings with dates written day first.
///
/// `DefaultMaterialLocalizations` is US English only, so a date picker asks
/// for `mm/dd/yyyy`. The whole app writes `d MMM yyyy`, and the picker should
/// agree: `dd/mm/yyyy` in the entry field, weeks starting on Monday.
class DayFirstMaterialLocalizations extends DefaultMaterialLocalizations {
  const DayFirstMaterialLocalizations();

  /// Put in `MaterialApp.localizationsDelegates`; the first delegate of a type
  /// wins over the built-in one.
  static const LocalizationsDelegate<MaterialLocalizations> delegate =
      _DayFirstDelegate();

  static final DateFormat _short = DateFormat('d MMM yyyy');
  static final DateFormat _medium = DateFormat('EEE, d MMM');
  static final DateFormat _full = DateFormat('EEEE, d MMMM yyyy');
  static final DateFormat _shortMonthDay = DateFormat('d MMM');

  @override
  String formatCompactDate(DateTime date) =>
      '${_two(date.day)}/${_two(date.month)}/${date.year.toString().padLeft(4, '0')}';

  @override
  DateTime? parseCompactDate(String? inputString) {
    final List<String>? parts = inputString?.split('/');
    if (parts == null || parts.length != 3) {
      return null;
    }
    final int? day = int.tryParse(parts[0]);
    final int? month = int.tryParse(parts[1]);
    final int? year = int.tryParse(parts[2]);
    if (day == null || month == null || year == null || year < 1) {
      return null;
    }
    final DateTime date = DateTime(year, month, day);
    // DateTime rolls 31/02 over into March; that is not a date the user typed.
    return date.year == year && date.month == month && date.day == day
        ? date
        : null;
  }

  @override
  String formatShortDate(DateTime date) => _short.format(date);

  @override
  String formatMediumDate(DateTime date) => _medium.format(date);

  @override
  String formatFullDate(DateTime date) => _full.format(date);

  @override
  String formatShortMonthDay(DateTime date) => _shortMonthDay.format(date);

  @override
  int get firstDayOfWeekIndex => 1; // Monday

  @override
  String get dateHelpText => 'dd/mm/yyyy';

  static String _two(int value) => value < 10 ? '0$value' : '$value';
}

class _DayFirstDelegate extends LocalizationsDelegate<MaterialLocalizations> {
  const _DayFirstDelegate();

  @override
  bool isSupported(Locale locale) => locale.languageCode == 'en';

  @override
  Future<MaterialLocalizations> load(Locale locale) =>
      SynchronousFuture<MaterialLocalizations>(
        const DayFirstMaterialLocalizations(),
      );

  @override
  bool shouldReload(_DayFirstDelegate old) => false;
}
