import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/exceptions/app_exception.dart';
import 'package:hr_employee_app/features/payslip/data/datasources/payslip_document_store.dart';
import 'package:hr_employee_app/features/payslip/data/models/payslip_models.dart';
import 'package:hr_employee_app/features/payslip/data/repositories/payslip_repository_impl.dart';
import 'package:hr_employee_app/features/payslip/domain/entities/payslip.dart';
import 'package:hr_employee_app/features/payslip/domain/usecases/payslip_usecases.dart';

import '../../helpers/test_doubles.dart';
import 'payslip_test_helpers.dart';

void main() {
  group('what the API sends', () {
    test('a payslip is read with every figure', () {
      final PayslipDetail detail = PayslipDetailModel.fromJson(
        payslipDetailJson(),
      ).toEntity();

      expect(detail.period, DateTime(2026, 11));
      expect(detail.payDate, DateTime(2026, 11, 28));
      expect(
        (detail.grossEarnings, detail.totalDeductions, detail.netPay),
        (650000.0, 10000.0, 640000.0),
      );
      expect(detail.earnings.first.basis, 'Prorated, 20 of 30 days');
      expect(detail.deductions.map((PayslipComponent c) => c.code), <String>[
        'SSB',
        'FINE',
      ]);
      expect((detail.paidDays, detail.periodDays), (20.0, 30));
      expect(detail.isCash, isFalse);
    });

    test('missing optional fields fall back instead of failing', () {
      final PayslipDetail detail = PayslipDetailModel.fromJson(
        <String, dynamic>{'id': '7', 'year': 2026, 'month': 1},
      ).toEntity();

      expect((detail.netPay, detail.currencyCode), (0.0, 'MMK'));
      expect(detail.earnings, isEmpty);
      expect(detail.payDate, isNull);
      expect(detail.isPartMonth, isFalse);
    });

    test('a payslip never prints its amounts', () {
      final String printed =
          '${PayslipDetailModel.fromJson(payslipDetailJson())}'
          '${PayslipSummaryModel.fromJson(payslipSummaryJson())}'
          '${PayslipComponentModel.fromJson(<String, dynamic>{'label': 'Basic', 'amount': 640000})}';

      expect(printed, isNot(contains('640000')));
      expect(printed, isNot(contains('650000')));
    });
  });

  group('rules on the figures', () {
    final PayslipDetail detail = PayslipDetailModel.fromJson(
      payslipDetailJson(),
    ).toEntity();

    test('the lines add up to the totals', () {
      expect(detail.isInternallyConsistent, isTrue);
      // A difference in any one of the three is noticed.
      expect(
        detail.copyWith(grossEarnings: 650001).isInternallyConsistent,
        isFalse,
      );
      expect(
        detail.copyWith(totalDeductions: 9999).isInternallyConsistent,
        isFalse,
      );
      expect(detail.copyWith(netPay: 640001).isInternallyConsistent, isFalse);
    });

    test('fewer paid days than the period is a part month', () {
      expect(detail.isPartMonth, isTrue);
      expect(detail.copyWith(paidDays: 30).isPartMonth, isFalse);
      expect(detail.copyWith(paidDays: null).isPartMonth, isFalse);
    });

    test('cash is recognised whatever its case', () {
      expect(detail.copyWith(paymentMethod: 'cash').isCash, isTrue);
      expect(detail.copyWith(paymentMethod: 'Cash').isCash, isTrue);
    });
  });

  group('the PDF', () {
    late FakePayslipSource source;
    late FakePayslipStore store;
    late PayslipRepositoryImpl repository;
    final PayslipSummary payslip = PayslipSummaryModel.fromJson(
      payslipSummaryJson(),
    ).toEntity();

    setUp(() {
      source = FakePayslipSource();
      store = FakePayslipStore();
      repository = PayslipRepositoryImpl(
        remote: source,
        logger: silentLogger(),
        documentStore: store,
      );
    });

    Future<Result<PayslipDocument>> view([PayslipSummary? of]) =>
        ViewPayslipPdfUseCase(repository)(of ?? payslip);

    test('is downloaded, saved and opened', () async {
      final PayslipDocument document = (await view()).requireValue;

      expect(document.fileName, 'payslip-ps-11.pdf');
      expect(store.saved, <String, Uint8List>{'payslip-ps-11.pdf': source.pdf});
      expect(store.opened, <String>[document.filePath]);
    });

    test('is not asked for before it is published', () async {
      final Result<PayslipDocument> result = await view(
        payslip.copyWith(isPdfAvailable: false),
      );

      expect(result.failureOrNull, isA<NotFoundFailure>());
      expect(source.downloads, 0);
    });

    test('a refused download is reported and nothing is opened', () async {
      source.downloadError = const ForbiddenException('Not your payslip.');

      expect(
        (await view()).failureOrNull,
        const PermissionDeniedFailure('Not your payslip.'),
      );
      expect(store.saved, isEmpty);
      expect(store.opened, isEmpty);
    });

    test('a full device says the file could not be saved', () async {
      store.isFull = true;

      expect(
        (await view()).failureOrNull,
        const CacheFailure('Could not save the payslip on this device.'),
      );
      expect(store.opened, isEmpty);
    });

    test('each way of failing to open has its own message', () async {
      Future<String?> messageFor(PayslipOpenOutcome outcome) async {
        store.outcome = outcome;
        return (await view()).failureOrNull?.message;
      }

      expect(
        await messageFor(PayslipOpenOutcome.noViewer),
        contains('No PDF viewer is installed'),
      );
      expect(
        await messageFor(PayslipOpenOutcome.unsupported),
        contains('mobile app'),
      );
      expect(
        await messageFor(PayslipOpenOutcome.failed),
        'Could not open the payslip.',
      );
    });

    test(
      'sign-out clears saved files, and a failure cannot block it',
      () async {
        await view();
        await repository.clearDownloadedPayslips();
        expect(store.saved, isEmpty);

        store.clearError = StateError('locked');
        await expectLater(repository.clearDownloadedPayslips(), completes);
      },
    );
  });
}
