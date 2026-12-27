import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'support/e2e_app.dart';
import 'support/kpi_review.dart';
import 'support/scorecards.dart';

/// A KPI scorecard that the manager rejects: it is final, for both of them. On
/// the emulator against the local `HR` database. **Writes**: back up the
/// database, then run the whole file with
/// `--dart-define=HRMS_E2E_ALLOW_WRITES=1`.
///
/// It needs a scorecard of its own from "prepare", and one sign-in by hand as
/// the manager, like `kpi_review_test.dart`.
void main() {
  prepareBinding();

  final String run = 'TST-${DateFormat('MMddHHmmss').format(DateTime.now())}';
  final KpiJourney kpi = KpiJourney();

  kpi.test('MOB-KJ-01 the employee submits results', kpi.employee, (
    app,
    id,
  ) async {
    final Json card = asJson((await scorecardDetail(app, id))['scorecard']);
    await openScorecard(app, card);
    await enterResults(app, card, tasks: '90');
    await submitResults(app);
    await app.waitForMessage('Submitted for review. Score 89.00.');
    expect(await scorecardStatus(app, id), 'Submitted');
  });

  kpi.test('MOB-KJ-02 the manager rejects it', kpi.manager, (app, id) async {
    await openReview(app, id);
    await app.shows('the score', '89.00');

    // Without a reason nothing is decided, on the screen or past it.
    await app.tapText('Reject');
    await app.waitFor('the question', find.byType(AlertDialog));
    await confirmStep(app, 'Reject');
    await app.waitFor('the refusal', find.text('A reason is required.'));
    expect(await sendStep(app, id, 'reject'), 400);
    expect((await reviewOf(app, id))['status'], 'Submitted');

    await typeRemark(app, '$run $_reason');
    await confirmStep(app, 'Reject');
    await app.waitForMessage('Done.');

    expect((await reviewOf(app, id))['status'], 'Rejected');
    expect(await isWaitingForReview(app, id), isFalse);
    // Final: the manager cannot change their mind.
    const Json comment = <String, dynamic>{'comment': 'TST- second decision'};
    for (final String step in <String>['approve', 'return', 'reject']) {
      expect(await sendStep(app, id, step, comment), 409, reason: step);
    }
    expect((await reviewOf(app, id))['status'], 'Rejected');
  });

  // Alone, it reads what an earlier run rejected: nobody has to sign in.
  testWidgets('MOB-KJ-03 the employee reads the rejection', (
    WidgetTester tester,
  ) async {
    final E2eApp app = await E2eApp.open(tester, allowWrites: true);
    final int? id =
        kpi.cardId ??
        switch (await testScorecard(app, 'Rejected')) {
          final Json row => idOf(row),
          null => null,
        };
    if (id == null) {
      fail('No scorecard was rejected in MOB-KJ-02. Run the whole file.');
    }
    final Json detail = await scorecardDetail(app, id);
    final Json card = asJson(detail['scorecard']);
    expect(card['status'], 'Rejected');
    expect(detail['canEdit'], isFalse);

    await openScorecard(app, card);
    await app.reveal(
      'who rejected it, and why',
      find.byWidgetPredicate(
        (Widget w) =>
            w is Text &&
            (w.data ?? '').startsWith('Rejected by ') &&
            w.data!.contains(kpi.cardId == null ? _reason : '$run $_reason'),
      ),
    );
    await app.shows('that it is final', 'Rejected. This scorecard is final.');
    expect(find.text('Submit'), findsNothing);
    expect(find.text('Save draft'), findsNothing);
    await app.reveal('the feedback', find.text('Review feedback'));

    // The server keeps it closed as well.
    final Json version = <String, dynamic>{'rowVersion': card['rowVersion']};
    expect(
      await app.send(
        'PUT',
        ApiEndpoints.scorecardResults(id),
        <String, dynamic>{
          ...version,
          'items': <Json>[
            <String, dynamic>{
              'id': itemOf(card, 'OUTPUT-TASKS'),
              'actualValue': 100,
            },
          ],
        },
      ),
      409,
    );
    expect(
      await app.send('POST', ApiEndpoints.submitScorecard(id), version),
      409,
    );
    expect(
      actualsOf(asJson((await scorecardDetail(app, id))['scorecard'])),
      containsPair('OUTPUT-TASKS', 90),
    );
    await app.close();
  }, timeout: const Timeout(Duration(minutes: 12)));
}

const String _reason = 'the results belong to another month';
