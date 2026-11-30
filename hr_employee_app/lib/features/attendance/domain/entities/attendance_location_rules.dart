import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_policy.dart';

/// A place the employee may check in at. The server does not send where it is:
/// the app only names it, and never decides whether the employee is there.
class AttendanceSite {
  const AttendanceSite({required this.name, required this.radiusMeters});

  final String name;
  final int radiusMeters;
}

/// What the server asks of a punch at the employee's branch.
class AttendanceLocationRules {
  const AttendanceLocationRules({
    required this.policy,
    this.maxAccuracyMeters = defaultMaxAccuracyMeters,
    this.sites = const <AttendanceSite>[],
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
}
