import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/features/performance/domain/kpi_calculator.dart';
import 'package:intl/intl.dart';

/// How a result is entered.
enum ResultKind { boolean, rating, number }

/// What one KPI scores with a result.
class ItemScore {
  const ItemScore({
    required this.achievementPct,
    required this.points,
    required this.isPreview,
  });

  final double achievementPct;
  final double points;

  /// Worked out here from what is typed, not the server's figure.
  final bool isPreview;
}

/// Results entered so far, and what they earn.
class ScorecardProgress {
  const ScorecardProgress({
    required this.total,
    required this.entered,
    required this.points,
    required this.isPreview,
  });

  final int total;
  final int entered;
  final double points;
  final bool isPreview;

  int get left => total - entered;

  bool get isComplete => total > 0 && left == 0;
}

/// The wording and arithmetic of the scorecard screens, mirroring the web's
/// My KPIs. UX only: the server decides what is accepted and what it scores.
abstract final class ScorecardRules {
  static const int commentMaxLength = 1000;
  static const int maxFilesPerKpi = 5;
  static const int maxFileBytes = 10 * 1024 * 1024;
  static const List<String> fileExtensions = <String>[
    'pdf',
    'png',
    'jpg',
    'jpeg',
    'docx',
    'xlsx',
  ];

  static final NumberFormat _number = NumberFormat('#,##0.####', 'en_US');
  static final RegExp _result = RegExp(r'^-?\d{1,14}(\.\d{1,4})?$');

  static String number(num value) => _number.format(value);

  static String score(double value) => value.toStringAsFixed(2);

  /// `95%`, `50,000 MMK`, `24 hours`.
  static String withUnit(num value, String? unit) {
    final String u = unit?.trim() ?? '';
    if (u.isEmpty) {
      return number(value);
    }
    return u == '%' ? '${number(value)}%' : '${number(value)} $u';
  }

  static ResultKind kindOf(ScorecardItem item) =>
      switch (item.rule.measurementType) {
        'Boolean' => ResultKind.boolean,
        'Rating' => ResultKind.rating,
        _ => ResultKind.number,
      };

  /// The rating buttons, 0 to the top; null when the scale is not small whole
  /// numbers (a number field is used then).
  static List<int>? ratingSteps(ScorecardItem item) {
    final num max = item.rule.maxRating ?? 5;
    if (max != max.roundToDouble() || max < 1 || max > 10) {
      return null;
    }
    return List<int>.generate(max.toInt() + 1, (int i) => i);
  }

  static String targetText(ScorecardItem item) =>
      switch (item.rule.scoringMethod) {
        'Boolean' => 'Done',
        'Range Based' =>
          '${number(item.rule.rangeMin ?? 0)}–'
              '${withUnit(item.rule.rangeMax ?? 0, item.unit)}',
        _ => withUnit(item.rule.target, item.unit),
      };

  static String? actualText(ScorecardItem item) {
    final num? actual = item.actualValue;
    if (actual == null) {
      return null;
    }
    return kindOf(item) == ResultKind.boolean
        ? (actual >= 1 ? 'Done' : 'Not done')
        : withUnit(actual, item.unit);
  }

  /// How the KPI is scored, in plain words.
  static String plainRule(ScorecardItem item) {
    final KpiRule r = item.rule;
    final String upTo = r.maxAchievementPct == null
        ? ''
        : ', up to ${number(r.maxAchievementPct!)}%';
    switch (r.scoringMethod) {
      case 'Rating Based':
        final String max = number(r.maxRating ?? 5);
        return 'Enter a rating from 0 to $max. $max scores 100%.';
      case 'Boolean':
        return 'Done scores 100%; not done scores 0%.';
      case 'Range Based':
        return '${targetText(item)} scores 100%; more or less scores less.';
    }
    return switch (r.direction) {
      'Lower Is Better' =>
        'Lower is better. Hitting the target scores 100%$upTo.',
      'Exact Target' =>
        'Closest to the target is best. Hitting it exactly scores 100%$upTo.',
      _ => 'Higher is better. Hitting the target scores 100%$upTo.',
    };
  }

  /// A typed result as a number, or null when blank or not a number. Thousands
  /// separators and Myanmar digits are accepted.
  static num? parse(String text) {
    final String clean = _clean(text);
    return _result.hasMatch(clean) ? num.parse(clean) : null;
  }

  /// What is wrong with a typed result, or null. Blank is not an error in a
  /// draft.
  static String? resultError(ScorecardItem item, String text) {
    if (_clean(text).isEmpty) {
      return null;
    }
    final num? value = parse(text);
    if (value == null) {
      return 'Enter a number with at most 4 decimals.';
    }
    switch (kindOf(item)) {
      case ResultKind.rating:
        final num max = item.rule.maxRating ?? 5;
        return value < 0 || value > max
            ? 'Enter a rating from 0 to ${number(max)}.'
            : null;
      case ResultKind.number:
        return value < 0 && item.rule.direction == 'Lower Is Better'
            ? 'Must be at least 0.'
            : null;
      case ResultKind.boolean:
        return null;
    }
  }

