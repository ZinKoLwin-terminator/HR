import 'dart:js_interop';
import 'dart:typed_data';

import 'package:web/web.dart' as web;

/// The browser build (for UI review) saves the file through the browser's own
/// download, which opens or stores it as the browser is set up to.
Future<bool> openAnnouncementFile({
  required int fileId,
  required String fileName,
  required String contentType,
  required Uint8List bytes,
}) async {
  try {
    final web.Blob blob = web.Blob(
      <JSAny>[bytes.toJS].toJS,
      web.BlobPropertyBag(type: contentType),
    );
    final String url = web.URL.createObjectURL(blob);
    final web.HTMLAnchorElement link =
        web.document.createElement('a') as web.HTMLAnchorElement
          ..href = url
          ..download = fileName
          ..style.display = 'none';
    web.document.body?.append(link);
    link.click();
    link.remove();
    web.URL.revokeObjectURL(url);
    return true;
  } on Object {
    return false;
  }
}
