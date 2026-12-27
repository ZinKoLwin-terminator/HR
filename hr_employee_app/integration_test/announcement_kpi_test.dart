import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/features/announcements/presentation/announcement_detail_screen.dart';
import 'package:hr_employee_app/features/announcements/presentation/announcements_screen.dart';
import 'package:hr_employee_app/features/performance/domain/scorecard_rules.dart';
import 'package:material_ui/material_ui.dart';

import 'support/e2e_app.dart';
import 'support/one_pdf.dart';
import 'support/scorecards.dart';
import 'support/team_requests.dart' show inDialog;

/// Announcements and KPI results, on the emulator against the local `HR`
/// database. **Writes**: reads and confirms announcements, enters and submits
/// a scorecard. Back up the database, then run with
/// `--dart-define=HRMS_E2E_ALLOW_WRITES=1`.
///
/// HR makes the data first with `ui/e2e-api/mobile-data.flow.spec.ts`, for the
/// employee signed in here ("End-to-end tests on the emulator" in
/// `README.md`). Only records named `TST-MOB` are touched. A test without its
/// data is reported as skipped with the reason, never as passed.
void main() {
  prepareBinding();

  void journey(String name, Future<void> Function(E2eApp app) body) {
    testWidgets(name, (WidgetTester tester) async {
      final E2eApp app = await E2eApp.open(
        tester,
        allowWrites: true,
        filePicker: const OnePdf(),
      );
      await body(app);
      await app.close();
    }, timeout: const Timeout(Duration(minutes: 12)));
  }

  journey('MOB-AN-01 an announcement is read and confirmed', (app) async {
    final Json? row = await _unread(app, needsAck: true);
    if (row == null) {
      markTestSkipped('No unread TST-MOB announcement asks for confirmation.');
      return;
    }
    final int id = idOf(row);
    final int before = await _unreadCount(app);

    await _openAnnouncements(app);
    final Finder tile = _tile(id);
    await app.reveal('the announcement', tile);
    await app.shows('the title', '${row['title']}', within: tile);
    await app.shows('the request to confirm', 'Please confirm', within: tile);
    await app.tap('the announcement', tile);

    // The page records the reading before it shows the text.
    await app.waitFor(
      'the page',
      find.descendant(
        of: find.byType(AnnouncementDetailScreen),
        matching: find.text('${row['summary']}'),
      ),
    );
    final Json detail = await app.getObject(ApiEndpoints.announcement(id));
    await app.waitFor(
      'the cover picture',
      find.byWidgetPredicate(
        (Widget w) => w is Image && w.image is MemoryImage,
      ),
    );
    await app.shows('the title', '${detail['title']}');
    await app.shows('the summary', '${detail['summary']}');
    await app.shows('the text', '${detail['body']}');
    expect('${detail['body']}', contains('\n'));
    final List<Json> files = asRows(detail['files']);
    final Json cover = files.singleWhere((Json f) => f['isCover'] == true);
    expect(find.text('${cover['fileName']}'), findsNothing);
    final Json file = files.singleWhere((Json f) => f['isCover'] != true);
    await app.shows('the attached file', '${file['fileName']}');
    // Opening it leaves the app for a PDF reader: the file is asked for only.
    expect(
      await app.send('GET', ApiEndpoints.announcementFile(idOf(file))),
      200,
    );

    // Opening it was the reading; confirming is a step of its own.
    expect(detail['readAt'], isNotNull);
    expect(detail['acknowledgedAt'], isNull);
    expect(await _unreadCount(app), before - 1);

    await app.reveal('the button', find.text('I have read it'));
    await app.tapText('I have read it');
    await app.waitForMessage('Thank you. Your confirmation was recorded.');
    await app.waitFor('the date', find.textContaining('You confirmed it on'));
    expect(find.text('I have read it'), findsNothing);
    final Json confirmed = await app.getObject(ApiEndpoints.announcement(id));
    expect(confirmed['acknowledgedAt'], isNotNull);
    expect(confirmed['readAt'], detail['readAt']);

    await app.goHome();
    await _openAnnouncements(app);
    await app.reveal('the announcement', tile);
    expect(
      find.descendant(of: tile, matching: find.text('Please confirm')),
      findsNothing,
    );
  });

  journey('MOB-AN-02 an announcement that is only read', (app) async {
    final Json? row = await _unread(app, needsAck: false);
    if (row == null) {
      markTestSkipped('No unread TST-MOB announcement without confirmation.');
      return;
    }
    final int id = idOf(row);
    final int before = await _unreadCount(app);

    await _openAnnouncements(app);
    await app.reveal('the announcement', _tile(id));
    await app.tap('the announcement', _tile(id));
    final Json detail = await app.getObject(ApiEndpoints.announcement(id));
    await app.waitFor('the text', find.text('${detail['body']}'));
    await app.settle();
    expect(find.text('I have read it'), findsNothing);
    expect(await _unreadCount(app), before - 1);
    expect((await _mine(app, onlyUnread: true)).map(idOf), isNot(contains(id)));

    // Reading twice changes nothing; what is not for the employee is unknown.
    expect(await app.send('POST', ApiEndpoints.announcementRead(id)), 204);
    expect(await _unreadCount(app), before - 1);
    const int unknown = 2147483647;
    expect(await app.send('GET', ApiEndpoints.announcement(unknown)), 404);
    expect(
      await app.send('POST', ApiEndpoints.announcementAcknowledge(unknown)),
      404,
    );
  });

  journey('MOB-KP-01 results and evidence are saved as a draft', (app) async {
    final Json? card = await testScorecard(app, 'Draft');
    if (card == null) {
      markTestSkipped('No TST-MOB scorecard waits for results.');
      return;
    }
    final int id = idOf(card);
    final Json before = await scorecardDetail(app, id);
    expect(before['canEdit'], isTrue, reason: 'The role needs kpi:Create.');
    final Json opened = asJson(before['scorecard']);
    final int tasks = itemOf(opened, 'OUTPUT-TASKS');
    final int rating = itemOf(opened, 'CUSTOMER-RATING');
    final int training = itemOf(opened, 'TRAINING-DONE');

    await openScorecard(app, card);
    // A result that is no number is refused before anything is sent.
    await typeResult(app, 'the tasks', 'kpi-actual-$tasks', 'many');
    await app.waitFor(
      'the refusal',
      find.text('Enter a number with at most 4 decimals.'),
    );
    await app.tapText('Save draft');
    expect(
      asJson((await scorecardDetail(app, id))['scorecard'])['rowVersion'],
      opened['rowVersion'],
      reason: 'A wrong result was sent.',
    );

    await typeResult(app, 'the tasks', 'kpi-actual-$tasks', '90');
    await app.reveal('the points', find.textContaining('Points 36.00 / 40'));
    await typeResult(
      app,
      'the comment',
      'kpi-comment-$tasks',
      'TST-MOB comment',
    );

    // Evidence keeps what is typed and not saved yet.
    await addEvidence(app, tasks);
    await app.tap('remove', find.byTooltip('Remove ${OnePdf.name}'));
    await app.waitFor('the question', find.text('Remove this file?'));
    await app.tap('the confirmation', inDialog('Remove'));
    await app.waitUntil(
      'the file to go',
      () => find.byTooltip('Remove ${OnePdf.name}').evaluate().isEmpty,
    );
    await addEvidence(app, tasks);

    await chooseResult(app, 'four of five', 'kpi-choice-$rating-4');
    await app.reveal('the points', find.textContaining('Points 28.00 / 35'));
    // One result is missing: the button does nothing.
    await app.tapText('Submit');
    expect(find.text('Submit your results?'), findsNothing);

    await chooseResult(app, 'done', 'kpi-choice-$training-1');
    await app.reveal('the points', find.textContaining('Points 25.00 / 25'));
    await quiet(app);
    await app.tapText('Save draft');
    await app.waitForMessage('Draft saved. Nothing is submitted yet.');

    final Json saved = asJson((await scorecardDetail(app, id))['scorecard']);
    expect(saved['status'], 'Draft');
    expect(actualsOf(saved), <String, num>{
      'OUTPUT-TASKS': 90,
      'CUSTOMER-RATING': 4,
      'TRAINING-DONE': 1,
    });
    final Json first = asRows(saved['items'])
        .singleWhere((Json i) => idOf(i) == tasks);
    expect(first['employeeComment'], 'TST-MOB comment');
    expect(asRows(first['attachments']), hasLength(1));

    // Opened again, the saved results are there and make 89 points.
    await app.goHome();
    await openScorecard(app, card);
    await app.shows('the results entered', '3 of 3');
    await app.shows('the points so far', '89.00');

    // An old version of the scorecard is refused.
    expect(
      await app.send(
        'PUT',
        ApiEndpoints.scorecardResults(id),
        <String, dynamic>{
          'rowVersion': opened['rowVersion'],
          'items': <Json>[],
        },
      ),
      409,
    );
  });

  journey('MOB-KP-02 the scorecard is submitted and locked', (app) async {
    final Json? card = await testScorecard(app, 'Draft');
    if (card == null ||
        actualsOf(asJson((await scorecardDetail(app, idOf(card)))['scorecard']))
                .length !=
            3) {
      markTestSkipped('No TST-MOB scorecard with every result (MOB-KP-01).');
      return;
    }
    final int id = idOf(card);

    await openScorecard(app, card);
    await app.tapText('Submit');
    await app.waitFor('the question', find.text('Submit your results?'));
    await app.waitFor(
      'the results and files it names',
      find.textContaining('3 results and 1 evidence file go to'),
    );
    await app.tap('the confirmation', inDialog('Submit'));
    await app.waitForMessage('Submitted for review. Score 89.00.');
    await app.waitUntil(
      'the buttons to go',
      () => find.text('Save draft').evaluate().isEmpty,
    );
    await app.shows('the official score', '89.00');

    final Json after = await scorecardDetail(app, id);
    final Json sent = asJson(after['scorecard']);
    expect(after['canEdit'], isFalse);
    expect(sent['status'], 'Submitted');
    expect(sent['overallScore'], 89);

    // Nothing can be changed any more, also not past the app.
    final Json version = <String, dynamic>{'rowVersion': sent['rowVersion']};
    final Json file = asRows(sent['items'])
        .expand((Json i) => asRows(i['attachments']))
        .single;
    expect(
      await app.send(
        'PUT',
        ApiEndpoints.scorecardResults(id),
        <String, dynamic>{...version, 'items': <Json>[]},
      ),
      409,
    );
    expect(
      await app.send('POST', ApiEndpoints.submitScorecard(id), version),
      409,
    );
    expect(
      await app.send('DELETE', ApiEndpoints.kpiAttachment(idOf(file)), version),
      409,
    );
    expect(await app.send('GET', ApiEndpoints.kpiAttachment(idOf(file))), 200);
  });

  journey('MOB-KP-03 the final result and the feedback', (app) async {
    final Json? card = await testScorecard(app, 'Finalized');
    if (card == null) {
      markTestSkipped('No TST-MOB scorecard is final yet: HR finishes it.');
      return;
    }
    final Json detail = asJson(
      (await scorecardDetail(app, idOf(card)))['scorecard'],
    );
    await openScorecard(app, card);
    await app.shows('the heading of the score', 'Overall score · final');
    await app.shows(
      'the score',
      ScorecardRules.score((detail['overallScore'] as num).toDouble()),
    );
    expect(find.text('Save draft'), findsNothing);
    await app.reveal('the feedback', find.text('Review feedback'));
    await app.shows("the manager's comment", '${detail['managerComment']}');
    await app.shows(
      "the manager's rating",
      ScorecardRules.number(detail['managerRating'] as num),
    );
  });
}

