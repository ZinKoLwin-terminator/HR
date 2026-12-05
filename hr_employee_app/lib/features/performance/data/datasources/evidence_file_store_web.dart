import 'dart:typed_data';

import 'package:hr_employee_app/features/performance/data/datasources/evidence_file_store.dart';

/// The browser build has no app-private storage and keeps nothing.
class WebEvidenceFileStore implements EvidenceFileStore {
  const WebEvidenceFileStore();

  @override
  Future<EvidenceOpenOutcome> open({
    required String fileName,
    required String contentType,
    required Uint8List bytes,
  }) async => EvidenceOpenOutcome.unsupported;

  @override
  Future<void> clear() async {}
}

EvidenceFileStore createEvidenceFileStore() => const WebEvidenceFileStore();
