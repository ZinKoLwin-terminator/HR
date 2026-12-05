import 'dart:typed_data';

import 'package:hr_employee_app/core/exceptions/app_exception.dart';
import 'package:hr_employee_app/features/performance/data/datasources/evidence_file_store_web.dart'
    if (dart.library.io) 'package:hr_employee_app/features/performance/data/datasources/evidence_file_store_io.dart'
    as impl;

/// What came of opening a downloaded evidence file.
enum EvidenceOpenOutcome { opened, noViewer, unsupported, failed }

/// Where a downloaded evidence file is kept while it is being viewed. Like a
/// payslip it is personal, so it goes to app-private storage only.
abstract interface class EvidenceFileStore {
  /// Replaces whatever was kept before, then opens the file.
  Future<EvidenceOpenOutcome> open({
    required String fileName,
    required String contentType,
    required Uint8List bytes,
  });

  Future<void> clear();
}

EvidenceFileStore createEvidenceFileStore() => impl.createEvidenceFileStore();

/// A name that stays inside the directory it is written to.
String safeEvidenceFileName(String name) {
  final String cleaned = name
      .split(RegExp(r'[/\\]'))
      .last
      .replaceAll(RegExp(r'[<>:"|?*\x00-\x1f]'), '_')
      .replaceFirst(RegExp(r'^\.+'), '');
  return cleaned.isEmpty ? 'evidence' : cleaned;
}

extension EvidenceFileStoreX on EvidenceFileStore {
  /// Opens the file, or throws what went wrong in words for the user.
  Future<void> openOrThrow(
    String fileName,
    String contentType,
    Uint8List bytes,
  ) async {
    switch (await open(
      fileName: fileName,
      contentType: contentType,
      bytes: bytes,
    )) {
      case EvidenceOpenOutcome.opened:
        return;
      case EvidenceOpenOutcome.noViewer:
        throw const UnknownException(
          'No app on this device can open this file.',
        );
      case EvidenceOpenOutcome.unsupported:
        throw const UnknownException(
          'Files can be opened in the mobile app only.',
        );
      case EvidenceOpenOutcome.failed:
        throw const UnknownException('Could not open the file.');
    }
  }
}
