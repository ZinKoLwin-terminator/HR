import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/l10n/strings_my.dart';
import 'package:hr_employee_app/core/validators/validators.dart';
import 'package:hr_employee_app/features/leave/data/models/leave_enum_mappers.dart';
import 'package:hr_employee_app/features/leave/domain/entities/leave_status.dart';

/// The text literals handed to `context.tr(...)` in [source], with the parts
/// of a text split over lines joined.
Iterable<String> translatedTexts(String source) sync* {
  const String one = r"""(?:'[^']*'|"[^"]*")""";
  final RegExp literal = RegExp('$one(?:\\s+$one)*');
  final RegExp part = RegExp(one);
  for (final Match call in 'context.tr('.allMatches(source)) {
    int end = call.end;
    for (int depth = 1; depth > 0; end++) {
      depth += switch (source[end]) {
        '(' => 1,
        ')' => -1,
        _ => 0,
      };
    }
    // The values for the placeholders are no texts of their own.
    final String text = source
        .substring(call.end, end - 1)
        .split('<Object>')[0];
    for (final Match m in literal.allMatches(text)) {
      yield part
          .allMatches(m[0]!)
          .map((Match p) => p[0]!.substring(1, p[0]!.length - 1))
          .join();
    }
  }
}

void main() {
  test('every text of the leave screens has a Burmese translation', () {
    final List<File> files = Directory('lib/features/leave/presentation')
        .listSync(recursive: true)
        .whereType<File>()
        .where((File f) => f.path.endsWith('.dart'))
        .toList();
    final Set<String> texts = <String>{
      for (final File f in files) ...translatedTexts(f.readAsStringSync()),
    };

    expect(texts.length, greaterThan(100));
    expect(texts.where((String t) => !stringsMy.containsKey(t)), isEmpty);
  });

  test('so do the labels and the messages of the form', () {
    final DateTime day = DateTime(2027);
    final List<String?> texts = <String?>[
      for (final LeaveStatus s in LeaveStatus.values) s.label,
      for (final LeaveDayPortion p in LeaveDayPortion.values) p.label,
      Validators.leaveReason(''),
      Validators.leaveReason('short'),
      Validators.leaveReason('x' * 1000),
      Validators.phone('x', isRequired: false),
      Validators.leaveDateRange(startDate: null, endDate: null),
      Validators.leaveDateRange(startDate: day, endDate: null),
      Validators.leaveDateRange(startDate: day, endDate: DateTime(2026)),
    ];

    expect(texts, isNot(contains(null)));
    expect(texts.where((String? t) => !stringsMy.containsKey(t)), isEmpty);
  });
}
