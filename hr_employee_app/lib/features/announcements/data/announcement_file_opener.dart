import 'dart:typed_data';

import 'package:hr_employee_app/features/announcements/data/announcement_file_opener_web.dart'
    if (dart.library.io) 'package:hr_employee_app/features/announcements/data/announcement_file_opener_io.dart'
    as impl;

/// Opens a downloaded announcement file in a viewer app. False when nothing
/// could open it (or the host cannot, as in a browser build).
Future<bool> openAnnouncementFile({
  required int fileId,
  required String fileName,
  required String contentType,
  required Uint8List bytes,
}) => impl.openAnnouncementFile(
  fileId: fileId,
  fileName: fileName,
  contentType: contentType,
  bytes: bytes,
);
