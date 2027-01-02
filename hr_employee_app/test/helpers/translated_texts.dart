/// The text literals handed to `context.tr(...)` in [source], with the parts
/// of a text split over lines joined.
Iterable<String> translatedTexts(String source) sync* {
  const String one = r"""(?:'[^']*'|"[^"]*")""";
  final RegExp literal = RegExp('$one(?:\\s+$one)*');
  final RegExp part = RegExp(one);
  for (final Match call in 'context.tr('.allMatches(source)) {
    int end = call.end;
    for (int depth = 1; depth > 0; end++) {
      depth += switch (source[end]) {
        '(' => 1,
        ')' => -1,
        _ => 0,
      };
    }
    // The values for the placeholders are no texts of their own.
    final String text = source
        .substring(call.end, end - 1)
        .split('<Object>')[0];
    for (final Match m in literal.allMatches(text)) {
      yield part
          .allMatches(m[0]!)
          .map((Match p) => p[0]!.substring(1, p[0]!.length - 1))
          .join();
    }
  }
}
