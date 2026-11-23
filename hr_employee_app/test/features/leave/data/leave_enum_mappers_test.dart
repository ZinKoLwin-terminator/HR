import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/features/leave/data/models/leave_enum_mappers.dart';
import 'package:hr_employee_app/features/leave/domain/entities/leave_status.dart';

void main() {
  group('LeaveDayPortionMapper', () {
    test('reads the half day the mobile API answers (it keeps no half)', () {
      expect(LeaveDayPortionMapper.fromApi('HalfDay'), LeaveDayPortion.halfDay);
      expect(LeaveDayPortion.halfDay.label, 'Half day');
      expect(LeaveDayPortion.halfDay.dayFraction, 0.5);
    });

    test('still reads and writes the halves the employee chooses', () {
      expect(
        LeaveDayPortionMapper.fromApi('SecondHalf'),
        LeaveDayPortion.secondHalf,
      );
      expect(
        LeaveDayPortionMapper.toApi(LeaveDayPortion.firstHalf),
        'FirstHalf',
      );
      expect(LeaveDayPortionMapper.fromApi(null), LeaveDayPortion.fullDay);
    });

    test('never offers the unknown half when applying', () {
      expect(LeaveDayPortion.selectable, <LeaveDayPortion>[
        LeaveDayPortion.fullDay,
        LeaveDayPortion.firstHalf,
        LeaveDayPortion.secondHalf,
      ]);
    });
  });

  group('LeaveStatusMapper', () {
    test('reads the statuses the mobile API answers', () {
      expect(LeaveStatusMapper.fromApi('Pending'), LeaveStatus.pending);
      expect(LeaveStatusMapper.fromApi('Cancelled'), LeaveStatus.cancelled);
    });
  });
}
