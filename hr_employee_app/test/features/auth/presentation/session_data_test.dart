import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/services/session_event_bus.dart';
import 'package:hr_employee_app/core/storage/preferences_service.dart';
import 'package:hr_employee_app/core/storage/secure_storage_service.dart';
import 'package:hr_employee_app/features/auth/domain/entities/authenticated_user.dart';
import 'package:hr_employee_app/features/auth/presentation/providers/auth_controller.dart';
import 'package:hr_employee_app/features/auth/presentation/providers/auth_providers.dart';
import 'package:hr_employee_app/features/auth/presentation/providers/auth_state.dart';
import 'package:hr_employee_app/features/leave/domain/entities/leave_type.dart';
import 'package:hr_employee_app/features/leave/presentation/providers/leave_controllers.dart';
import 'package:hr_employee_app/features/leave/presentation/providers/leave_providers.dart';
import 'package:hr_employee_app/features/payslip/domain/entities/payslip.dart';
import 'package:hr_employee_app/features/payslip/domain/repositories/payslip_repository.dart';
import 'package:hr_employee_app/features/payslip/presentation/providers/payslip_controllers.dart';
import 'package:hr_employee_app/features/payslip/presentation/providers/payslip_providers.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';
import 'package:mocktail/mocktail.dart';

import '../../../helpers/test_doubles.dart';

class _MockPayslipRepository extends Mock implements PayslipRepository {}

AuthenticatedUser _user(String id) => AuthenticatedUser(
  userId: id,
  employeeId: id,
  fullName: 'Person $id',
  email: '$id@example.com',
);

/// Providers about the phone, or about signing in itself.
const Set<String> _ofThePhone = <String>{
  'authControllerProvider',
  'loginControllerProvider',
  'forgotPasswordControllerProvider',
  'resetPasswordControllerProvider',
  'splashGateProvider',
  'appLockProvider',
  'appLanguageProvider',
  'themeModeProvider',
  'salaryMaskedProvider',
  'offlineNoticeProvider',
};

void main() {
  setUpAll(registerCommonFallbacks);

  group('the next person on the phone', () {
    late ProviderContainer container;

    /// Whose answers the server gives now.
    late String serverFor;

    setUp(() async {
      final MockAuthRepository auth = MockAuthRepository();
      final MockLeaveRepository leave = MockLeaveRepository();
      final _MockPayslipRepository payslips = _MockPayslipRepository();
      when(
        auth.restoreSession,
      ).thenAnswer((_) async => const Result<AuthenticatedUser?>.success(null));
      when(auth.logout)
          .thenAnswer((_) async => const Result<void>.success(null));
      when(() => leave.getBalances(year: any(named: 'year'))).thenAnswer(
        (_) async => Result<List<LeaveBalance>>.success(<LeaveBalance>[
          LeaveBalance(
            leaveTypeId: '1',
            leaveTypeName: 'Annual of $serverFor',
            year: 2027,
          ),
        ]),
      );
      when(payslips.clearDownloadedPayslips).thenAnswer((_) async {});
      when(
        () => payslips.getPayslips(
          page: any(named: 'page'),
          year: any(named: 'year'),
        ),
      ).thenAnswer(
        (_) async => const Result<PaginatedResponse<PayslipSummary>>.success(
          PaginatedResponse<PayslipSummary>(
            items: <PayslipSummary>[],
            pageNumber: 1,
            pageSize: 12,
            totalCount: 0,
            totalPages: 0,
            hasNextPage: false,
            hasPreviousPage: false,
          ),
        ),
      );

      container = ProviderContainer(
        overrides: [
          appConfigProvider.overrideWithValue(testConfig),
          preferencesServiceProvider.overrideWithValue(
            InMemoryPreferencesService(),
          ),
          secureStorageServiceProvider.overrideWithValue(
            InMemorySecureStorageService(),
          ),
          authRepositoryProvider.overrideWithValue(auth),
          leaveRepositoryProvider.overrideWithValue(leave),
          payslipRepositoryProvider.overrideWithValue(payslips),
        ],
      );
      addTearDown(container.dispose);
      await container.read(authControllerProvider.future);
    });

    Future<void> signIn(String id) async {
      serverFor = id;
      await container
          .read(authControllerProvider.notifier)
          .onSignedIn(_user(id));
    }

    Future<String> balance() async =>
        (await container.read(leaveBalancesProvider(2027).future))
            .single
            .leaveTypeName;

    test('reads their own data after a sign-out', () async {
      await signIn('anna');
      expect(await balance(), 'Annual of anna');
      await container.read(payslipsControllerProvider.future);

      await container.read(authControllerProvider.notifier).signOut();
      await signIn('ben');
      // Not even while it loads.
      expect(container.read(leaveBalancesProvider(2027)).value, isNull);

      expect(await balance(), 'Annual of ben');
      await container.read(payslipsControllerProvider.future);
      verify(
        () => container
            .read(payslipRepositoryProvider)
            .getPayslips(
              page: any(named: 'page'),
              year: any(named: 'year'),
            ),
      ).called(2);
    });

    test('and after a session that expired', () async {
      await signIn('anna');
      expect(await balance(), 'Annual of anna');

      container.read(sessionEventBusProvider).emit(SessionEvent.expired);
      await pumpEventQueue();
      expect(
        container.read(authControllerProvider).value?.isAuthenticated,
        isFalse,
      );
      await signIn('ben');
      // Not even while it loads.
      expect(container.read(leaveBalancesProvider(2027)).value, isNull);

      expect(await balance(), 'Annual of ben');
    });
  });

  test('what outlives its screen is cleared or about the phone, and what was '
      'loaded can be removed', () {
    final RegExp declaration = RegExp(
      r'^final\b[^;]*?\b(\w+Provider)\s*=\s*'
      r'((?:Future|Stream|Notifier|AsyncNotifier|StreamNotifier)?Provider)\b'
      r'((?:\s*\.\w+)*)\s*<([^;]*?;)',
      multiLine: true,
    );
    final Set<String> kept = <String>{};
    final Set<String> notRemovable = <String>{};
    for (final File f in Directory(
      'lib',
    ).listSync(recursive: true).whereType<File>()) {
      if (!f.path.endsWith('.dart')) {
        continue;
      }
      final String source = f.readAsStringSync();
      for (final RegExpMatch m in declaration.allMatches(source)) {
        final String name = m[1]!;
        final String kind = m[2]!;
        final bool isAutoDispose = m[3]!.contains('autoDispose');
        // The notifier's own class, up to the next one.
        final String notifier = RegExp(r'^\s*(\w+)').firstMatch(m[4]!)![1]!;
        final int at = source.indexOf('class $notifier ');
        final String body = at < 0
            ? m[4]!
            : source.substring(at, source.indexOf('\n}', at));
        final bool staysLoaded =
            body.contains('ref.keepAlive()') ||
            body.contains('isKeptForSession => true');
        // A plain Provider holds a service, or follows another provider.
        if (staysLoaded ||
            !isAutoDispose &&
                (kind != 'Provider' || m[3]!.contains('family'))) {
          kept.add(name);
        }
        if (!isAutoDispose &&
            kind != 'Provider' &&
            kind != 'NotifierProvider') {
          notRemovable.add(name);
        }
      }
    }
    final String cleared = File(
      'lib/features/auth/presentation/providers/session_data.dart',
    ).readAsStringSync();

    expect(kept.length, greaterThan(30));
    expect(
      kept.where(
        (String name) =>
            !_ofThePhone.contains(name) && !cleared.contains('  $name,'),
      ),
      isEmpty,
    );
    expect(notRemovable, <String>{'authControllerProvider'});
  });
}
