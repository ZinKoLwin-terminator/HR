import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/features/attendance/data/models/attendance_location_rules_model.dart';
import 'package:hr_employee_app/features/attendance/data/models/attendance_models.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_policy.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_rules.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_record.dart';
import 'package:hr_employee_app/features/attendance/domain/usecases/punch_attendance_usecase.dart';
import 'package:mocktail/mocktail.dart';

import '../../../helpers/test_doubles.dart';

/// The place chosen before a check-in: read from the policy, sent with the
/// check-in only, and never with a check-out.
void main() {
  setUpAll(registerCommonFallbacks);

  test('the policy lists the places the server offers, in its order', () {
    final AttendanceLocationRules rules = AttendanceLocationRulesModel.fromJson(
      <String, dynamic>{
        'policy': 'optional',
        'places': <Map<String, dynamic>>[
          <String, dynamic>{
            'branchId': 1,
            'name': 'Head Office',
            'anyPlace': false,
          },
          <String, dynamic>{
            'branchId': 7,
            'name': 'Mandalay',
            'anyPlace': false,
          },
          <String, dynamic>{
            'branchId': null,
            'name': 'Any place',
            'anyPlace': true,
          },
        ],
      },
    );

    expect(rules.needsPlaceChoice, isTrue);
    expect(rules.places.map((AttendancePlace p) => p.name), <String>[
      'Head Office',
      'Mandalay',
      'Any place',
    ]);
    expect(rules.places.last.isAnyPlace, isTrue);
    expect(rules.places.last.branchId, isNull);
  });

  test('an older server without places asks nothing', () {
    final AttendanceLocationRules rules = AttendanceLocationRulesModel.fromJson(
      <String, dynamic>{'policy': 'required'},
    );

    expect(rules.places, isEmpty);
    expect(rules.needsPlaceChoice, isFalse);
  });

  test('a single place is nothing to choose between', () {
    final AttendanceLocationRules rules = AttendanceLocationRulesModel.fromJson(
      <String, dynamic>{
        'policy': 'required',
        'places': <Map<String, dynamic>>[
          <String, dynamic>{
            'branchId': 1,
            'name': 'Head Office',
            'anyPlace': false,
          },
        ],
      },
    );

    expect(rules.needsPlaceChoice, isFalse);
  });

  test('a branch is sent as its id and any place as a flag', () {
    final Map<String, dynamic> branch = PunchPlaceModel.fromEntity(
      const AttendancePlace(branchId: 7, name: 'Mandalay'),
    ).toJson();
    final Map<String, dynamic> any = PunchPlaceModel.fromEntity(
      const AttendancePlace(name: 'Any place', isAnyPlace: true),
    ).toJson();

    expect(branch, <String, dynamic>{'branchId': 7, 'anyPlace': false});
    expect(any, <String, dynamic>{'anyPlace': true});
  });

  group('use case', () {
    late MockAttendanceRepository repository;
    late PunchAttendanceUseCase useCase;
    const AttendancePlace mandalay = AttendancePlace(
      branchId: 7,
      name: 'Mandalay',
    );

    setUp(() {
      repository = MockAttendanceRepository();
      when(() => repository.getLocationRules()).thenAnswer(
        (_) async => const Result<AttendanceLocationRules>.success(
          AttendanceLocationRules(policy: AttendanceLocationPolicy.disabled),
        ),
      );
      when(() => repository.checkIn(any())).thenAnswer(
        (_) async => Result<AttendanceRecord>.success(TestData.attendance()),
      );
      when(() => repository.checkOut(any())).thenAnswer(
        (_) async => Result<AttendanceRecord>.success(TestData.attendance()),
      );
      useCase = PunchAttendanceUseCase(
        repository: repository,
        locationService: MockLocationService(),
      );
    });

    test('a check-in carries the chosen place', () async {
      await useCase(direction: PunchDirection.checkIn, place: mandalay);

      final AttendancePunch punch =
          verify(() => repository.checkIn(captureAny())).captured.single
              as AttendancePunch;
      expect(punch.place, mandalay);
    });

    test('a check-out never carries one', () async {
      await useCase(direction: PunchDirection.checkOut, place: mandalay);

      final AttendancePunch punch =
          verify(() => repository.checkOut(captureAny())).captured.single
              as AttendancePunch;
      expect(punch.place, isNull);
    });
  });
}
