import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/widgets/app_button.dart';
import 'package:material_ui/material_ui.dart';

import 'e2e_app.dart';
import 'one_pdf.dart';
import 'scorecards.dart';
import 'team_requests.dart' show inDialog;

/// A scorecard that goes between an employee and their manager on one phone.
///
/// The employee is signed in at the start, and the manager signs in by hand
/// once. After that each test takes the session of its own person, and every
/// test leaves the employee's behind.
class KpiJourney {
  final KpiPerson employee = KpiPerson();
  final KpiPerson manager = KpiPerson();

  /// Set by the first test, once the employee has submitted.
  int? cardId;

  void test(
    String name,
    KpiPerson person,
    Future<void> Function(E2eApp app, int id) body,
  ) {
    testWidgets(name, (WidgetTester tester) async {
      final bool isFirst = identical(person, employee) && person.code == null;
      if (!isFirst && cardId == null) {
        fail('Not run: the first test submitted nothing. Run the whole file.');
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
}

/// One of the two people, and the session they left on the phone.
class KpiPerson {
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

/// Fills in the three KPIs that `prepare` plans; [tasks] of 100 were done.
Future<void> enterResults(
  E2eApp app,
  Json card, {
  required String tasks,
}) async {
  final int output = itemOf(card, 'OUTPUT-TASKS');
  await typeResult(app, 'the tasks', 'kpi-actual-$output', tasks);
  await addEvidence(app, output);
  await chooseResult(
    app,
    'four of five',
    'kpi-choice-${itemOf(card, 'CUSTOMER-RATING')}-4',
  );
  await chooseResult(
    app,
    'done',
    'kpi-choice-${itemOf(card, 'TRAINING-DONE')}-1',
  );
}

Future<void> submitResults(E2eApp app) async {
  await app.tapText('Submit');
  await app.waitFor('the question', find.text('Submit your results?'));
  await app.tap('the confirmation', inDialog('Submit'));
}

/// The button: the title of the dialog reads the same.
Future<void> confirmStep(E2eApp app, String label) => app.tap(
  'the confirmation',
  find.descendant(
    of: find.byType(AlertDialog),
    matching: find.widgetWithText(AppButton, label),
  ),
);

Future<void> typeRemark(E2eApp app, String text) => app.typeAt(
  'the remarks',
  find.byKey(const ValueKey<String>('decision-remarks')),
  text,
);

Future<Object?> scorecardStatus(E2eApp app, int id) async =>
    asJson((await scorecardDetail(app, id))['scorecard'])['status'];

Future<Json> reviewOf(E2eApp app, int id) =>
    app.getObject(ApiEndpoints.teamReview(id));

/// Sends a review step past the screen, with the current version of the card.
Future<int> sendStep(
  E2eApp app,
  int id,
  String step, [
  Json more = const <String, dynamic>{},
]) async =>
    app.send('POST', ApiEndpoints.teamReviewStep(id, step), <String, dynamic>{
      'rowVersion': (await reviewOf(app, id))['rowVersion'],
      ...more,
    });

Future<bool> isWaitingForReview(E2eApp app, int id) async =>
    (await app.getAll(ApiEndpoints.teamReviews)).any((Json c) => idOf(c) == id);

/// Opens the scorecard from the Services page, and only a test one.
Future<void> openReview(E2eApp app, int id) async {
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
