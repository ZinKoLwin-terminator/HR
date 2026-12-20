import 'package:hr_employee_app/app/theme/app_colors.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:material_ui/material_ui.dart';

/// The APEX mark: a gold hexagon framing a gold figure over two rising
/// chevrons, the same logo the web app shows in its header
/// (`ui/public/brand/apex-core-logo-light.svg` and `-dark.svg`).
///
/// Painted from that SVG's 512-unit grid rather than loaded as an image, so
/// it is sharp at every size and needs no SVG dependency. The same painter
/// renders the launcher icons (see `test/tool/generate_brand_icons_test.dart`),
/// so the icon on the home screen and the logo inside the app cannot drift
/// apart.
///
/// Below [_compactBelow] logical pixels the inner hairline hexagon stops
/// reading, so the mark drops it and thickens the frame.
class AppLogo extends StatelessWidget {
  const AppLogo({
    super.key,
    this.size = 64,
    this.isOnDark = false,
    this.isOnGold = false,
  });

  final double size;

  /// The web's dark-page variant (cream inner strokes) for the dark auth
  /// ground; the light-page variant (ink inner strokes) elsewhere.
  final bool isOnDark;

  /// The mark drawn in dark ink, for the gold auth header of the light theme.
  final bool isOnGold;

  static const double _compactBelow = 28;

  @override
  Widget build(BuildContext context) {
    final ApexMarkStyle style;
    if (size < _compactBelow) {
      style = ApexMarkStyle.favicon;
    } else {
      style = isOnGold
          ? ApexMarkStyle.onGold
          : isOnDark
          ? ApexMarkStyle.onDark
          : ApexMarkStyle.onLight;
    }

    return Semantics(
      label: 'Apex HRMS',
      image: true,
      child: SizedBox.square(
        dimension: size,
        child: CustomPaint(painter: ApexMarkPainter(style)),
      ),
    );
  }
}

/// The renderings of the mark.
enum ApexMarkStyle {
  /// The web's light-page logo: gold frame, ink inner hexagon and chevron.
  onLight,

  /// The web's dark-page logo: gold frame, cream inner hexagon and chevron.
  onDark,

  /// The mark in dark ink with cream inner strokes, for a gold ground.
  onGold,

  /// White square carrying the [onLight] mark: the launcher icon.
  appIcon,

  /// [appIcon] with the mark shrunk into the safe zone a maskable
  /// (adaptive) icon may be cropped to.
  appIconMaskable,

  /// Rounded white tile with the compact mark, for 16-32px.
  favicon,
}

/// Paints the mark in a square, from the 512-unit grid of the web logo.
class ApexMarkPainter extends CustomPainter {
  const ApexMarkPainter(this.style);

  final ApexMarkStyle style;

  /// The drawn extent of the mark inside its 512 grid is 402 x 466; the
  /// icons scale by that height so the mark fills its tile.
  static const double _markHeight = 466;

  static const Color _creamInk = Color(0xFFFFF0CB);

  @override
  void paint(Canvas canvas, Size size) {
    final double side = size.shortestSide;
    canvas.translate((size.width - side) / 2, (size.height - side) / 2);

    switch (style) {
      case ApexMarkStyle.onLight:
        _paintMark(canvas, side / 512, ink: AppColors.ink);
      case ApexMarkStyle.onDark:
        _paintMark(canvas, side / 512, ink: _creamInk);
      case ApexMarkStyle.onGold:
        _paintMark(canvas, side / 512, ink: _creamInk, gold: AppColors.onGold);
      case ApexMarkStyle.appIcon:
        _paintIcon(canvas, side, markFraction: 0.80);
      case ApexMarkStyle.appIconMaskable:
        _paintIcon(canvas, side, markFraction: 0.58);
      case ApexMarkStyle.favicon:
        _paintFavicon(canvas, side);
    }
  }

  /// White ground, mark centred so that its height is [markFraction] of the
  /// side.
  void _paintIcon(Canvas canvas, double side, {required double markFraction}) {
    canvas.drawRect(
      Rect.fromLTWH(0, 0, side, side),
      Paint()..color = AppColors.surface,
    );
    final double unit = side * markFraction / _markHeight;
    canvas
      ..save()
      ..translate((side - 512 * unit) / 2, (side - 512 * unit) / 2);
    _paintMark(canvas, unit, ink: AppColors.ink);
    canvas.restore();
  }

