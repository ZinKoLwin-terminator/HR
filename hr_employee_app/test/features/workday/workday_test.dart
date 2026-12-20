import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/l10n/strings_my.dart';
import 'package:hr_employee_app/features/workday/data/workday_repository_impl.dart';
import 'package:hr_employee_app/features/workday/domain/workday.dart';

void main() {
  final DateTime day = DateTime(2026, 6, 10);

  String? problem(
    WorkRequestKind kind, {
    DateTime? date,
    String? from,
    String? to,
    String reason = 'Because',
  }) => workRequestProblem(
    kind,
    date: date,
    from: from,
    to: to,
    reason: reason,
    now: day,
  );

  test('a correction needs a date, one time and a reason', () {
    const WorkRequestKind kind = WorkRequestKind.correction;
    expect(problem(kind, from: '09:00'), 'Choose a date.');
    expect(problem(kind, date: day), 'Choose at least one time.');
    expect(problem(kind, date: day, to: '18:00', reason: ' '), isNotNull);
    expect(problem(kind, date: day, to: '18:00'), isNull);
  });

  test('a correction is only for the current month', () {
    const WorkRequestKind kind = WorkRequestKind.correction;
    final DateTime now = DateTime(2026, 12, 20);
    String? onDay(DateTime date) => workRequestProblem(
      kind,
      date: date,
      from: '09:00',
      to: null,
      reason: 'Because',
      now: now,
    );
    expect(onDay(DateTime(2026, 12, 1)), isNull);
    expect(onDay(DateTime(2026, 12, 20)), isNull);
    expect(onDay(DateTime(2026, 11, 28)), isNotNull);
    expect(onDay(DateTime(2025, 12, 20)), isNotNull);
    // Overtime keeps its own window.
    expect(
      workRequestProblem(
        WorkRequestKind.overtime,
        date: DateTime(2026, 11, 28),
        from: '18:00',
        to: '19:00',
        reason: 'Because',
        now: now,
      ),
      isNull,
    );
  });

  test('overtime needs both times', () {
    const WorkRequestKind kind = WorkRequestKind.overtime;
    expect(problem(kind, date: day, from: '18:00'), 'Choose both times.');
    expect(problem(kind, date: day, from: '18:00', to: '20:00'), isNull);
  });

  test('times go out with seconds and come in without', () {
    expect(
      WorkdayRepositoryImpl.requestBody(
        WorkRequestKind.correction,
        WorkRequestInput(date: day, reason: ' Forgot ', from: '08:55'),
      ),
      <String, dynamic>{
        'date': '2026-06-10',
        'requestedCheckIn': '08:55:00',
        'requestedCheckOut': null,
        'reason': 'Forgot',
      },
    );
    final WorkRequest request = WorkdayRepositoryImpl.requestFromJson(
      WorkRequestKind.overtime,
      <String, dynamic>{
        'id': 3,
        'date': '2026-06-10',
        'startTime': '18:00:00',
        'endTime': '20:30:00',
        'status': 'Pending',
        'reason': 'Close',
      },
    );
    expect(request.from, '18:00');
    expect(request.to, '20:30');
  });

  test('the sample data refuses a second request for a day', () async {
    final MockWorkdayRepository repository = MockWorkdayRepository();
    final WorkRequestInput input = WorkRequestInput(
      date: DateTime(2020, 3, 2),
      reason: 'Test',
      from: '18:00',
      to: '19:00',
    );
    expect(
      (await repository.create(WorkRequestKind.overtime, input)).isSuccess,
      isTrue,
    );
    final Result<void> again = await repository.create(
      WorkRequestKind.overtime,
      input,
    );
    expect(again.failureOrNull, isA<ValidationFailure>());
  });

  test('a text without a translation stays in English', () {
    expect(translate(AppLanguage.myanmar, 'No such text'), 'No such text');
    expect(
      translate(AppLanguage.english, 'Within {0} m of {1}', <Object>[50, 'A']),
      'Within 50 m of A',
    );
  });

  test('every translation keeps the placeholders', () {
    final RegExp placeholder = RegExp(r'\{\d\}');
    List<String?> of(String text) =>
        placeholder.allMatches(text).map((RegExpMatch m) => m[0]).toList()
          ..sort();
    stringsMy.forEach((String english, String myanmar) {
      expect(of(myanmar), of(english), reason: english);
    });
  });
}
