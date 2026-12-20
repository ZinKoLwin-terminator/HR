import 'package:material_ui/material_ui.dart';

/// The application palette.
///
/// Colours are defined once here and consumed through [ThemeData] or the
/// [AppPalette] theme extension. Widgets must not hold literal colour values,
/// so that a brand change is a single-file edit.
abstract final class AppColors {
  // --- APEX Gold brand sheet -------------------------------------------
  // The same palette as the web app (`html.theme-gold` in
  // `ui/src/styles/_apex-design-system.scss`): gold fills with dark ink on
  // top, a warm off-white page, and a deeper brown for text and links that
  // has to read on white (gold itself is under 2:1 there).
  static const Color gold = Color(0xFFEDB436);
  static const Color goldBright = Color(0xFFF8C85B);
  static const Color goldDeep = Color(0xFFC18812);

  /// Ink on gold. Dark brown rather than black, as on the web ribbon.
  static const Color onGold = Color(0xFF302101);

  /// The web's coal, for the signed-out ground and other dark panels.
  static const Color coal = Color(0xFF29282B);
  static const Color coalDeep = Color(0xFF1F1E21);
  static const Color ink = Color(0xFF29272A);
  static const Color cloud = Color(0xFFF7F5F1);

  /// Gold as ink: icons and text on a white card (web `--apex-active`).
  static const Color goldInk = Color(0xFF855200);

  // Supporting hues, kept for tiles that need to be told apart from gold.
  static const Color steelBlue = Color(0xFF4F86B8);
  static const Color mistBlue = Color(0xFFA5C4DD);

  // --- Brand roles ----------------------------------------------------
  /// Primary actions and active states: APEX Gold.
  ///
  /// The two stops of the brand gradient: [primary] is its bottom and
  /// [primaryLight] its top, so a filled button and the header it sits
  /// under are the same colour family.
  static const Color primary = gold;
  static const Color primaryDark = goldDeep;
  static const Color primaryLight = goldBright;

  /// The solid colour behind a header band, under the gradient.
  static const Color brand = gold;

  /// Gold at a whisper, for selected rows and icon backplates.
  static const Color primarySurface = Color(0xFFFFF0CB);

  /// Gold used for highlights on a light card.
  static const Color accent = goldDeep;

  /// The pale end of the accent, for strokes that have to stay legible on
  /// the dark auth ground.
  static const Color accentLight = goldBright;

  /// Inline text links on white ("Forgot password?"): web `--apex-link`.
  static const Color link = Color(0xFF975D04);

  /// Section accent for personal details on the profile, where the other
  /// sections already use gold and the danger red.
  static const Color violet = Color(0xFF7449AD);

  /// The brand gradient, painted top to bottom behind a screen header.
  ///
  /// Two stops of gold, both light enough to carry [textOnPrimary] (dark
  /// ink) at either end: the band runs under the status bar, so a stop that
  /// went brown would leave the clock unreadable.
  static const List<Color> brandGradient = <Color>[goldBright, gold];

  /// The ground the signed-out screens are painted on.
  ///
  /// The web's dark banner (login, payroll) in coal with a warm brown
  /// shoulder, the same in both app themes: a translucent form panel needs a
  /// deep ground to read against, and gold is kept for the accents on it.
  static const List<Color> authGradient = <Color>[
    Color(0xFF3B2C10),
    coal,
    coalDeep,
  ];

  /// White ink for the dark auth ground and the splash, where
  /// [textOnPrimary] (dark, for gold) would vanish.
  static const Color onDark = Color(0xFFFFFFFF);

  // --- Neutrals -------------------------------------------------------
  static const Color scaffoldBackground = cloud;
  static const Color surface = Color(0xFFFFFFFF);
  static const Color surfaceMuted = Color(0xFFF6F5F3);
  static const Color border = Color(0xFFEAE5DC);
  static const Color divider = Color(0xFFF0ECE4);

  static const Color textPrimary = ink;
  static const Color textSecondary = Color(0xFF696361);
  static const Color textTertiary = Color(0xFF80776B);
  static const Color textOnPrimary = onGold;

  // --- Semantic -------------------------------------------------------
  static const Color success = Color(0xFF087557);
  static const Color successSurface = Color(0xFFDDF6EA);

