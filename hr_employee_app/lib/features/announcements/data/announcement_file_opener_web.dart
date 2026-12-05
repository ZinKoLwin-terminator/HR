import 'dart:typed_data';

/// The browser build (for UI review only) opens no files.
Future<bool> openAnnouncementFile({
  required int fileId,
  required String fileName,
  required String contentType,
  required Uint8List bytes,
}) async => false;
