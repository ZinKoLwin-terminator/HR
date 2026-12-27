import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/features/team/domain/team.dart';
import 'package:hr_employee_app/features/team/presentation/team_request_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'e2e_app.dart';

/// Only requests with this mark are ever decided or withdrawn.
bool isTest(Json request) => '${request['reason']}'.startsWith('TST-');

Future<List<Json>> waitingFor(E2eApp app, TeamRequestKind kind) =>
    app.getList(ApiEndpoints.teamRequests(kind.wire));

/// Withdraws what an earlier, broken run left waiting or approved.
Future<void> withdrawOldRequests(E2eApp app) async {
  for (final Json r in await app.getAll(ApiEndpoints.leaveRequests)) {
    if (isTest(r) &&
        const <String>['Pending', 'Approved'].contains(r['status'])) {
      final int status = await app.send(
        'POST',
        ApiEndpoints.cancelLeaveRequest('${r['id']}'),
      );
      debugPrint('E2E: old TST- leave request withdrawn: $status');
    }
  }
}

/// Opens one waiting request from the Services page, as a manager does, and
/// makes sure it is the right one before anything is decided.
Future<Json> openTeamRequest(
  E2eApp app,
  TeamRequestKind kind,
  Object? id,
) async {
  final Json row = (await waitingFor(
    app,
    kind,
  )).firstWhere((Json r) => '${r['id']}' == '$id');
  if (!isTest(row)) {
    fail('Not a test request.');
  }
  await app.goHome();
  await app.openService(switch (kind) {
    TeamRequestKind.leave => 'Leave requests',
    TeamRequestKind.adjustment => 'Attendance corrections',
    TeamRequestKind.overtime => 'Overtime requests',
  });

  final String day = DateFormatter.weekdayDayMonth(
    DateTime.parse('${row['startDate']}'),
  );
  final Finder card = find.byWidgetPredicate((Widget w) => w is AppCard);
  final Finder ofEmployee = find.ancestor(
    of: find.text('${row['employeeName']}'),
    matching: card,
  );
  await app.waitFor('the waiting requests', ofEmployee);
  await app.tap(
    'the request',
    find.descendant(of: ofEmployee, matching: find.textContaining(day)),
  );
  final Finder screen = find.byType(TeamRequestScreen);
  await app.waitFor('the request in full', screen);
  final TeamRequest shown = app.tester
      .widget<TeamRequestScreen>(screen)
      .request;
  if ('${shown.id}' != '$id') {
    fail('Another request opened. Nothing was decided.');
  }
  return row;
}

Finder inDialog(String text) =>
    find.descendant(of: find.byType(AlertDialog), matching: find.text(text));

/// Approves the request that is open.
Future<void> approveOpenRequest(E2eApp app) async {
  await app.tapText('Approve');
  await app.waitFor('the question', find.text('Approve this request?'));
  await app.tap('the confirmation', inDialog('Approve'));
  await app.waitForMessage('Approved.');
}

/// A decided request leaves the list, and cannot be decided again.
Future<void> expectDecided(E2eApp app, TeamRequestKind kind, Json row) async {
  final bool isWaiting = (await waitingFor(
    app,
    kind,
  )).any((Json r) => r['id'] == row['id']);
  expect(isWaiting, isFalse);
  expect(
    await app.send(
      'POST',
      ApiEndpoints.teamDecision(
        kind.wire,
        (row['id'] as num).toInt(),
        'approve',
      ),
      <String, dynamic>{'rowVersion': row['rowVersion']},
    ),
    409,
  );
}
