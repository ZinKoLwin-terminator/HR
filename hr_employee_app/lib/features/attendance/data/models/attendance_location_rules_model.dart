import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_policy.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_rules.dart';

/// Wire shape of `GET /attendance/location-policy`. Tolerant of missing
/// members, so an older server still yields a usable policy.
abstract final class AttendanceLocationRulesModel {
  static AttendanceLocationRules fromJson(Map<String, dynamic> json) {
    final Object? sites = json['sites'];
    final Object? places = json['places'];
    return AttendanceLocationRules(
      policy: AttendanceLocationPolicy.fromName('${json['policy']}'),
      maxAccuracyMeters:
          (json['maxAccuracyMeters'] as num?)?.toInt() ??
          AttendanceLocationRules.defaultMaxAccuracyMeters,
      sites: <AttendanceSite>[
        if (sites is List<dynamic>)
          for (final Object? site in sites)
            if (site is Map<String, dynamic>)
              AttendanceSite(
                name: '${site['name']}',
                radiusMeters: (site['radiusMeters'] as num?)?.toInt() ?? 0,
              ),
      ],
      places: <AttendancePlace>[
        if (places is List<dynamic>)
          for (final Object? place in places)
            if (place is Map<String, dynamic>)
              AttendancePlace(
                branchId: (place['branchId'] as num?)?.toInt(),
                name: '${place['name']}',
                isAnyPlace: place['anyPlace'] == true,
              ),
      ],
    );
  }
}
