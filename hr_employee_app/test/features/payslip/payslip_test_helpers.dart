import 'dart:typed_data';

import 'package:hr_employee_app/core/exceptions/app_exception.dart';
import 'package:hr_employee_app/features/payslip/data/datasources/payslip_document_store.dart';
import 'package:hr_employee_app/features/payslip/data/datasources/payslip_remote_datasource.dart';
import 'package:hr_employee_app/features/payslip/data/models/payslip_models.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';

/// A list row as the API sends it. The figures are invented.
Map<String, dynamic> payslipSummaryJson({
  String id = 'ps-11',
  int year = 2026,
  int month = 11,
  num netPay = 640000,
  bool isPdfAvailable = true,
}) => <String, dynamic>{
  'id': id,
  'year': year,
  'month': month,
  'netPay': netPay,
  'currencyCode': 'MMK',
  'payDate': '$year-${'$month'.padLeft(2, '0')}-28',
  'isPdfAvailable': isPdfAvailable,
};

/// A part-month payslip as the API sends it; its lines add up.
Map<String, dynamic> payslipDetailJson() => <String, dynamic>{
  ...payslipSummaryJson(),
  'basicSalary': 600000,
  'grossEarnings': 650000,
  'totalDeductions': 10000.0,
  'paidDays': 20,
  'lopDays': 1.5,
  'periodDays': 30,
  'overtimeMinutes': 150,
  'paymentMethod': 'Bank',
  'bankName': 'Sample Bank',
  'accountMasked': '•••• 4821',
  'earnings': <Map<String, dynamic>>[
    <String, dynamic>{
      'label': 'Basic salary',
      'code': 'BASIC',
      'amount': 600000,
      'basis': 'Prorated, 20 of 30 days',
    },
    <String, dynamic>{'label': 'Overtime', 'code': 'OT', 'amount': 50000},
  ],
  'deductions': <Map<String, dynamic>>[
    <String, dynamic>{
      'label': 'Social security',
      'code': 'SSB',
      'amount': 6000,
    },
    <String, dynamic>{'label': 'Fines', 'code': 'FINE', 'amount': 4000},
  ],
};

/// Answers from memory, and fails on demand.
class FakePayslipSource implements PayslipRemoteDataSource {
  List<Map<String, dynamic>> rows = <Map<String, dynamic>>[
    payslipSummaryJson(),
  ];
  Map<String, dynamic> detail = payslipDetailJson();
  final Uint8List pdf = Uint8List.fromList(<int>[37, 80, 68, 70]);
  int downloads = 0;
  AppException? listError;
  AppException? downloadError;

  @override
  Future<PaginatedResponse<PayslipSummaryModel>> getPayslips({
    required PageRequest page,
    int? year,
  }) async {
    if (listError != null) {
      throw listError!;
    }
    final int from = (page.pageNumber - 1) * page.pageSize;
    final int totalPages = (rows.length / page.pageSize).ceil();
    return PaginatedResponse<PayslipSummaryModel>(
      items: rows
          .skip(from)
          .take(page.pageSize)
          .map(PayslipSummaryModel.fromJson)
          .toList(),
      pageNumber: page.pageNumber,
      pageSize: page.pageSize,
      totalCount: rows.length,
      totalPages: totalPages,
      hasNextPage: page.pageNumber < totalPages,
      hasPreviousPage: page.pageNumber > 1,
    );
  }

  @override
  Future<PayslipDetailModel> getPayslipDetail(String id) async =>
      PayslipDetailModel.fromJson(detail);

  @override
  Future<Uint8List> downloadPayslipPdf(
    String id, {
    void Function(double progress)? onProgress,
  }) async {
    downloads++;
    if (downloadError != null) {
      throw downloadError!;
    }
    return pdf;
  }
}

/// Keeps "files" in memory.
class FakePayslipStore implements PayslipDocumentStore {
  final Map<String, Uint8List> saved = <String, Uint8List>{};
  final List<String> opened = <String>[];
  PayslipOpenOutcome outcome = PayslipOpenOutcome.opened;
  bool isFull = false;
  Error? clearError;

  @override
  Future<String> save({
    required String fileName,
    required Uint8List bytes,
  }) async {
    if (isFull) {
      throw const PayslipStoreUnavailable('disk full');
    }
    saved[fileName] = bytes;
    return '/private/$fileName';
  }

  @override
  Future<PayslipOpenOutcome> open(String path) async {
    opened.add(path);
    return outcome;
  }

  @override
  Future<void> clear() async {
    if (clearError != null) {
      throw clearError!;
    }
    saved.clear();
  }
}