  /// The mark on a rounded white tile, without the hairline hexagon.
  void _paintFavicon(Canvas canvas, double side) {
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromLTWH(0, 0, side, side),
        Radius.circular(side * 0.22),
      ),
      Paint()
        ..isAntiAlias = true
        ..color = AppColors.surface,
    );
    final double unit = side * 0.84 / _markHeight;
    canvas
      ..save()
      ..translate((side - 512 * unit) / 2, (side - 512 * unit) / 2);
    _paintMark(canvas, unit, ink: AppColors.ink, isCompact: true);
    canvas.restore();
  }

  /// `apex-core-logo-light.svg` / `apex-core-logo-dark.svg`, point for point.
  void _paintMark(
    Canvas canvas,
    double unit, {
    required Color ink,
    Color gold = AppColors.gold,
    bool isCompact = false,
  }) {
    canvas.drawPath(
      _hexagon(unit, 256, 23, 457, 139.5, 372.5, 489, 55),
      _stroke(gold, (isCompact ? 26 : 13) * unit),
    );
    if (!isCompact) {
      canvas.drawPath(
        _hexagon(unit, 256, 56, 428, 156, 356, 456, 84),
        _stroke(ink, 5 * unit),
      );
    }
    canvas
      ..drawCircle(
        Offset(256 * unit, 179 * unit),
        33 * unit,
        Paint()
          ..isAntiAlias = true
          ..color = gold,
      )
      ..drawPath(_chevron(unit, 162, 320, 256, 248), _stroke(gold, 31 * unit))
      ..drawPath(_chevron(unit, 126, 383, 256, 284), _stroke(ink, 30 * unit));
  }

  /// A pointy-top hexagon: apex at ([cx], [top]), right edge at [right]
  /// from [upper] to [lower], base at ([cx], [bottom]), left edge at [left].
  static Path _hexagon(
    double unit,
    double cx,
    double top,
    double right,
    double upper,
    double lower,
    double bottom,
    double left,
  ) {
    return Path()
      ..moveTo(cx * unit, top * unit)
      ..lineTo(right * unit, upper * unit)
      ..lineTo(right * unit, lower * unit)
      ..lineTo(cx * unit, bottom * unit)
      ..lineTo(left * unit, lower * unit)
      ..lineTo(left * unit, upper * unit)
      ..close();
  }

  /// A chevron from (x, foot) up to (cx, apex) and down to the mirror.
  static Path _chevron(
    double unit,
    double x,
    double foot,
    double cx,
    double apex,
  ) {
    return Path()
      ..moveTo(x * unit, foot * unit)
      ..lineTo(cx * unit, apex * unit)
      ..lineTo((2 * cx - x) * unit, foot * unit);
  }

  static Paint _stroke(Color color, double width) {
    return Paint()
      ..isAntiAlias = true
      ..style = PaintingStyle.stroke
      ..strokeWidth = width
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..color = color;
  }

  @override
  bool shouldRepaint(ApexMarkPainter oldDelegate) => oldDelegate.style != style;
}

/// The full white Apex HRMS lockup — mark over the APEX wordmark and HRMS
/// rule — for the dark splash.
///
/// An image rather than painted, because the wordmark is set in a serif the
/// app does not bundle.
class AppWordmark extends StatelessWidget {
  const AppWordmark({super.key, this.width = 220});

  final double width;

  static const String _asset = 'assets/images/apex_hrms_logo_white.png';

  @override
  Widget build(BuildContext context) {
    // The source is 2408px wide; decode it at the size it is shown rather
    // than holding a ~20MB bitmap for a screen that lasts a second.
    final double pixelRatio = MediaQuery.devicePixelRatioOf(context);

    return Image.asset(
      _asset,
      width: width,
      cacheWidth: (width * pixelRatio).round(),
      fit: BoxFit.contain,
      filterQuality: FilterQuality.medium,
      semanticLabel: 'Apex HRMS',
    );
  }
}

/// Logo, product name and an optional strapline, used on the auth screens.
class AppBrandHeader extends StatelessWidget {
  const AppBrandHeader({
    required this.title,
    super.key,
    this.subtitle,
    this.showLogo = true,
  });

  final String title;
  final String? subtitle;
  final bool showLogo;

  @override
  Widget build(BuildContext context) {
    final TextTheme textStyles = Theme.of(context).textTheme;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        if (showLogo) ...<Widget>[const AppLogo(), Gap.xl],
        Text(title, style: textStyles.headlineLarge),
        if (subtitle != null) ...<Widget>[
          Gap.sm,
          Text(subtitle!, style: textStyles.bodyMedium),
        ],
      ],
    );
  }
}
