import 'dart:io';
import 'dart:typed_data';

import 'package:hr_employee_app/features/performance/data/datasources/evidence_file_store.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';

class IoEvidenceFileStore implements EvidenceFileStore {
  const IoEvidenceFileStore();

  static const String _directoryName = 'kpi-evidence';

  @override
  Future<EvidenceOpenOutcome> open({
    required String fileName,
    required String contentType,
    required Uint8List bytes,
  }) async {
    await clear();
    final Directory directory = await _directory();
    await directory.create(recursive: true);
    final File file = File(
      '${directory.path}/${safeEvidenceFileName(fileName)}',
    );
    await file.writeAsBytes(bytes, flush: true);
    final OpenResult result = await OpenFilex.open(
      file.path,
      type: contentType,
    );
    return switch (result.type) {
      ResultType.done => EvidenceOpenOutcome.opened,
      ResultType.noAppToOpen => EvidenceOpenOutcome.noViewer,
      _ => EvidenceOpenOutcome.failed,
    };
  }

  @override
  Future<void> clear() async {
    final Directory directory = await _directory();
    if (directory.existsSync()) {
      await directory.delete(recursive: true);
    }
  }

  Future<Directory> _directory() async {
    final Directory support = await getApplicationSupportDirectory();
    return Directory('${support.path}/$_directoryName');
  }
}

EvidenceFileStore createEvidenceFileStore() => const IoEvidenceFileStore();