  /// The server's figures while the shown result is the saved one, else a
  /// preview; null without a valid result.
  static ItemScore? itemScore(ScorecardItem item, num? value) {
    if (value == null) {
      return null;
    }
    final double? saved = item.achievementPct;
    final double? points = item.weightedScore;
    if (value == item.actualValue && saved != null && points != null) {
      return ItemScore(achievementPct: saved, points: points, isPreview: false);
    }
    final double? pct = KpiCalculator.achievement(item.rule, value);
    return pct == null
        ? null
        : ItemScore(
            achievementPct: pct,
            points: KpiCalculator.weightedScore(pct, item.weight),
            isPreview: true,
          );
  }

  static ScorecardProgress progress(
    List<ScorecardItem> items,
    num? Function(ScorecardItem item) valueOf,
  ) {
    int entered = 0;
    int hundredths = 0;
    bool preview = false;
    for (final ScorecardItem item in items) {
      final num? value = valueOf(item);
      if (value == null) {
        continue;
      }
      entered++;
      final ItemScore? score = itemScore(item, value);
      if (score != null) {
        hundredths += (score.points * 100).round();
        preview = preview || score.isPreview;
      }
    }
    return ScorecardProgress(
      total: items.length,
      entered: entered,
      points: hundredths / 100,
      isPreview: preview,
    );
  }

  /// `14 Jan 2027 · 3 days left`, `· today`, `· 2 days late`; just the date
  /// once submitted.
  static String dueText(
    DateTime? due, {
    required DateTime today,
    bool isOpen = true,
  }) {
    if (due == null) {
      return 'No due date';
    }
    final String date = DateFormat('d MMM yyyy').format(due);
    if (!isOpen) {
      return date;
    }
    // Whole calendar days, whatever the clocks do in between.
    final int days = DateTime.utc(
      due.year,
      due.month,
      due.day,
    ).difference(DateTime.utc(today.year, today.month, today.day)).inDays;
    if (days == 0) {
      return '$date · today';
    }
    final String unit = days.abs() == 1 ? 'day' : 'days';
    return days > 0
        ? '$date · $days $unit left'
        : '$date · ${-days} $unit late';
  }

  static bool isLate(ScorecardSummary s) =>
      s.submittedOn != null &&
      s.submissionDueDate != null &&
      s.submittedOn!.isAfter(s.submissionDueDate!);

  /// What the employee is told above the KPIs, or null.
  static String? banner(Scorecard card, int left) {
    final String reviewer = card.summary.reviewer;
    if (card.canEdit) {
      return left > 0
          ? '$left left. Enter a result for every KPI, add evidence if you '
                'have it, then submit.'
          : 'Ready to submit. $reviewer will see your results, comments and '
                'evidence.';
    }
    return switch (card.status) {
      ScorecardStatus.draft || ScorecardStatus.returned =>
        card.periodStatus == 'Active'
            ? 'Your role cannot enter results.'
            : 'The period is ${card.periodStatus.toLowerCase()}: results can '
                  'no longer be entered or submitted.',
      ScorecardStatus.submitted ||
      ScorecardStatus.resubmitted ||
      ScorecardStatus.underReview =>
        '$reviewer is reviewing your results. They are locked unless returned '
            'to you.',
      ScorecardStatus.approved =>
        'Approved. Your results now wait for the HR final review.',
      ScorecardStatus.finalized => 'Final. The review is complete.',
      ScorecardStatus.rejected => 'Rejected. This scorecard is final.',
      ScorecardStatus.unknown => null,
    };
  }

  static final RegExp _itemKey = RegExp(
    r'^items\[(\d+)\]\.(\w+)$',
    caseSensitive: false,
  );

  /// Splits the server's `items[i].field` errors by KPI. The form always sends
  /// every KPI in the scorecard's order, so `i` is the position in [items].
  static Map<int, String> itemErrors(
    Map<String, List<String>> fieldErrors,
    List<ScorecardItem> items,
  ) {
    final Map<int, String> result = <int, String>{};
    fieldErrors.forEach((String key, List<String> messages) {
      final RegExpMatch? match = _itemKey.firstMatch(key);
      final int? index = match == null ? null : int.parse(match.group(1)!);
      if (index != null && index < items.length && messages.isNotEmpty) {
        result.putIfAbsent(items[index].id, () => messages.first);
      }
    });
    return result;
  }

  static String _clean(String text) => String.fromCharCodes(
    text
        .replaceAll(RegExp(r'[,\s]'), '')
        .runes
        // Myanmar digits U+1040 to U+1049.
        .map((int r) => r >= 0x1040 && r <= 0x1049 ? r - 0x1040 + 0x30 : r),
  );
}
