import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/features/profile/domain/entities/employee_profile.dart';
import 'package:hr_employee_app/features/profile/domain/repositories/profile_repository.dart';

/// An invented employee.
final EmployeeProfile sampleProfile = EmployeeProfile(
  userId: 'u-1',
  employeeId: 'EMP-00421',
  fullName: 'Aye Chan Moe',
  email: 'aye.chan@example.com',
  mobileNumber: '09 555 000 222',
  address: 'No. 1, Sample Street',
  emergencyContact: const EmergencyContact(
    name: 'Daw Khin Mar',
    mobileNumber: '09 555 000 111',
    relationship: 'Mother',
  ),
  dateOfBirth: DateTime(1994, 2, 28),
  gender: 'Female',
  nationalId: 'AB123456',
  department: 'Finance',
  designation: 'Senior Accountant',
  employmentType: 'Permanent',
  dateOfJoining: DateTime(2020, 1, 15),
);

/// Keeps the record in memory and lists the writes, as the API would.
class FakeProfileRepository implements ProfileRepository {
  EmployeeProfile profile = sampleProfile;
  final List<String> calls = <String>[];
  ContactUpdate? contact;
  Failure? readFailure;
  Failure? contactFailure;
  Failure? emergencyFailure;

  Result<EmployeeProfile> _answer(Failure? failure) => failure == null
      ? Result<EmployeeProfile>.success(profile)
      : Result<EmployeeProfile>.failure(failure);

  @override
  Future<Result<EmployeeProfile>> getProfile() async => _answer(readFailure);

  @override
  Future<Result<EmployeeProfile>> updateContact(ContactUpdate update) async {
    calls.add('contact');
    contact = update;
    if (contactFailure == null) {
      profile = profile.copyWith(
        mobileNumber: update.mobileNumber,
        address: update.address,
      );
    }
    return _answer(contactFailure);
  }

  @override
  Future<Result<EmployeeProfile>> updateEmergencyContact(
    EmergencyContact contact,
  ) async {
    calls.add('emergency');
    if (emergencyFailure == null) {
      profile = profile.copyWith(emergencyContact: contact);
    }
    return _answer(emergencyFailure);
  }

  @override
  Future<Result<EmployeeProfile>> uploadProfilePhoto(
    String filePath, {
    void Function(double progress)? onProgress,
  }) async {
    calls.add('photo');
    return _answer(null);
  }
}
