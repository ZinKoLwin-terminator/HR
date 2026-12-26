import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/constants/app_constants.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/features/auth/domain/entities/authenticated_user.dart';
import 'package:hr_employee_app/features/auth/presentation/providers/auth_controller.dart';
import 'package:hr_employee_app/features/auth/presentation/providers/auth_providers.dart';
import 'package:hr_employee_app/features/profile/data/models/employee_profile_model.dart';
import 'package:hr_employee_app/features/profile/domain/entities/employee_profile.dart';
import 'package:hr_employee_app/features/profile/domain/usecases/profile_usecases.dart';
import 'package:hr_employee_app/features/profile/presentation/providers/profile_controllers.dart';
import 'package:hr_employee_app/features/profile/presentation/providers/profile_providers.dart';
import 'package:mocktail/mocktail.dart';

import '../../helpers/test_doubles.dart';
import 'profile_test_helpers.dart';

void main() {
  late FakeProfileRepository repository;

  setUp(() => repository = FakeProfileRepository());

  group('what the API sends', () {
    test('the record is read, with dates as calendar days', () {
      final EmployeeProfile profile = EmployeeProfileModel.fromJson(
        <String, dynamic>{
          'userId': 'u-1',
          'employeeId': 'EMP-00421',
          'fullName': 'Aye Chan Moe',
          'dateOfBirth': '1994-02-28',
          'dateOfJoining': '2020-01-15',
          'emergencyContact': <String, dynamic>{
            'name': 'Daw Khin Mar',
            'mobileNumber': '09 555 000 111',
            'relationship': 'Mother',
          },
        },
      ).toEntity();

      expect(profile.dateOfBirth, DateTime(1994, 2, 28));
      expect(profile.dateOfJoining, DateTime(2020, 1, 15));
      expect(profile.emergencyContact?.displayName, 'Mother - Daw Khin Mar');
      expect(profile.confirmationDate, isNull);
    });

    test('the record never prints personal data', () {
      final String printed = EmployeeProfileModel.fromJson(<String, dynamic>{
        'userId': 'u-1',
        'employeeId': 'EMP-00421',
        'fullName': 'Aye Chan Moe',
        'nationalId': '12/SAMPLE(N)123456',
        'mobileNumber': '09 555 000 222',
      }).toString();

      expect(printed, contains('EMP-00421'));
      expect(printed, isNot(contains('123456')));
      expect(printed, isNot(contains('555')));
    });
  });

  group('rules on the record', () {
    test('only the last four characters of the national ID show', () {
      expect(
        sampleProfile.copyWith(nationalId: 'AB123456').maskedNationalId,
        '****3456',
      );
      // A short one shows nothing, not all of it.
      expect(
        sampleProfile.copyWith(nationalId: '1234').maskedNationalId,
        '****',
      );
      expect(sampleProfile.copyWith(nationalId: '').maskedNationalId, isNull);
      expect(sampleProfile.copyWith(nationalId: null).maskedNationalId, isNull);
    });

    test('years of service count completed years only', () {
      final DateTime now = DateTime.now();
      int? years(DateTime? joined) =>
          sampleProfile.copyWith(dateOfJoining: joined).yearsOfService;

      expect(years(DateTime(now.year - 3, now.month, now.day)), 3);
      expect(years(DateTime(now.year - 3, now.month, now.day + 1)), 2);
      expect(years(DateTime(now.year + 1)), 0);
      expect(years(null), isNull);
    });
  });

  group('contact details', () {
    test('are trimmed before they are sent', () async {
      await UpdateContactUseCase(repository)(
        const ContactUpdate(mobileNumber: ' 09 555 1 ', address: ' Yangon '),
      );
      expect(
        repository.contact,
        const ContactUpdate(mobileNumber: '09 555 1', address: 'Yangon'),
      );
    });

    test('a blank mobile number is refused without a request', () async {
      final Result<EmployeeProfile> result = await UpdateContactUseCase(
        repository,
      )(const ContactUpdate(mobileNumber: '   '));
      expect(result.failureOrNull, isA<ValidationFailure>());
      expect(repository.calls, isEmpty);
    });

    test('an emergency contact needs a name and a number', () async {
      final UpdateEmergencyContactUseCase update =
          UpdateEmergencyContactUseCase(repository);
      expect(
        (await update(const EmergencyContact(name: ' ', mobileNumber: '09 1')))
            .failureOrNull
            ?.message,
        contains('name'),
      );
      expect(
        (await update(
          const EmergencyContact(name: 'Daw Khin Mar', mobileNumber: ' '),
        )).failureOrNull?.message,
        contains('phone number'),
      );
      expect(repository.calls, isEmpty);
    });
  });

  group('profile photo', () {
    late Directory directory;

    setUp(() => directory = Directory.systemTemp.createTempSync('photo_test'));
    tearDown(() => directory.deleteSync(recursive: true));

    Future<Result<EmployeeProfile>> upload(String name, {int? bytes}) {
      final File file = File('${directory.path}/$name');
      if (bytes != null) {
        file.writeAsBytesSync(List<int>.filled(bytes, 0));
      }
      return UploadProfilePhotoUseCase(repository)(file.path);
    }

    test('an image within the limit is sent', () async {
      expect(
        (await upload(
          'me.JPG',
          bytes: UploadLimits.maxProfilePhotoBytes,
        )).isSuccess,
        isTrue,
      );
      expect(repository.calls, <String>['photo']);
    });

    test('a missing, wrong or too large file is refused', () async {
      Future<String?> message(String name, {int? bytes}) async =>
          (await upload(name, bytes: bytes)).failureOrNull?.message;

      expect(await message('gone.jpg'), contains('could not be found'));
      expect(await message('cv.pdf', bytes: 10), contains('jpg, jpeg, png'));
      expect(
        await message('big.png', bytes: UploadLimits.maxProfilePhotoBytes + 1),
        contains('under 2 MB'),
      );
      expect(repository.calls, isEmpty);
    });
  });

  group('saving', () {
    const ContactUpdate contact = ContactUpdate(mobileNumber: '09 555 9');
    const EmergencyContact emergency = EmergencyContact(
      name: 'U Ba',
      mobileNumber: '09 555 8',
    );

    Future<ProviderContainer> signedIn() async {
      final MockAuthRepository auth = MockAuthRepository();
      when(auth.restoreSession).thenAnswer(
        (_) async => const Result<AuthenticatedUser?>.success(TestData.user),
      );
      final ProviderContainer container = ProviderContainer(
        retry: (_, _) => null,
        overrides: [
          appConfigProvider.overrideWithValue(testConfig),
          appLoggerProvider.overrideWithValue(silentLogger()),
          authRepositoryProvider.overrideWithValue(auth),
          profileRepositoryProvider.overrideWithValue(repository),
        ],
      );
      addTearDown(container.dispose);
      container
        ..listen(authControllerProvider, (_, _) {})
        ..listen(profileControllerProvider, (_, _) {});
      await container.read(authControllerProvider.future);
      await container.read(profileControllerProvider.future);
      repository.calls.clear();
      return container;
    }

    test('sends only the section that changed', () async {
      final ProviderContainer container = await signedIn();
      final bool saved = await container
          .read(editProfileControllerProvider.notifier)
          .save(contact: contact);
      expect(saved, isTrue);
      expect(repository.calls, <String>['contact']);
    });

    test('with no change sends nothing', () async {
      final ProviderContainer container = await signedIn();
      expect(
        await container.read(editProfileControllerProvider.notifier).save(),
        isTrue,
      );
      expect(repository.calls, isEmpty);
    });

    test('the profile and the session show the saved record', () async {
      final ProviderContainer container = await signedIn();
      repository.profile = sampleProfile.copyWith(fullName: 'Aye Chan');
      await container
          .read(editProfileControllerProvider.notifier)
          .save(contact: contact, emergencyContact: emergency);

      expect(repository.calls, <String>['contact', 'emergency']);
      final EmployeeProfile shown = container
          .read(profileControllerProvider)
          .requireValue;
      expect(shown.mobileNumber, '09 555 9');
      expect(shown.emergencyContact, emergency);
      expect(container.read(currentUserProvider)?.fullName, 'Aye Chan');
    });

    test('keeps the half that was saved when the other is refused', () async {
      final ProviderContainer container = await signedIn();
      repository.emergencyFailure = const ServerFailure();
      final bool saved = await container
          .read(editProfileControllerProvider.notifier)
          .save(contact: contact, emergencyContact: emergency);

      expect(saved, isFalse);
      expect(
        container.read(editProfileControllerProvider).failureOrNull,
        const ServerFailure(),
      );
      final EmployeeProfile shown = container
          .read(profileControllerProvider)
          .requireValue;
      expect(shown.mobileNumber, '09 555 9');
      expect(shown.emergencyContact, sampleProfile.emergencyContact);
    });

    test('a second tap while saving is ignored', () async {
      final ProviderContainer container = await signedIn();
      final EditProfileController controller = container.read(
        editProfileControllerProvider.notifier,
      );
      final Future<bool> first = controller.save(contact: contact);
      expect(await controller.save(contact: contact), isFalse);
      expect(await first, isTrue);
      expect(repository.calls, <String>['contact']);
    });
  });
}
