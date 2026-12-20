import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';

/// Keeps the phone design usable on tablets and other wide windows.
///
/// A tablet is not given a stretched phone layout: the app is held to a
/// centred column, and the screenutil scale is pinned so sizes stay close to
/// the phone's instead of growing with the width.
class ResponsiveLayout extends StatelessWidget {
  const ResponsiveLayout({required this.child, super.key});

  final Widget child;

  /// Shortest side, in logical pixels, from which a device counts as a tablet.
  static const double tabletBreakpoint = 600;

  /// Widest the app content grows to in portrait.
  static const double maxContentWidth = 600;

  /// Window width from which landscape tablets get the wide layout.
  static const double wideBreakpoint = 840;

  /// Widest the app content grows to in the wide layout.
  static const double maxWideContentWidth = 1200;

  /// Whether the app is showing the wide, side-navigation layout.
  static bool isWide(BuildContext context) {
    final Size size = MediaQuery.sizeOf(context);
    return size.width >= wideBreakpoint && size.width > size.height;
  }

  /// Width the screenutil scale is computed against on a tablet.
  static const double _tabletScaleWidth = 430;

  /// Whether the physical screen is a tablet, read before the app is built.
  static bool isTabletDevice() {
    final Iterable<ui.FlutterView> views = ui.PlatformDispatcher.instance.views;
    if (views.isEmpty) return false;
    final ui.FlutterView view = views.first;
    return view.physicalSize.shortestSide / view.devicePixelRatio >=
        tabletBreakpoint;
  }

  /// Re-points screenutil at a phone-sized canvas when the window is wide.
  ///
  /// Call from the screenutil builder, which runs right after it configures
  /// itself from the real window.
  static void pinScaleForTablet(BuildContext context) {
    final MediaQueryData data = MediaQueryData.fromView(View.of(context));
    if (data.size.shortestSide < tabletBreakpoint) return;
    ScreenUtil.configure(
      data: data.copyWith(
        size: const Size(_tabletScaleWidth, _tabletScaleWidth * 844 / 390),
      ),
      designSize: AppSizes.designSize,
      splitScreenMode: false,
      minTextAdapt: true,
    );
  }

  @override
  Widget build(BuildContext context) {
    final MediaQueryData media = MediaQuery.of(context);
    final bool wide = isWide(context);
    final double cap = wide ? maxWideContentWidth : maxContentWidth;
    if (media.size.width <= cap) return child;

    final double width = math.min(media.size.width, cap);
    return ColoredBox(
      color: const Color(0xFF000000).withValues(alpha: 0.04),
      child: Align(
        child: SizedBox(
          width: width,
          child: MediaQuery(
            data: media.copyWith(size: Size(width, media.size.height)),
            child: ClipRect(child: child),
          ),
        ),
      ),
    );
  }
}
