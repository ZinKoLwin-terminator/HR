import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'support/e2e_app.dart';
import 'support/kpi_review.dart';
import 'support/one_pdf.dart';
import 'support/scorecards.dart';

/// A KPI scorecard between an employee and their manager: submitted, returned
/// with a reason, submitted again and approved with a rating. On the emulator
/// against the local `HR` database. **Writes**: back up the database, then run
/// the whole file with `--dart-define=HRMS_E2E_ALLOW_WRITES=1`.
///
/// It needs the scorecard that `ui/e2e-api/mobile-data.flow.spec.ts` prepares
/// for the employee signed in here ("End-to-end tests on the emulator" in
/// `README.md`), and one sign-in by hand, as that employee's manager. After
/// that it goes back and forth between the two sessions by itself, and ends
/// with the employee's.
void main() {
  prepareBinding();

  final String run = 'TST-${DateFormat('MMddHHmmss').format(DateTime.now())}';
  final KpiJourney kpi = KpiJourney();

  kpi.test('MOB-KR-01 the employee submits results', kpi.employee, (
    app,
    id,
  ) async {
    final Json opened = asJson((await scorecardDetail(app, id))['scorecard']);
    await openScorecard(app, opened);
    await enterResults(app, opened, tasks: '90');
    await submitResults(app);
    await app.waitForMessage('Submitted for review. Score 89.00.');
    expect(await scorecardStatus(app, id), 'Submitted');
  });

  kpi.test('MOB-KR-02 the manager sends it back', kpi.manager, (app, id) async {
    final Json summary = await app.getObject(ApiEndpoints.teamSummary);
    expect(summary['canReviewKpi'], isTrue, reason: 'Needs kpi:Approve.');
    await openReview(app, id);
    await app.shows('the score', '89.00');
    await app.showsPart(
      'the result of the tasks',
      'Result 90',
      within: find.byType(Scaffold),
    );
    await app.reveal('the evidence', find.text(OnePdf.name));
    final Json before = await reviewOf(app, id);
    final Json file = asRows(before['items'])
        .expand((Json i) => asRows(i['attachments']))
        .single;
    expect(await app.send('GET', ApiEndpoints.teamEvidence(idOf(file))), 200);

    await app.tapText('Start review');
    await app.waitForMessage('Done.');
    expect((await reviewOf(app, id))['status'], 'Under Review');
    await app.waitUntil(
      'the start button to go',
      () => find.text('Start review').evaluate().isEmpty,
    );
    await quiet(app);

    await app.tapText('Return');
    await app.waitFor('the question', find.byType(AlertDialog));
    await confirmStep(app, 'Return');
    await app.waitFor('the refusal', find.text('A reason is required.'));
    await typeRemark(app, '$run please check the tasks');
    await confirmStep(app, 'Return');
    await app.waitForMessage('Done.');

    // It is the employee's again, and gone from the manager's list.
    expect(await isWaitingForReview(app, id), isFalse);
    expect(await sendStep(app, id, 'approve'), 409);
  });

  kpi.test('MOB-KR-03 the employee corrects and submits again', kpi.employee, (
    app,
    id,
  ) async {
    final Json detail = await scorecardDetail(app, id);
    final Json card = asJson(detail['scorecard']);
    expect(card['status'], 'Returned');
    expect(detail['canEdit'], isTrue);
    await openScorecard(app, card);
    await app.reveal(
      'the reason of the manager',
      find.textContaining('$run please check the tasks'),
    );
    await typeResult(
      app,
      'the tasks',
      'kpi-actual-${itemOf(card, 'OUTPUT-TASKS')}',
      '100',
    );
    await quiet(app);
    await submitResults(app);
    await app.waitForMessage('Submitted for review. Score 93.00.');
    expect(await scorecardStatus(app, id), 'Resubmitted');
    // An employee is not their own reviewer.
    expect(await app.send('GET', ApiEndpoints.teamReview(id)), anyOf(403, 404));
  });

  kpi.test('MOB-KR-04 the manager approves with a rating', kpi.manager, (
    app,
    id,
  ) async {
    await openReview(app, id);
    await app.shows('the new score', '93.00');
    final Finder rating = find.byKey(const ValueKey<String>('review-rating'));
    await app.reveal('the rating', rating);
    await app.typeAt('the rating', rating, '6');
    await app.tapText('Approve');
    await app.waitForMessage('Enter a rating from 1 to 5.');
    expect((await reviewOf(app, id))['status'], 'Resubmitted');
    await quiet(app);

    await app.typeAt('the rating', rating, '4');
    await app.tapText('Approve');
    await app.waitFor('the question', find.byType(AlertDialog));
    await typeRemark(app, '$run $_praise');
    await confirmStep(app, 'Approve');
    await app.waitForMessage('Done.');
    final Json after = await reviewOf(app, id);
    expect(after['status'], 'Finalized');
    expect(after['managerRating'], 4);
    expect(await isWaitingForReview(app, id), isFalse);
  });

  // Alone, it reads what an earlier run finished: nobody has to sign in.
  testWidgets('MOB-KR-05 the employee reads the result', (
    WidgetTester tester,
  ) async {
    final E2eApp app = await E2eApp.open(tester, allowWrites: true);
    final Json? card = kpi.cardId == null
        ? await _approvedEarlier(app)
        : asJson((await scorecardDetail(app, kpi.cardId!))['scorecard']);
    if (card == null) {
      fail('No scorecard was approved in MOB-KR-04. Run the whole file.');
    }
    expect(card['status'], 'Finalized');
    await openScorecard(app, card);
    await app.shows('the heading of the score', 'Overall score · final');
    await app.shows('the score', '93.00');
    await app.reveal('the feedback', find.text('Review feedback'));
    await app.shows("the manager's comment", '${card['managerComment']}');
    expect(find.text('Submit'), findsNothing);
    await app.close();
  }, timeout: const Timeout(Duration(minutes: 12)));
}

const String _praise = 'good progress';

Future<Json?> _approvedEarlier(E2eApp app) async {
  for (final Json row in await app.getAll(ApiEndpoints.scorecards)) {
    if (!'${row['periodName']}'.startsWith('TST-MOB ') ||
        row['status'] != 'Finalized') {
      continue;
    }
    final Json card = asJson(
      (await scorecardDetail(app, idOf(row)))['scorecard'],
    );
    if ('${card['managerComment']}'.endsWith(_praise) &&
        card['overallScore'] == 93) {
      return card;
    }
  }
  return null;
}
