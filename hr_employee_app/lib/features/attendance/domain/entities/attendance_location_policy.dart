/// Whether attendance must carry a position. The server decides it, per branch
/// (`GET /attendance/location-policy`).
enum AttendanceLocationPolicy {
  /// Location is not collected at all. No permission is requested.
  disabled,

  /// Location is collected when available. A refusal or a failed fix does not
  /// block the punch — it is submitted without a position and the server
  /// decides what to do.
  optional,

  /// A position is mandatory. Without one the punch is not submitted, and the
  /// user is told why rather than being shown a success they did not get.
  required;

  bool get collectsLocation => this != AttendanceLocationPolicy.disabled;

  bool get isMandatory => this == AttendanceLocationPolicy.required;

  static AttendanceLocationPolicy fromName(String value) {
    return AttendanceLocationPolicy.values.firstWhere(
      (AttendanceLocationPolicy policy) => policy.name == value.toLowerCase(),
      orElse: () => AttendanceLocationPolicy.optional,
    );
  }
}
