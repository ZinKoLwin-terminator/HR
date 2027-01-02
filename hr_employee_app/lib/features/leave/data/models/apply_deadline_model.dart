import 'package:hr_employee_app/core/network/api_client.dart';
import 'package:hr_employee_app/features/leave/domain/entities/apply_deadline.dart';

/// Reads the deadline of the API (`docs/api_contracts.md` §5). Null when the
/// leave type has none, or when it cannot be read.
abstract final class ApplyDeadlineModel {
  static ApplyDeadline? fromData(Object? data) {
    final Map<String, dynamic> json = Decode.object(data);
    final DateTime? before = DateTime.tryParse(
      '${json['date']} ${json['time']}',
    );
    return before == null
        ? null
        : ApplyDeadline(before: before, isTooLate: json['isTooLate'] == true);
  }
}
