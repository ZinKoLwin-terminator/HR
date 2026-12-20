import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/l10n/day_first_localizations.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  const DayFirstMaterialLocalizations l10n = DayFirstMaterialLocalizations();

  test('writes and reads dates day first', () {
    expect(l10n.formatCompactDate(DateTime(2026, 1, 5)), '05/01/2026');
    expect(l10n.parseCompactDate('05/01/2026'), DateTime(2026, 1, 5));
    expect(l10n.parseCompactDate('31/12/2026'), DateTime(2026, 12, 31));
    // Month first is no longer a date.
    expect(l10n.parseCompactDate('12/31/2026'), isNull);
    expect(l10n.parseCompactDate('31/02/2026'), isNull);
    expect(l10n.dateHelpText, 'dd/mm/yyyy');
    expect(l10n.formatShortDate(DateTime(2026, 12, 1)), '1 Dec 2026');
    expect(l10n.firstDayOfWeekIndex, 1);
  });

  testWidgets('the date range picker asks for dd/mm/yyyy', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: const <LocalizationsDelegate<dynamic>>[
          DayFirstMaterialLocalizations.delegate,
        ],
        home: Builder(
          builder: (BuildContext context) => TextButton(
            onPressed: () => showDateRangePicker(
              context: context,
              firstDate: DateTime(2026),
              lastDate: DateTime(2027),
              initialEntryMode: DatePickerEntryMode.input,
            ),
            child: const Text('open'),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    expect(find.text('dd/mm/yyyy'), findsWidgets);
    expect(find.text('mm/dd/yyyy'), findsNothing);
  });
}