// --- Announcements ---------------------------------------------------------

Future<List<Json>> _mine(E2eApp app, {bool onlyUnread = false}) => app.getAll(
  ApiEndpoints.announcements,
  <String, dynamic>{'onlyUnread': onlyUnread},
);

Future<Json?> _unread(E2eApp app, {required bool needsAck}) async =>
    (await _mine(app, onlyUnread: true))
        .where(
          (Json a) =>
              '${a['title']}'.startsWith('TST-MOB ') &&
              a['requiresAck'] == needsAck,
        )
        .firstOrNull;

Future<int> _unreadCount(E2eApp app) async =>
    ((await app.getObject(
              '${ApiEndpoints.announcements}/unread-count',
            ))['count']
            as num)
        .toInt();

Future<void> _openAnnouncements(E2eApp app) async {
  await app.openService('Announcements');
  await app.waitFor(
    'the list of announcements',
    find.descendant(
      of: find.byType(AnnouncementsScreen),
      matching: find.byType(AnnouncementTile),
    ),
  );
}

/// In the list, not on the dashboard, which shows the newest ones too.
Finder _tile(int id) => find.descendant(
  of: find.byType(AnnouncementsScreen),
  matching: find.byWidgetPredicate(
    (Widget w) => w is AnnouncementTile && w.announcement.id == id,
  ),
);
