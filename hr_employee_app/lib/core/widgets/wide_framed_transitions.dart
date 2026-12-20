import 'package:flutter/widgets.dart';
import 'package:hr_employee_app/core/widgets/responsive_layout.dart';

/// Holds full-screen pages pushed over the tabs (details, forms) to a
/// readable width in the wide layout, then animates them as [inner] would.
///
/// Only the root navigator's named pages are framed: the tabs' own navigator,
/// which carries the lists and the two-pane dashboard, is left alone, as is
/// the unnamed route that holds the tab shell.
class WideFramedTransitions extends PageTransitionsBuilder {
  const WideFramedTransitions(this.inner);

  final PageTransitionsBuilder inner;

  static const double _maxWidth = 760;

  @override
  Widget buildTransitions<T>(
    PageRoute<T> route,
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    Widget framed = child;
    final bool isRoot =
        Navigator.of(context) == Navigator.of(context, rootNavigator: true);
    if (isRoot &&
        route.settings.name != null &&
        ResponsiveLayout.isWide(context)) {
      final MediaQueryData media = MediaQuery.of(context);
      final double width = media.size.width < _maxWidth
          ? media.size.width
          : _maxWidth;
      framed = Center(
        child: SizedBox(
          width: width,
          child: MediaQuery(
            data: media.copyWith(size: Size(width, media.size.height)),
            child: child,
          ),
        ),
      );
    }
    return inner.buildTransitions<T>(
      route,
      context,
      animation,
      secondaryAnimation,
      framed,
    );
  }
}
