import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'e2e_app.dart';

/// Fills in the leave form for one whole day, from the dashboard.
Future<void> fillLeaveForm(
  E2eApp app, {
  required Json type,
  required DateTime day,
  required String reason,
}) async {
  await app.goHome();
  await app.tapText('Apply leave');
  await app.tapText('Select a leave type');
  await app.tap('casual leave', find.text('${type['name']}'));
  await app.pickDate('the start date', find.text('Select date'), day);
  await app.typeAt(
    'the reason',
    find.byWidgetPredicate(
      (Widget w) =>
          w is TextField &&
          w.decoration?.hintText ==
              'Give your manager enough context to decide.',
    ),
    reason,
  );
}

/// Fills in and sends the leave form for one whole day, from the dashboard.
Future<void> applyForLeave(
  E2eApp app, {
  required Json type,
  required DateTime day,
  required String reason,
}) async {
  await fillLeaveForm(app, type: type, day: day, reason: reason);
  await app.tapText('Submit request');
}

final Finder _reason = find.byKey(const ValueKey<String>('request-reason'));

/// Fills in and sends the form of a correction or overtime, from its list.
/// [from] and [to] are the labels of the time fields and what to choose; a
/// correction needs only one of them.
Future<void> fillWorkRequest(
  E2eApp app, {
  required DateTime day,
  required String reason,
  (String, TimeOfDay)? from,
  (String, TimeOfDay)? to,
}) async {
  await app.tap('the new request button', find.byType(FloatingActionButton));
  await app.waitFor('the form', _reason);
  await app.pickDate('the date', find.text('Date'), day);
  for (final (String, TimeOfDay)? time in <(String, TimeOfDay)?>[from, to]) {
    if (time case (final String label, final TimeOfDay value)) {
      await app.pickTime(label, find.text(label), value);
    }
  }
  await app.typeAt('the reason', _reason, reason);
  await app.tapText('Submit');
}
