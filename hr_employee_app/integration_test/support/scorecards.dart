import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:material_ui/material_ui.dart';

import 'e2e_app.dart';
import 'one_pdf.dart';

/// A scorecard that HR planned for these tests, in the given status.
Future<Json?> testScorecard(E2eApp app, String status) async =>
    (await app.getAll(ApiEndpoints.scorecards))
        .where(
          (Json c) =>
              '${c['periodName']}'.startsWith('TST-MOB ') &&
              c['status'] == status,
        )
        .firstOrNull;

/// `{ scorecard, canEdit }`.
Future<Json> scorecardDetail(E2eApp app, int id) =>
    app.getObject(ApiEndpoints.scorecardById(id));

int itemOf(Json scorecard, String code) => idOf(
  asRows(scorecard['items']).singleWhere((Json i) => i['kpiCode'] == code),
);

Map<String, num> actualsOf(Json scorecard) => <String, num>{
  for (final Json i in asRows(scorecard['items']))
    if (i['actualValue'] case final num value) '${i['kpiCode']}': value,
};

Future<void> openScorecard(E2eApp app, Json card) async {
  await app.openService('KPIs');
  await app.waitFor('the page', find.text('My KPIs'));
  final Finder rows = find.textContaining('KPIs · reviewer');
  await app.waitFor('the scorecards', rows);
  // The chart of earlier scores names the period too, and opens nothing.
  final Finder period = find.descendant(
    of: find.ancestor(
      of: rows,
      matching: find.byWidgetPredicate((Widget w) => w is AppCard),
    ),
    matching: find.text('${card['periodName']}'),
  );
  await app.reveal('the period', period);
  await app.tap('the period', period);
  await app.waitFor('the scorecard', find.text('Results entered'));
}

/// The page builds its fields while it scrolls, so each is scrolled to first.
Future<void> typeResult(
  E2eApp app,
  String what,
  String key,
  String text,
) async {
  final Finder field = find.byKey(ValueKey<String>(key));
  await app.reveal(what, field);
  await app.typeAt(what, field, text);
}

Future<void> chooseResult(E2eApp app, String what, String key) async {
  final Finder chip = find.byKey(ValueKey<String>(key));
  await app.reveal(what, chip);
  await app.tap(what, chip);
}

Future<void> addEvidence(E2eApp app, int itemId) async {
  await chooseResult(app, 'the evidence button', 'kpi-evidence-$itemId');
  await app.waitForMessage('${OnePdf.name} added.');
  await quiet(app);
}

/// The message at the foot covers the buttons there.
Future<void> quiet(E2eApp app) => app.waitUntil(
  'the last message to go',
  () => find.byType(SnackBar).evaluate().isEmpty,
);

int idOf(Json row) => (row['id'] as num).toInt();