  static const Color warning = Color(0xFFC77700);
  static const Color warningSurface = Color(0xFFFFF0CB);

  static const Color error = Color(0xFFB42318);
  static const Color errorSurface = Color(0xFFFDE7E4);

  static const Color info = Color(0xFF285F91);
  static const Color infoSurface = Color(0xFFDFEEFD);

  // --- Dark theme (web `html.dark`) -----------------------------------
  static const Color darkScaffoldBackground = Color(0xFF181719);
  static const Color darkSurface = Color(0xFF262528);
  static const Color darkSurfaceMuted = Color(0xFF343336);
  static const Color darkBorder = Color(0xFF413E3C);
  static const Color darkTextPrimary = Color(0xFFF5F1EB);
  static const Color darkTextSecondary = Color(0xFFC0B9B1);
  static const Color darkTextTertiary = Color(0xFFB7AFA7);

  /// Dark counterpart of [brandGradient]: the same gold, one step deeper so
  /// the band does not glare on a dark page. Still carries dark ink.
  static const List<Color> darkBrandGradient = <Color>[gold, goldDeep];

  /// Shadow used by raised cards. Kept very soft: the design brief calls for
  /// subtle elevation rather than heavy drop shadows.
  static const Color shadow = Color(0x14392500);

  /// Shadow for a surface that floats on the brand gradient rather than on
  /// the neutral scaffold, where [shadow] is too faint to separate the two.
  static const Color shadowRaised = Color(0x33392500);

  /// Shadow for a card that overlaps a coloured header.
  ///
  /// Between the other two: [shadow] leaves the card looking pasted onto
  /// the band, while [shadowRaised] - tuned for a panel on a full-screen
  /// gradient - reads as a hard shelf under a card that is mostly sitting
  /// on the neutral page.
  static const Color shadowLift = Color(0x1C392500);
}

/// Semantic colours that have no slot in [ColorScheme].
///
/// Exposed as a [ThemeExtension] so light and dark variants resolve
/// automatically and widgets never branch on brightness themselves.
@immutable
class AppPalette extends ThemeExtension<AppPalette> {
  const AppPalette({
    required this.success,
    required this.successSurface,
    required this.warning,
    required this.warningSurface,
    required this.info,
    required this.infoSurface,
    required this.danger,
    required this.dangerSurface,
    required this.textPrimary,
    required this.textSecondary,
    required this.textTertiary,
    required this.border,
    required this.surfaceMuted,
    required this.surface,
    required this.cloud,
    required this.divider,
    required this.primarySurface,
    required this.brandInk,
    required this.brandGradient,
  });

  static const AppPalette light = AppPalette(
    success: AppColors.success,
    successSurface: AppColors.successSurface,
    warning: AppColors.warning,
    warningSurface: AppColors.warningSurface,
    info: AppColors.info,
    infoSurface: AppColors.infoSurface,
    danger: AppColors.error,
    dangerSurface: AppColors.errorSurface,
    textPrimary: AppColors.textPrimary,
    textSecondary: AppColors.textSecondary,
    textTertiary: AppColors.textTertiary,
    border: AppColors.border,
    surfaceMuted: AppColors.surfaceMuted,
    surface: AppColors.surface,
    cloud: AppColors.cloud,
    divider: AppColors.divider,
    primarySurface: AppColors.primarySurface,
    brandInk: AppColors.goldInk,
    brandGradient: AppColors.brandGradient,
  );

  static const AppPalette dark = AppPalette(
    success: Color(0xFF86EBC3),
    successSurface: Color(0xFF183E34),
    warning: Color(0xFFFFD27A),
    warningSurface: Color(0xFF4A3A1C),
    info: Color(0xFFA9D1FB),
    infoSurface: Color(0xFF1F3549),
    danger: Color(0xFFFFB4A8),
    dangerSurface: Color(0xFF4D2420),
    textPrimary: AppColors.darkTextPrimary,
    textSecondary: AppColors.darkTextSecondary,
    textTertiary: AppColors.darkTextTertiary,
    border: AppColors.darkBorder,
    surfaceMuted: AppColors.darkSurfaceMuted,
    surface: AppColors.darkSurface,
    cloud: AppColors.darkSurfaceMuted,
    divider: AppColors.darkBorder,
    primarySurface: Color(0xFF493A20),
    brandInk: Color(0xFFFFC85E),
    brandGradient: AppColors.darkBrandGradient,
  );

