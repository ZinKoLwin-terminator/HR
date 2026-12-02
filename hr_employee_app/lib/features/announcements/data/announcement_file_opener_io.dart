import 'dart:io';
import 'dart:typed_data';

import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';

/// Written to the app's temporary directory (announcements are not personal
/// records) under a name made of the id, so a client file name never becomes
/// a path.
Future<bool> openAnnouncementFile({
  required int fileId,
  required String fileName,
  required String contentType,
  required Uint8List bytes,
}) async {
  final Directory temp = await getTemporaryDirectory();
  final String extension = switch (contentType) {
    'application/pdf' => 'pdf',
    'image/png' => 'png',
    _ => 'jpg',
  };
  final File file = File('${temp.path}/announcement-$fileId.$extension');
  try {
    await file.writeAsBytes(bytes, flush: true);
  } on FileSystemException {
    return false;
  }
  final OpenResult result = await OpenFilex.open(file.path, type: contentType);
  return result.type == ResultType.done;
}
