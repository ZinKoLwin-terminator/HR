import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'support/e2e_app.dart';

/// The employee's own fines, on the emulator against the local `HR` database.
/// The app only reads them (MOB-FN-03 also sends changes, to see them refused,
/// so it needs `--dart-define=HRMS_E2E_ALLOW_WRITES=1`): HR's side is made first by
/// `ui/e2e-api/mobile-fines.flow.spec.ts` ("End-to-end tests on the emulator" in
/// `README.md`), for the employee who is signed in here.
void main() {
  prepareBinding();

  final DateTime now = DateTime.now();
  final DateTime lastMonth = DateTime(now.year, now.month - 1, 15);

  void journey(
    String name,
    Future<void> Function(E2eApp app) body, {
    bool allowWrites = false,
  }) {
    testWidgets(name, (WidgetTester tester) async {
      final E2eApp app = await E2eApp.open(tester, allowWrites: allowWrites);
      final List<Json> fines = await app.getAll(ApiEndpoints.fines);
      if (!fines.any(_isTest)) {
        fail('No TST-MOB fine for this employee: run "prepare".');
      }
      if (!fines.every(_isTest)) {
        fail('This employee has other fines too; the sums below would differ.');
      }
      await body(app);
      await app.close();
    }, timeout: const Timeout(Duration(minutes: 12)));
  }

  journey('MOB-FN-01 the fines of this month and what they cost', (app) async {
    // The server leaves out the rejected fine and the one of somebody else.
    final List<Json> fines = await app.getAll(ApiEndpoints.fines);
    expect(
      <String, (Object?, num)>{
        for (final Json f in fines)
          '${f['reason']}': (f['state'], f['amount'] as num),
      },
      <String, (Object?, num)>{
        'TST-MOB pending': ('Pending', 3000),
        'TST-MOB approved': ('Approved', 5000),
        'TST-MOB waived': ('Waived', 2000),
        'TST-MOB last month': ('Approved', 4000),
      },
    );

    await _open(app);
    final String month = DateFormatter.monthYear(now);
    await app.waitFor('the month', find.text(month));
    _cardShows(month, <String>[
      '3 fines',
      // The waived fine costs nothing.
      _money(8000),
      _money(3000),
      _money(5000),
      _money(0),
    ]);
    await _fine(app, 'pending', <String>['Pending', _money(3000)]);
    await _fine(app, 'approved', <String>['Approved', _money(5000)]);
    await _fine(app, 'waived', <String>[
      'Waived',
      _money(2000),
      'TST-MOB first time',
    ]);
    for (final String other in <String>[
      'last month',
      'rejected',
      'somebody else',
    ]) {
      expect(find.text('TST-MOB $other'), findsNothing);
    }
  });

  journey('MOB-FN-02 last month, chosen dates and all months', (app) async {
    await _open(app);
    await _tapChip(app, 'Last month');
    final String month = DateFormatter.monthYear(lastMonth);
    await app.waitFor('the month', find.text(month));
    _cardShows(month, <String>['1 fine', _money(4000), _money(0)]);
    await _fine(app, 'last month', <String>['Approved', _money(4000)]);
    expect(find.text('TST-MOB pending'), findsNothing);

    await _chooseDates(app, lastMonth, lastMonth);
    final String day = DateFormatter.dayMonthYear(lastMonth);
    await _fine(app, 'last month', <String>[day, _money(4000)]);
    // The day after, there is none.
    final DateTime next = lastMonth.add(const Duration(days: 1));
    await _chooseDates(app, next, next);
    await app.shows('that there is none', 'No fines in this period.');

    await _tapChip(app, 'All');
    final Json totals = await app.getObject(ApiEndpoints.fineTotals);
    expect(
      (totals['pending'], totals['toDeduct'], totals['deducted']),
      (3000, 9000, 0),
    );
    await app.waitFor('the totals', find.text('All months'));
    _cardShows('All months', <String>[
      _money(12000),
      _money(3000),
      _money(9000),
      _money(0),
    ]);
    await app.shows('the sum of this month', '3 fines · ${_money(8000)}');
    await app.shows('the sum of last month', '1 fine · ${_money(4000)}');
    await _fine(app, 'last month', <String>['Approved', _money(4000)]);
  });

  journey('MOB-FN-03 an employee can only read, or ask', (app) async {
    final Json fine = (await app.getAll(ApiEndpoints.fines)).first;
    final String path = '${ApiEndpoints.fines}/${fine['id']}';
    for (final (String method, String target) in <(String, String)>[
      ('POST', ApiEndpoints.fines),
      ('PUT', path),
      ('DELETE', path),
      ('POST', '$path/waive'),
    ]) {
      expect(
        await app.send(method, target, <String, dynamic>{'reason': 'TST-'}),
        anyOf(404, 405),
        reason: '$method $target',
      );
    }

    await _open(app);
    await app.tapText('Ask for a correction');
    await app.waitFor('the requests', find.text('Overtime'));
  }, allowWrites: true);
}

bool _isTest(Json fine) => '${fine['typeName']}'.startsWith('TST-MOB ');

String _money(num amount) => 'K ${NumberFormat('#,##0').format(amount)}';

Future<void> _open(E2eApp app) async {
  await app.openService('Fines');
  await app.waitFor('the page', find.text('My fines'));
  await app.waitFor('the period filter', find.text('This month'));
}

/// The chips are in a row that scrolls sideways.
Future<void> _tapChip(E2eApp app, String label) async {
  await app.tester.ensureVisible(find.text(label));
  await app.settle();
  await app.tapText(label);
}

Finder _cardOf(Finder text) => find.ancestor(
  of: text,
  matching: find.byWidgetPredicate((Widget w) => w is AppCard),
);

void _cardShows(String title, List<String> texts) {
  final Finder card = _cardOf(find.text(title));
  for (final String text in texts) {
    expect(
      find.descendant(of: card, matching: find.text(text)),
      findsWidgets,
      reason: '"$text" in the card of "$title"',
    );
  }
}

/// The card of the fine that HR gave with this reason.
Future<void> _fine(E2eApp app, String reason, List<String> texts) async {
  await app.reveal('the fine "$reason"', find.text('TST-MOB $reason'));
  _cardShows('TST-MOB $reason', texts);
}

Future<void> _chooseDates(E2eApp app, DateTime from, DateTime to) async {
  final Finder chip = find.byIcon(Icons.date_range_rounded);
  await app.tester.ensureVisible(chip);
  await app.settle();
  await app.pickDateRange('the custom dates', chip, from, to);
}
