import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/exceptions/app_exception.dart';
import 'package:hr_employee_app/shared/models/api_response.dart';

void main() {
  group('ApiResponse.requireData', () {
    test('returns null when the payload type is nullable', () {
      // Today's attendance before the first punch: `{"success":true,"data":null}`.
      final ApiResponse<Map<String, dynamic>?> response =
          ApiResponse<Map<String, dynamic>?>.fromJson(
            <String, dynamic>{'success': true, 'data': null},
            (Object? data) => data is Map ? data.cast<String, dynamic>() : null,
          );

      expect(response.requireData, isNull);
    });

    test('throws when a non-nullable payload is missing', () {
      const ApiResponse<Map<String, dynamic>> response =
          ApiResponse<Map<String, dynamic>>(success: true);

      expect(() => response.requireData, throwsA(isA<ParsingException>()));
    });
  });
}
