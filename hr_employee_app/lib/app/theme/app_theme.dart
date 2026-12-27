import 'package:flutter/foundation.dart' show defaultTargetPlatform;
import 'package:flutter/services.dart';
import 'package:hr_employee_app/app/theme/app_colors.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_text_styles.dart';
import 'package:hr_employee_app/core/widgets/wide_framed_transitions.dart';
import 'package:material_ui/material_ui.dart';

/// Re-exported so a widget that imports this file to reach `context.palette`
/// also gets [AppPalette] and [AppColors] in scope.
///
/// This file is the theme barrel: one import gives a widget everything it
/// needs to style itself, instead of three that must be kept in step.
export 'package:hr_employee_app/app/theme/app_colors.dart';

/// Builds the light and dark [ThemeData].
///
/// Component styling lives here rather than on individual widgets, so a
/// button, card or input looks the same everywhere without each screen
/// repeating the decoration.
abstract final class AppTheme {
  static ThemeData get light => _build(isDark: false);

  static ThemeData get dark => _build(isDark: true);

  static ThemeData _build({required bool isDark}) {
    // As on the web (`html.theme-gold`): the scheme's primary is the deep
    // gold-brown that reads as text and icons on a card, and the gold fill
    // is applied explicitly to the filled button, switch, progress bar and
    // header band below. Gold itself is under 2:1 on white, so it cannot be
    // the scheme colour that every `colorScheme.primary` icon and link takes.
    final ColorScheme colorScheme = isDark
        ? const ColorScheme.dark(
            primary: Color(0xFFFFC85E),
            onPrimary: Color(0xFF3A2600),
            primaryContainer: Color(0xFF493A20),
            onPrimaryContainer: Color(0xFFFFDF95),
            secondary: AppColors.goldBright,
            secondaryContainer: Color(0xFF493A20),
            onSecondaryContainer: Color(0xFFFFDF95),
            surface: AppColors.darkSurface,
            onSurface: AppColors.darkTextPrimary,
            error: Color(0xFFFFB4A8),
          )
        : const ColorScheme.light(
            primary: AppColors.goldInk,
            onPrimary: Color(0xFFFFFFFF),
            primaryContainer: AppColors.primarySurface,
            onPrimaryContainer: Color(0xFF663E00),
            secondary: AppColors.goldDeep,
            secondaryContainer: AppColors.primarySurface,
            onSecondaryContainer: Color(0xFF663E00),
            surface: AppColors.surface,
            onSurface: AppColors.textPrimary,
            error: AppColors.error,
          );

    final AppPalette palette = isDark ? AppPalette.dark : AppPalette.light;

    // The type scale is merged onto Material's Typography *here*, rather
    // than being left to `ThemeData` to do internally.
    //
    // `ThemeData` merges whatever text theme it is handed onto Typography,
    // and that merge is what supplies the platform font family — Roboto on
    // Android, the system face on iOS. But a component theme (an AppBar
    // title, a button label, a dialog) takes a `TextStyle` verbatim, with no
    // such merge. Styling those slots straight from `AppTextStyles` would
    // skip Typography's platform fallbacks (used for glyphs the brand face
    // lacks) for exactly those strings.
    //
    // Doing the merge up front means every slot below is styled from a
    // text theme that already carries the family.
    final Typography typography = Typography.material2021(
      platform: defaultTargetPlatform,
      colorScheme: colorScheme,
    );
    final TextTheme textTheme = (isDark ? typography.white : typography.black)
        .merge(AppTextStyles.textTheme(isDark: isDark));

    final Color scaffoldBackground = isDark
        ? AppColors.darkScaffoldBackground
        : AppColors.scaffoldBackground;

    return ThemeData(
      useMaterial3: true,
      brightness: isDark ? Brightness.dark : Brightness.light,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: scaffoldBackground,
      textTheme: textTheme,
      fontFamily: AppTextStyles.fontFamily,
      extensions: <ThemeExtension<dynamic>>[palette],
      splashFactory: InkSparkle.splashFactory,

      appBarTheme: AppBarTheme(
        backgroundColor: scaffoldBackground,
        surfaceTintColor: Colors.transparent,
        foregroundColor: palette.textPrimary,
        elevation: 0,
        scrolledUnderElevation: 0.5,
        centerTitle: false,
        titleTextStyle: textTheme.titleLarge,
        systemOverlayStyle: isDark
            ? SystemUiOverlayStyle.light
            : SystemUiOverlayStyle.dark,
      ),

      pageTransitionsTheme: _framedTransitions(),
      cardTheme: CardThemeData(
        color: colorScheme.surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: AppRadius.card,
          side: BorderSide(color: palette.border),
        ),
      ),

      dividerTheme: DividerThemeData(
        color: palette.border,
        thickness: 1,
        space: 1,
      ),

      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: Size(double.infinity, AppSizes.buttonHeight),
          backgroundColor: AppColors.gold,
          foregroundColor: AppColors.onGold,
          // Grey rather than a faded primary: a pale gold reads as "loading",
          // and the two states must not be confused.
          disabledBackgroundColor: palette.border,
          disabledForegroundColor: palette.textTertiary,
          textStyle: textTheme.labelLarge,
          shape: RoundedRectangleBorder(borderRadius: AppRadius.button),
        ),
      ),

      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: Size(double.infinity, AppSizes.buttonHeight),
          foregroundColor: colorScheme.primary,
          side: BorderSide(color: palette.border),
          textStyle: textTheme.labelLarge,
          shape: RoundedRectangleBorder(borderRadius: AppRadius.button),
        ),
      ),

      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: colorScheme.primary,
          textStyle: textTheme.labelMedium,
          minimumSize: const Size(0, AppSizes.minTouchTarget),
          padding: EdgeInsets.symmetric(horizontal: AppSpacing.sm),
        ),
      ),

      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: isDark ? AppColors.darkSurfaceMuted : AppColors.surface,
        contentPadding: EdgeInsets.symmetric(
          horizontal: AppSpacing.lg,
          vertical: AppSpacing.md,
        ),
        hintStyle: textTheme.bodyMedium?.copyWith(color: palette.textTertiary),
        // Quiet icons: the label and hint carry the meaning, the icon only
        // marks the kind of field.
        prefixIconColor: palette.textTertiary,
        suffixIconColor: palette.textSecondary,
        labelStyle: textTheme.labelMedium,
        errorStyle: textTheme.bodySmall?.copyWith(color: palette.danger),
        border: OutlineInputBorder(
          borderRadius: AppRadius.field,
          borderSide: BorderSide(color: palette.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: AppRadius.field,
          borderSide: BorderSide(color: palette.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: AppRadius.field,
          borderSide: const BorderSide(color: AppColors.goldDeep, width: 1.5),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: AppRadius.field,
          borderSide: BorderSide(color: palette.danger),
        ),
        focusedErrorBorder: OutlineInputBorder(
          borderRadius: AppRadius.field,
          borderSide: BorderSide(color: palette.danger, width: 1.5),
        ),
        disabledBorder: OutlineInputBorder(
          borderRadius: AppRadius.field,
          borderSide: BorderSide(color: palette.border.withValues(alpha: 0.5)),
        ),
      ),

      // No `bottomNavigationBarTheme`: the shell uses the Material 3
      // `NavigationBar`, configured below. Styling the Material 2 widget as
      // well would be dead configuration that drifts out of step.
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: colorScheme.surface,
        surfaceTintColor: Colors.transparent,
        indicatorColor: isDark
            ? AppColors.gold.withValues(alpha: 0.25)
            : AppColors.primarySurface,
        elevation: 0,
        height: AppSizes.bottomNavHeight,
        labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
        labelTextStyle: WidgetStateProperty.resolveWith<TextStyle>((
          Set<WidgetState> states,
        ) {
          final bool selected = states.contains(WidgetState.selected);
          return AppTextStyles.labelSmall.copyWith(
            color: selected ? colorScheme.primary : palette.textTertiary,
            fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
          );
        }),
      ),

      chipTheme: ChipThemeData(
        backgroundColor: palette.surfaceMuted,
        // Without a colour of its own the label is painted white, unread on
        // the light chip.
        labelStyle: textTheme.labelSmall?.copyWith(
          color: colorScheme.onSurface,
        ),
        side: BorderSide.none,
        shape: RoundedRectangleBorder(borderRadius: AppRadius.chip),
        padding: EdgeInsets.symmetric(
          horizontal: AppSpacing.md,
          vertical: AppSpacing.xs,
        ),
      ),

      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: colorScheme.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: AppRadius.sheet),
        showDragHandle: true,
      ),

      dialogTheme: DialogThemeData(
        backgroundColor: colorScheme.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: AppRadius.card),
        titleTextStyle: textTheme.titleLarge,
        contentTextStyle: textTheme.bodyMedium,
      ),

      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: isDark ? AppColors.darkSurfaceMuted : AppColors.ink,
        contentTextStyle: textTheme.bodyMedium?.copyWith(color: Colors.white),
        shape: RoundedRectangleBorder(borderRadius: AppRadius.field),
        insetPadding: EdgeInsets.all(AppSpacing.lg),
      ),

      listTileTheme: ListTileThemeData(
        contentPadding: EdgeInsets.symmetric(horizontal: AppSpacing.lg),
        titleTextStyle: textTheme.titleSmall,
        subtitleTextStyle: textTheme.bodySmall,
        iconColor: palette.textSecondary,
        minVerticalPadding: AppSpacing.md,
      ),

      progressIndicatorTheme: ProgressIndicatorThemeData(
        color: AppColors.gold,
        linearTrackColor: palette.surfaceMuted,
        circularTrackColor: palette.surfaceMuted,
      ),

      tabBarTheme: TabBarThemeData(
        labelColor: colorScheme.primary,
        unselectedLabelColor: palette.textSecondary,
        labelStyle: AppTextStyles.titleSmall,
        unselectedLabelStyle: AppTextStyles.titleSmall.copyWith(
          fontWeight: FontWeight.w500,
        ),
        indicatorSize: TabBarIndicatorSize.tab,
        dividerColor: palette.border,
      ),

      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith<Color>(
          (Set<WidgetState> states) => Colors.white,
        ),
        trackColor: WidgetStateProperty.resolveWith<Color>(
          (Set<WidgetState> states) => states.contains(WidgetState.selected)
              ? AppColors.gold
              : palette.border,
        ),
      ),
    );
  }
}

/// Reads the semantic palette without repeating the lookup everywhere.
extension AppPaletteX on BuildContext {
  AppPalette get palette =>
      Theme.of(this).extension<AppPalette>() ?? AppPalette.light;
}

/// The platform's usual page transitions, each held to a readable width on
/// wide screens.
PageTransitionsTheme _framedTransitions() {
  final Map<TargetPlatform, PageTransitionsBuilder> defaults =
      const PageTransitionsTheme().builders;
  return PageTransitionsTheme(
    builders: <TargetPlatform, PageTransitionsBuilder>{
      for (final MapEntry<TargetPlatform, PageTransitionsBuilder> e
          in defaults.entries)
        e.key: WideFramedTransitions(e.value),
    },
  );
}
