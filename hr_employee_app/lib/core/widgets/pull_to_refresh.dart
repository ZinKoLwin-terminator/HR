import 'package:material_ui/material_ui.dart';

/// Pull-to-refresh for a screen whose content is a plain scrollable.
///
/// Wraps [RefreshIndicator] and swallows a failed reload: the screen's own
/// `AsyncValue` already keeps the last good data and surfaces the error, so
/// the gesture must not also throw an unhandled exception.
///
/// The [child] must be scrollable even when its content is short, so give it
/// `AlwaysScrollableScrollPhysics`.
class PullToRefresh extends StatelessWidget {
  const PullToRefresh({
    required this.onRefresh,
    required this.child,
    super.key,
  });

  final Future<void> Function() onRefresh;
  final Widget child;

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: () async {
      try {
        await onRefresh();
      } on Object {
        // Shown by the screen's AsyncValueView.
      }
    },
    child: child,
  );
}
