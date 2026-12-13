import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/core/providers/protected_photo_providers.dart';
import 'package:material_ui/material_ui.dart';

/// A profile photo the API serves only with the bearer token.
///
/// Shows [fallback] (the initials) while the bytes load and whenever they
/// cannot be shown: no photo, a 404 or 401, no network, or bytes that do not
/// decode. The user never sees a broken image or an error.
class ProtectedPhotoImage extends ConsumerWidget {
  const ProtectedPhotoImage({
    required this.path,
    required this.fallback,
    super.key,
    this.width,
    this.height,
    this.fit = BoxFit.cover,
  });

  /// The `/api/v1/...` path from `profilePhotoUrl`.
  final String path;
  final Widget fallback;
  final double? width;
  final double? height;
  final BoxFit fit;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return switch (ref.watch(protectedPhotoProvider(path.trim()))) {
      AsyncData<Uint8List?>(:final Uint8List value) => Image.memory(
        value,
        width: width,
        height: height,
        fit: fit,
        gaplessPlayback: true,
        excludeFromSemantics: true,
        errorBuilder: (_, _, _) => fallback,
      ),
      _ => fallback,
    };
  }
}