  final Color success;
  final Color successSurface;
  final Color warning;
  final Color warningSurface;
  final Color info;
  final Color infoSurface;
  final Color danger;
  final Color dangerSurface;
  final Color textPrimary;
  final Color textSecondary;
  final Color textTertiary;
  final Color border;
  final Color surfaceMuted;

  /// Cards and sheets.
  final Color surface;

  /// A quiet fill on a card.
  final Color cloud;
  final Color divider;
  final Color primarySurface;

  /// The brand gold as ink: text and icons on a card.
  final Color brandInk;

  /// Stops of the brand gradient, from the top of the band to its bottom.
  final List<Color> brandGradient;

  @override
  AppPalette copyWith({
    Color? success,
    Color? successSurface,
    Color? warning,
    Color? warningSurface,
    Color? info,
    Color? infoSurface,
    Color? danger,
    Color? dangerSurface,
    Color? textPrimary,
    Color? textSecondary,
    Color? textTertiary,
    Color? border,
    Color? surfaceMuted,
    Color? surface,
    Color? cloud,
    Color? divider,
    Color? primarySurface,
    Color? brandInk,
    List<Color>? brandGradient,
  }) {
    return AppPalette(
      success: success ?? this.success,
      successSurface: successSurface ?? this.successSurface,
      warning: warning ?? this.warning,
      warningSurface: warningSurface ?? this.warningSurface,
      info: info ?? this.info,
      infoSurface: infoSurface ?? this.infoSurface,
      danger: danger ?? this.danger,
      dangerSurface: dangerSurface ?? this.dangerSurface,
      textPrimary: textPrimary ?? this.textPrimary,
      textSecondary: textSecondary ?? this.textSecondary,
      textTertiary: textTertiary ?? this.textTertiary,
      border: border ?? this.border,
      surfaceMuted: surfaceMuted ?? this.surfaceMuted,
      surface: surface ?? this.surface,
      cloud: cloud ?? this.cloud,
      divider: divider ?? this.divider,
      primarySurface: primarySurface ?? this.primarySurface,
      brandInk: brandInk ?? this.brandInk,
      brandGradient: brandGradient ?? this.brandGradient,
    );
  }

  @override
  AppPalette lerp(ThemeExtension<AppPalette>? other, double t) {
    if (other is! AppPalette) {
      return this;
    }
    return AppPalette(
      success: Color.lerp(success, other.success, t)!,
      successSurface: Color.lerp(successSurface, other.successSurface, t)!,
      warning: Color.lerp(warning, other.warning, t)!,
      warningSurface: Color.lerp(warningSurface, other.warningSurface, t)!,
      info: Color.lerp(info, other.info, t)!,
      infoSurface: Color.lerp(infoSurface, other.infoSurface, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
      dangerSurface: Color.lerp(dangerSurface, other.dangerSurface, t)!,
      textPrimary: Color.lerp(textPrimary, other.textPrimary, t)!,
      textSecondary: Color.lerp(textSecondary, other.textSecondary, t)!,
      textTertiary: Color.lerp(textTertiary, other.textTertiary, t)!,
      border: Color.lerp(border, other.border, t)!,
      surfaceMuted: Color.lerp(surfaceMuted, other.surfaceMuted, t)!,
      surface: Color.lerp(surface, other.surface, t)!,
      cloud: Color.lerp(cloud, other.cloud, t)!,
      divider: Color.lerp(divider, other.divider, t)!,
      primarySurface: Color.lerp(primarySurface, other.primarySurface, t)!,
      brandInk: Color.lerp(brandInk, other.brandInk, t)!,
      brandGradient: _lerpGradient(brandGradient, other.brandGradient, t),
    );
  }

  /// Interpolates two gradients stop by stop.
  ///
  /// Falls back to a straight swap at the halfway point when the two have a
  /// different number of stops, which is the only sane reading of "halfway
  /// between a two-stop and a three-stop gradient".
  static List<Color> _lerpGradient(List<Color> from, List<Color> to, double t) {
    if (from.length != to.length) {
      return t < 0.5 ? from : to;
    }
    return List<Color>.generate(
      from.length,
      (int i) => Color.lerp(from[i], to[i], t)!,
      growable: false,
    );
  }
}
