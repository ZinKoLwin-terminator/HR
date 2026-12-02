import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';

/// A preview of what a result scores, before the server scores it.
///
/// Repeats calculation version 1 of the API's `KpiCalculator`, as the web's
/// `kpi-calculation.ts` does, and is held to the same golden cases
/// (`docs/test-data/kpi-calculation-cases.json`). It is never official: the
/// server's figures replace it on save. Exact fractions, one rounding at the
/// end (2 decimals, midpoint away from zero).
abstract final class KpiCalculator {
  static const int _safetyCeilingPct = 1000;
  static const int _maxAchievementLimit = 500;

  /// The achievement in percent, or null when the rule or the result is not
  /// valid.
  static double? achievement(KpiRule rule, num actual) {
    if (!_isValid(rule)) {
      return null;
    }
    _Fraction? raw = _raw(rule, actual);
    if (raw == null) {
      return null;
    }
    if (raw.sign < 0) {
      raw = _Fraction.zero;
    }
    if (rule.maxAchievementPct case final num cap) {
      raw = raw.min(_Fraction.of(cap));
    }
    raw = raw.min(_Fraction.of(_safetyCeilingPct));
    return raw.hundredths.toDouble() / 100;
  }

  /// The points a rounded achievement earns at [weight] percent.
  static double weightedScore(double achievementPct, num weight) {
    final _Fraction a = _Fraction.of(achievementPct);
    final _Fraction w = _Fraction.of(weight);
    return _Fraction(
          a.n * w.n,
          a.d * w.d * BigInt.from(100),
        ).hundredths.toDouble() /
        100;
  }

  static bool _isValid(KpiRule r) {
    final bool rating = r.scoringMethod == 'Rating Based';
    final bool range = r.scoringMethod == 'Range Based';
    final bool boolean = r.scoringMethod == 'Boolean';
    final num? cap = r.maxAchievementPct;
    final num? min = r.rangeMin;
    final num? max = r.rangeMax;
    final num? top = r.maxRating;

    if (rating != (r.measurementType == 'Rating') ||
        boolean != (r.measurementType == 'Boolean') ||
        range != (r.direction == 'Range Based')) {
      return false;
    }
    if (rating ? (top == null || top <= 0) : top != null) {
      return false;
    }
    if (range
        ? (min == null || min <= 0 || max == null || max <= min)
        : (min != null || max != null)) {
      return false;
    }
    if (cap == null) {
      if (r.scoringMethod == 'Capped Percentage' ||
          r.direction == 'Lower Is Better') {
        return false;
      }
    } else if (r.scoringMethod == 'Direct Percentage' ||
        cap < 1 ||
        cap > _maxAchievementLimit) {
      return false;
    }
    return r.target > 0 ||
        (r.target == 0 &&
            r.direction != 'Higher Is Better' &&
            r.direction != 'Exact Target');
  }

  static _Fraction? _raw(KpiRule r, num value) {
    final _Fraction actual = _Fraction.of(value);
    switch (r.scoringMethod) {
      case 'Boolean':
        return value == 0 || value == 1
            ? _Fraction.of(value == 1 ? 100 : 0)
            : null;
      case 'Rating Based':
        return value < 0 || value > r.maxRating!
            ? null
            : actual.percentOf(_Fraction.of(r.maxRating!));
      case 'Range Based':
        final _Fraction min = _Fraction.of(r.rangeMin!);
        final _Fraction max = _Fraction.of(r.rangeMax!);
        if (actual.compareTo(min) < 0) {
          return actual.sign <= 0 ? _Fraction.zero : actual.percentOf(min);
        }
        return actual.compareTo(max) <= 0
            ? _Fraction.of(100)
            : max.percentOf(actual);
    }

    final _Fraction target = _Fraction.of(r.target);
    switch (r.direction) {
      case 'Higher Is Better':
        return actual.sign <= 0 ? _Fraction.zero : actual.percentOf(target);
      case 'Lower Is Better':
        if (actual.sign < 0) {
          return null;
        }
        if (target.sign == 0) {
          return actual.sign == 0 ? _Fraction.of(100) : _Fraction.zero;
        }
        // A zero result is perfect: it scores the cap, which is required.
        return actual.sign == 0
            ? _Fraction.of(r.maxAchievementPct!)
            : target.percentOf(actual);
      case 'Exact Target':
        return _Fraction.of(100)
            .minus(actual.minus(target).abs().percentOf(target));
    }
    return null;
  }
}

/// An exact value `n / d` with `d > 0`.
class _Fraction {
  const _Fraction(this.n, this.d);

  /// Through the shortest decimal text, so 0.1 is exactly one tenth.
  factory _Fraction.of(num value) {
    final RegExpMatch match = RegExp(
      r'^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$',
      caseSensitive: false,
    ).firstMatch(value.toString())!;
    final String fraction = match.group(3) ?? '';
    BigInt digits = BigInt.parse('${match.group(2)}$fraction');
    if (match.group(1) == '-') {
      digits = -digits;
    }
    final int power = int.parse(match.group(4) ?? '0') - fraction.length;
    return power >= 0
        ? _Fraction(digits * BigInt.from(10).pow(power), BigInt.one)
        : _Fraction(digits, BigInt.from(10).pow(-power));
  }

  static final _Fraction zero = _Fraction(BigInt.zero, BigInt.one);

  final BigInt n;
  final BigInt d;

  int get sign => n.sign;

  int compareTo(_Fraction other) => (n * other.d).compareTo(other.n * d);

  _Fraction min(_Fraction other) => compareTo(other) <= 0 ? this : other;

  _Fraction abs() => _Fraction(n.abs(), d);

  _Fraction minus(_Fraction other) =>
      _Fraction(n * other.d - other.n * d, d * other.d);

  /// this / [whole] x 100, for a positive [whole].
  _Fraction percentOf(_Fraction whole) =>
      _Fraction(n * whole.d * BigInt.from(100), d * whole.n);

  /// Rounded to 2 decimals, a midpoint away from zero, in hundredths.
  BigInt get hundredths {
    final BigInt rounded = (n.abs() * BigInt.from(200) + d) ~/ (BigInt.two * d);
    return n.isNegative ? -rounded : rounded;
  }
}
