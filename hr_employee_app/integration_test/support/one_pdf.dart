import 'dart:io';

import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/services/file_picker_service.dart';
import 'package:path_provider/path_provider.dart';

/// Stands in for the phone's file picker, which a test cannot operate: always
/// the same small fictional PDF.
class OnePdf implements FilePickerService {
  const OnePdf();

  static const String name = 'tst-evidence.pdf';

  @override
  Future<Result<List<PickedFile>>> pickFiles({
    required List<String> allowedExtensions,
    required int maxSizeBytes,
    bool allowMultiple = false,
    int? maxFiles,
  }) async {
    final File file = File('${(await getTemporaryDirectory()).path}/$name');
    await file.writeAsString('%PDF-1.4\n% fictional evidence\n%%EOF\n');
    return Result<List<PickedFile>>.success(<PickedFile>[
      PickedFile(path: file.path, name: name, sizeBytes: await file.length()),
    ]);
  }

  @override
  Future<Result<PickedFile?>> pickImage({
    required List<String> allowedExtensions,
    required int maxSizeBytes,
  }) async => const Result<PickedFile?>.success(null);
}
