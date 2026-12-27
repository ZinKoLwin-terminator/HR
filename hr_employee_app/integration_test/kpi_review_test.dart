import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/widgets/app_button.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'support/e2e_app.dart';
import 'support/one_pdf.dart';
import 'support/scorecards.dart';
import 'support/team_requests.dart' show inDialog;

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
  final _Person employee = _Person();
  final _Person manager = _Person();
  int? cardId;

  void journey(
    String name,
    _Person person,
    Future<void> Function(E2eApp app, int id) body,
  ) {
    testWidgets(name, (WidgetTester tester) async {
      final bool isFirst = identical(person, employee) && person.code == null;
      if (!isFirst && cardId == null) {
        fail('Not run: MOB-KR-01 submitted nothing. Run the whole file.');
      }
      if (!isFirst) {
        await person.takePhone();
      }
      final E2eApp app = await E2eApp.open(
        tester,
        allowWrites: true,
        filePicker: const OnePdf(),
        signInPatience: const Duration(minutes: 30),
      );
      final String code =
          '${(await app.getObject(ApiEndpoints.myProfile))['employeeId']}';
      if (person.code != null && person.code != code) {
        fail('Somebody else is signed in.');
      }
      if (identical(person, manager) && code == employee.code) {
        fail('Sign in as the manager, not as the employee.');
      }
      person.code = code;
      try {
        if (isFirst) {
          final Json? card = await testScorecard(app, 'Draft');
          if (card == null) {
            fail('No TST-MOB scorecard waits for results: run "prepare".');
          }
          await body(app, idOf(card));
          cardId = idOf(card);
        } else {
          await body(app, cardId!);
        }
        await app.close();
      } finally {
        // A renewed session replaces the one kept before.
        await person.leavePhone(app);
        await employee.takePhone();
      }
    }, timeout: const Timeout(Duration(minutes: 40)));
  }

  journey('MOB-KR-01 the employee submits results', employee, (app, id) async {
    final Json opened = asJson((await scorecardDetail(app, id))['scorecard']);
    await openScorecard(app, opened);
    final int tasks = itemOf(opened, 'OUTPUT-TASKS');
    await typeResult(app, 'the tasks', 'kpi-actual-$tasks', '90');
    await addEvidence(app, tasks);
    await chooseResult(
      app,
      'four of five',
      'kpi-choice-${itemOf(opened, 'CUSTOMER-RATING')}-4',
    );
    await chooseResult(
      app,
      'done',
      'kpi-choice-${itemOf(opened, 'TRAINING-DONE')}-1',
    );
    await _submit(app);
    await app.waitForMessage('Submitted for review. Score 89.00.');
    expect(await _status(app, id), 'Submitted');
  });

  journey('MOB-KR-02 the manager sends it back', manager, (app, id) async {
    final Json summary = await app.getObject(ApiEndpoints.teamSummary);
    expect(summary['canReviewKpi'], isTrue, reason: 'Needs kpi:Approve.');
    await _openReview(app, id);
    await app.shows('the score', '89.00');
    await app.showsPart(
      'the result of the tasks',
      'Result 90',
      within: find.byType(Scaffold),
    );
    await app.reveal('the evidence', find.text(OnePdf.name));
    final Json before = await _review(app, id);
    final Json file = asRows(before['items'])
        .expand((Json i) => asRows(i['attachments']))
        .single;
    expect(await app.send('GET', ApiEndpoints.teamEvidence(idOf(file))), 200);

    await app.tapText('Start review');
    await app.waitForMessage('Done.');
    expect((await _review(app, id))['status'], 'Under Review');
    await app.waitUntil(
      'the start button to go',
      () => find.text('Start review').evaluate().isEmpty,
    );
    await quiet(app);

    await app.tapText('Return');
    await app.waitFor('the question', find.byType(AlertDialog));
    await _confirm(app, 'Return');
    await app.waitFor('the refusal', find.text('A reason is required.'));
    await _remark(app, '$run please check the tasks');
    await _confirm(app, 'Return');
    await app.waitForMessage('Done.');

    // It is the employee's again, and gone from the manager's list.
    expect(await _isWaiting(app, id), isFalse);
    expect(
      await app.send(
        'POST',
        ApiEndpoints.teamReviewStep(id, 'approve'),
        <String, dynamic>{'rowVersion': (await _review(app, id))['rowVersion']},
      ),
      409,
    );
  });

  journey('MOB-KR-03 the employee corrects and submits again', employee, (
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
    await _submit(app);
    await app.waitForMessage('Submitted for review. Score 93.00.');
    expect(await _status(app, id), 'Resubmitted');
    // An employee is not their own reviewer.
    expect(await app.send('GET', ApiEndpoints.teamReview(id)), anyOf(403, 404));
  });

  journey('MOB-KR-04 the manager approves with a rating', manager, (
    app,
    id,
  ) async {
    await _openReview(app, id);
    await app.shows('the new score', '93.00');
    final Finder rating = find.byKey(const ValueKey<String>('review-rating'));
    await app.reveal('the rating', rating);
    await app.typeAt('the rating', rating, '6');
    await app.tapText('Approve');
    await app.waitForMessage('Enter a rating from 1 to 5.');
    expect((await _review(app, id))['status'], 'Resubmitted');
    await quiet(app);

    await app.typeAt('the rating', rating, '4');
    await app.tapText('Approve');
    await app.waitFor('the question', find.byType(AlertDialog));
    await _remark(app, '$run $_praise');
    await _confirm(app, 'Approve');
    await app.waitForMessage('Done.');
    final Json after = await _review(app, id);
    expect(after['status'], 'Finalized');
    expect(after['managerRating'], 4);
    expect(await _isWaiting(app, id), isFalse);
  });

  // Alone, it reads what an earlier run finished: nobody has to sign in.
  testWidgets('MOB-KR-05 the employee reads the result', (
    WidgetTester tester,
  ) async {
    final E2eApp app = await E2eApp.open(tester, allowWrites: true);
    final Json? card = cardId == null
        ? await _approvedEarlier(app)
        : asJson((await scorecardDetail(app, cardId!))['scorecard']);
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

/// One of the two people, and the session they left on the phone.
class _Person {
  String? code;
  E2eApp? _app;
  Map<String, String> _session = const <String, String>{};
  static E2eApp? _phone;

  Future<void> leavePhone(E2eApp app) async {
    _phone = app;
    _app = app;
    _session = await app.readSession();
  }

  /// The login screen, for somebody who has not signed in yet.
  Future<void> takePhone() async => (_app ?? _phone!).writeSession(_session);
}

Future<void> _submit(E2eApp app) async {
  await app.tapText('Submit');
  await app.waitFor('the question', find.text('Submit your results?'));
  await app.tap('the confirmation', inDialog('Submit'));
}

/// The button: the title of the dialog reads the same.
Future<void> _confirm(E2eApp app, String label) => app.tap(
  'the confirmation',
  find.descendant(
    of: find.byType(AlertDialog),
    matching: find.widgetWithText(AppButton, label),
  ),
);

Future<void> _remark(E2eApp app, String text) => app.typeAt(
  'the remarks',
  find.byKey(const ValueKey<String>('decision-remarks')),
  text,
);

Future<Object?> _status(E2eApp app, int id) async =>
    asJson((await scorecardDetail(app, id))['scorecard'])['status'];

Future<Json> _review(E2eApp app, int id) =>
    app.getObject(ApiEndpoints.teamReview(id));

Future<bool> _isWaiting(E2eApp app, int id) async =>
    (await app.getAll(ApiEndpoints.teamReviews)).any((Json c) => idOf(c) == id);

/// Opens the scorecard from the Services page, and only a test one.
Future<void> _openReview(E2eApp app, int id) async {
  final Json card = (await app.getAll(ApiEndpoints.teamReviews))
      .singleWhere((Json c) => idOf(c) == id);
  final String period = '${card['periodName']}';
  if (!period.startsWith('TST-MOB ')) {
    fail('Not a test scorecard.');
  }
  await app.openService('KPI reviews');
  await app.tap('the scorecard', find.textContaining(period));
  await app.waitFor('the decision', find.text(period));
  await app.settle();
}
