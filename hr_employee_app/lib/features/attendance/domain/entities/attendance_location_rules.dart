import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_policy.dart';

/// A place the employee may check in at. The server does not send where it is:
/// the app only names it, and never decides whether the employee is there.
class AttendanceSite {
  const AttendanceSite({required this.name, required this.radiusMeters});

  final String name;
  final int radiusMeters;
}

/// A place the employee picks for today's check-in: a branch (their own or
/// one they are allowed to check in at today) or "any place". The server lists
/// them and judges the choice; the app never decides what is allowed.
class AttendancePlace {
  const AttendancePlace({
    this.branchId,
    required this.name,
    this.isAnyPlace = false,
  });

  /// Null for "any place".
  final int? branchId;
  final String name;
  final bool isAnyPlace;

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is AttendancePlace &&
          branchId == other.branchId &&
          isAnyPlace == other.isAnyPlace;

  @override
  int get hashCode => Object.hash(branchId, isAnyPlace);
}

/// What the server asks of a punch at the employee's branch.
class AttendanceLocationRules {
  const AttendanceLocationRules({
    required this.policy,
    this.maxAccuracyMeters = defaultMaxAccuracyMeters,
    this.sites = const <AttendanceSite>[],
    this.places = const <AttendancePlace>[],
  });

  static const int defaultMaxAccuracyMeters = 100;

  /// Used when the server gives no answer: a position is sent when there is
  /// one, and the server still decides.
  static const AttendanceLocationRules unknown = AttendanceLocationRules(
    policy: AttendanceLocationPolicy.optional,
  );

  final AttendanceLocationPolicy policy;

  /// A position less certain than this cannot be judged by the server.
  final int maxAccuracyMeters;

  final List<AttendanceSite> sites;

  /// Where today's check-in can be made: the own branch first, then the
  /// branches allowed for today, then "any place". Empty when there is nothing
  /// to choose between; the app then asks nothing.
  final List<AttendancePlace> places;

  /// Whether the employee must choose before a check-in.
  bool get needsPlaceChoice => places.length > 1;
}
