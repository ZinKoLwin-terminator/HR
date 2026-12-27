import 'dart:typed_data';

import 'package:hr_employee_app/features/payslip/data/datasources/payslip_document_store.dart';

/// Stands in for the app that shows a PDF, which would cover this one.
class PayslipFiles implements PayslipDocumentStore {
  final Map<String, Uint8List> saved = <String, Uint8List>{};
  String? opened;

  @override
  Future<String> save({
    required String fileName,
    required Uint8List bytes,
  }) async {
    saved[fileName] = bytes;
    return fileName;
  }

  @override
  Future<PayslipOpenOutcome> open(String path) async {
    opened = path;
    return PayslipOpenOutcome.opened;
  }

  @override
  Future<void> clear() async => saved.clear();
}
