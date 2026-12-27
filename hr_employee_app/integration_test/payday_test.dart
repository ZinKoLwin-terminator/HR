import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/features/team/domain/team.dart';
import 'package:hr_employee_app/shared/helpers/currency_formatter.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'support/e2e_app.dart';
import 'support/payslip_files.dart';
import 'support/person.dart';
import 'support/request_days.dart';
import 'support/request_forms.dart';
import 'support/team_requests.dart';

/// Overtime from the request to the payslip, and payday, on the emulator
/// against the local `HR` database. **Writes**: back up the database, then run
/// with `--dart-define=HRMS_E2E_ALLOW_WRITES=1`.
///
/// HR's payroll comes between the two halves, so it is three runs ("End-to-end
/// tests on the emulator" in `README.md`):
///
/// 1. `--name "MOB-PD-0[12]"`: the employee asks for overtime, the manager
///    approves it (signing in by hand once).
/// 2. "prepare" of `ui/e2e-api/mobile-payroll.flow.spec.ts`: HR gives a fine,
///    processes the month, and a second person approves it.
/// 3. `--name "MOB-PD-0[345]"`: the employee reads the payslip. Then "finish"
///    makes the month a draft again.
///
/// What stays is the approved overtime, which nobody can delete.
void main() {
  prepareBinding();

  final String run = 'TST-${DateFormat('MMddHHmmss').format(DateTime.now())}';
  final DateTime now = DateTime.now();
  final Person employee = Person();
  final Person manager = Person();
  final PayslipFiles files = PayslipFiles();
  Json? asked;

  void chapter(
    String name,
    Person person,
    Future<void> Function(E2eApp app) body,
  ) {
    testWidgets(name, (WidgetTester tester) async {
      final bool isManager = identical(person, manager);
      if (isManager) {
        if (asked == null) {
          fail('Not run: no overtime was asked for in MOB-PD-01.');
        }
        await manager.takePhone();
      }
      final E2eApp app = await E2eApp.open(
        tester,
        allowWrites: true,
        payslipFiles: files,
        signInPatience: const Duration(minutes: 30),
      );
      final String code =
          '${(await app.getObject(ApiEndpoints.myProfile))['employeeId']}';
      if (isManager && code == employee.code) {
        fail('Sign in as the manager, not as the employee.');
      }
      person.code = code;
      try {
        await body(app);
        await app.close();
      } finally {
        await person.leavePhone(app);
        if (isManager) {
          await employee.takePhone();
        }
      }
    }, timeout: const Timeout(Duration(minutes: 40)));
  }

  // --- Before payday -------------------------------------------------------

  chapter('MOB-PD-01 the employee asks for an evening of overtime', employee, (
    app,
  ) async {
    final DateTime? day = await workedDay(
      app,
      taken: datesOf(await app.getAll(ApiEndpoints.overtime)),
    );
    if (day == null) {
      fail('No worked day of this month is free for overtime.');
    }
    final String reason = '$run stock count';
    await app.openService('Requests');
    await app.tapText('Overtime');
    await app.waitFor('the button', find.text('Request overtime'));
    await fillWorkRequest(
      app,
      day: day,
      from: ('Start time', const TimeOfDay(hour: 20, minute: 0)),
      to: ('End time', const TimeOfDay(hour: 21, minute: 0)),
      reason: reason,
    );
    await app.waitForMessage('Request sent.');
    final Json sent = (await app.getAll(ApiEndpoints.overtime))
        .singleWhere((Json r) => r['reason'] == reason);
    expect((sent['status'], sent['minutes']), ('Pending', 60));
    asked = sent;
  });

  chapter('MOB-PD-02 the manager approves it', manager, (app) async {
    final Json row = await openTeamRequest(
      app,
      TeamRequestKind.overtime,
      asked!['id'],
    );
    await approveOpenRequest(app);
    await expectDecided(app, TeamRequestKind.overtime, row);
  });

  // --- Payday --------------------------------------------------------------

  chapter('MOB-PD-03 payday: the payslip of the month and its PDF', employee, (
    app,
  ) async {
    final Json payslip = await _payslipOfThisMonth(app, now);
    final String net = _money(payslip, payslip['netPay']);
    await app.openService('Payslip');
    await app.waitFor('the latest payslip', find.textContaining('LATEST · '));
    await app.shows(
      'this month as the latest',
      'LATEST · ${DateFormatter.monthYear(now).toUpperCase()}',
    );
    // HR approves some days before the pay date: not "Paid" until then.
    final DateTime payDate = DateTime.parse('${payslip['payDate']}');
    await app.shows(
      'the pay date',
      '${payDate.isAfter(now) ? 'Pay date' : 'Paid'} '
          '${DateFormatter.dayMonthYear(payDate)}',
    );
    expect(find.text(net), findsNothing, reason: 'Pay is hidden at first.');
    await app.tap('Show amounts', find.byTooltip('Show amounts'));
    await app.shows('the net pay', net);

    await app.tapText('View payslip');
    await app.waitFor('the payslip', find.text('Net pay'));
    await app.shows('the net pay in full', net);
    for (final (String part, String total) in <(String, String)>[
      ('earnings', 'grossEarnings'),
      ('deductions', 'totalDeductions'),
    ]) {
      final List<Json> lines = asRows(payslip[part]);
      expect(_sum(lines), closeTo(payslip[total] as num, 0.01), reason: part);
      for (final Json line in lines) {
        await app.shows('a line of the $part', '${line['label']}');
      }
    }
    expect(
      payslip['netPay'] as num,
      closeTo(
        (payslip['grossEarnings'] as num) - (payslip['totalDeductions'] as num),
        0.01,
      ),
    );

    await app.tapText('Download PDF');
    await app.waitUntil('the PDF to open', () => files.opened != null);
    final Uint8List pdf = files.saved[files.opened]!;
    expect(String.fromCharCodes(pdf.take(5)), '%PDF-');
    expect(pdf.length, greaterThan(1000), reason: 'The PDF is empty.');
  });

  chapter('MOB-PD-04 the approved overtime is paid', employee, (app) async {
    final Json payslip = await _payslipOfThisMonth(app, now);
    final String month = DateFormat('yyyy-MM').format(now);
    final List<Json> records = <Json>[
      for (final Json r in await app.getAll(ApiEndpoints.overtime))
        if ('${r['date']}'.startsWith(month)) r,
    ];
    final List<Json> approved = <Json>[
      for (final Json r in records)
        if (r['status'] == 'Approved') r,
    ];
    expect(approved.where(isTest), isNotEmpty, reason: 'Run MOB-PD-01 and 02.');

    // Only what the manager approved: a waiting request earns nothing yet.
    final int minutes = approved.fold(
      0,
      (int sum, Json r) => sum + (r['minutes'] as num).toInt(),
    );
    expect(payslip['overtimeMinutes'], minutes);

    // The default policy: 1.5 times the hourly basic, on 8 hours a working day.
    final Json summary = await app.getObject(
      ApiEndpoints.attendanceSummary,
      <String, dynamic>{'year': now.year, 'month': now.month},
    );
    final num hourly =
        (payslip['basicSalary'] as num) /
        ((summary['totalWorkingDays'] as num) * 8);
    final Json line = asRows(payslip['earnings'])
        .singleWhere((Json l) => l['code'] == 'OT');
    expect(line['amount'] as num, closeTo(hourly * 1.5 * minutes / 60, 0.02));

    await _openPayslip(app);
    await app.shows('the overtime line', '${line['label']}');
    await app.shows('its amount', _money(payslip, line['amount']));
    final int hours = minutes ~/ 60;
    final int rest = minutes % 60;
    await app.shows(
      'the time worked',
      hours == 0
          ? '$rest min'
          : rest == 0
          ? '$hours h'
          : '$hours h $rest min',
    );
  });

  chapter('MOB-PD-05 the fine is taken from the pay', employee, (app) async {
    final Json payslip = await _payslipOfThisMonth(app, now);
    final Json fine = (await app.getAll(ApiEndpoints.fines))
        .singleWhere((Json f) => f['reason'] == _fineReason);
    expect((fine['state'], fine['amount']), ('In payroll', 5000));
    final Json line = asRows(payslip['deductions'])
        .singleWhere((Json l) => l['label'] == fine['typeName']);
    expect(line['amount'], 5000);

    await _openPayslip(app);
    await app.shows('the fine on the payslip', '${line['label']}');
    await app.shows('its amount', '- ${_money(payslip, 5000)}');

    await app.goHome();
    await app.openService('Fines');
    await app.waitFor('the period filter', find.text('This month'));
    await app.reveal('the fine', find.text(_fineReason));
    final Finder card = find.ancestor(
      of: find.text(_fineReason),
      matching: find.byWidgetPredicate((Widget w) => w is AppCard),
    );
    await app.shows('that payroll has it', 'In payroll', within: card);
  });
}

/// What "prepare" writes.
const String _fineReason = 'TST-MOB payday';

/// The payslip in full, once HR's side has approved the month.
Future<Json> _payslipOfThisMonth(E2eApp app, DateTime now) async {
  for (final Json row in await app.getAll(ApiEndpoints.payslips)) {
    if (row['year'] == now.year && row['month'] == now.month) {
      return app.getObject(ApiEndpoints.payslipById('${row['id']}'));
    }
  }
  fail('There is no payslip of this month: run "prepare".');
}

/// Opens the latest payslip with its amounts readable.
Future<void> _openPayslip(E2eApp app) async {
  await app.openService('Payslip');
  await app.tapText('View payslip');
  await app.waitFor('the payslip', find.text('Net pay'));
  await app.tap('Show amounts', find.byTooltip('Show amounts'));
}

num _sum(List<Json> lines) =>
    lines.fold(0, (num sum, Json line) => sum + (line['amount'] as num));

String _money(Json payslip, Object? amount) =>
    CurrencyFormatter.format(amount! as num, '${payslip['currencyCode']}');
