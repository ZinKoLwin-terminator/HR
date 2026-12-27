import 'package:flutter/rendering.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:material_ui/material_ui.dart';

/// The KPI choices ("Done", "4") were white on a nearly white chip.
void main() {
  for (final String name in <String>['light', 'dark']) {
    testWidgets('the label of a chip is readable in the $name theme', (
      WidgetTester tester,
    ) async {
      late ThemeData theme;
      await tester.pumpWidget(
        ScreenUtilInit(
          designSize: const Size(390, 844),
          builder: (_, _) => MaterialApp(
            theme: theme = name == 'light' ? AppTheme.light : AppTheme.dark,
            home: Scaffold(
              body: Column(
                children: <Widget>[
                  for (final bool isChosen in <bool>[true, false])
                    ChoiceChip(
                      label: Text('chosen $isChosen'),
                      selected: isChosen,
                      onSelected: (_) {},
                    ),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      for (final (bool isChosen, Color? fill) in <(bool, Color?)>[
        (true, theme.colorScheme.secondaryContainer),
        (false, theme.chipTheme.backgroundColor),
      ]) {
        // Text without a colour is painted white.
        final Color ink =
            tester
                .renderObject<RenderParagraph>(find.text('chosen $isChosen'))
                .text
                .style
                ?.color ??
            const Color(0xFFFFFFFF);
        expect(
          _contrast(ink, fill!),
          greaterThanOrEqualTo(4.5),
          reason: 'chosen: $isChosen',
        );
      }
    });
  }
}

double _contrast(Color a, Color b) {
  final double x = a.computeLuminance();
  final double y = b.computeLuminance();
  return x > y ? (x + 0.05) / (y + 0.05) : (y + 0.05) / (x + 0.05);
}
