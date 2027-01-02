import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/app_router.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/app/theme/theme_mode_controller.dart';
import 'package:hr_employee_app/core/constants/app_constants.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/l10n/day_first_localizations.dart';
import 'package:hr_employee_app/core/network/offline_cache.dart';
import 'package:hr_employee_app/core/widgets/responsive_layout.dart';
import 'package:hr_employee_app/features/app_lock/app_lock.dart';
import 'package:hr_employee_app/features/notifications/presentation/providers/push_coordinator.dart';
import 'package:material_ui/material_ui.dart';

/// The application widget.
///
/// Three responsibilities and no more: establish the responsive scale, apply
/// the theme, and hand navigation to the router.
class HrEmployeeApp extends ConsumerWidget {
  const HrEmployeeApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final GoRouter router = ref.watch(routerProvider);
    ref.watch(pushCoordinatorProvider);

    return ScreenUtilInit(
      designSize: AppSizes.designSize,
      minTextAdapt: true,
      // False because the app is phone-first; allowing split-screen scaling
      // would distort the fixed-height controls.
      splitScreenMode: false,
      builder: (BuildContext context, Widget? child) {
        // On a tablet the phone scale would blow every size up, so the scale
        // is pinned and the content is held to a centred column instead.
        ResponsiveLayout.pinScaleForTablet(context);
        return MaterialApp.router(
          title: AppConstants.appName,
          debugShowCheckedModeBanner: false,
          routerConfig: router,
          scaffoldMessengerKey: appMessengerKey,
          // Date pickers write day/month/year, like the rest of the app.
          localizationsDelegates: const <LocalizationsDelegate<dynamic>>[
            DayFirstMaterialLocalizations.delegate,
          ],
          theme: AppTheme.light,
          darkTheme: AppTheme.dark,
          themeMode: ref.watch(themeModeProvider),
          builder: (BuildContext context, Widget? routedChild) {
            return AppLanguageScope(
              language: ref.watch(appLanguageProvider),
              child: _TextScaleGuard(
                child: ResponsiveLayout(
                  child: AppLockGate(
                    child: _OfflineBar(child: routedChild ?? const SizedBox()),
                  ),
                ),
              ),
            );
          },
        );
      },
    );
  }
}

/// A line under the app while saved answers stand in for the server's.
class _OfflineBar extends ConsumerWidget {
  const _OfflineBar({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final bool isOffline = ref.watch(offlineNoticeProvider);
    return Column(
      children: <Widget>[
        Expanded(
          child: MediaQuery.removePadding(
            context: context,
            removeBottom: isOffline,
            child: child,
          ),
        ),
        if (isOffline)
          Material(
            color: context.palette.warningSurface,
            child: SafeArea(
              top: false,
              child: Padding(
                padding: EdgeInsets.all(AppSpacing.sm),
                child: Center(
                  heightFactor: 1,
                  child: Text(
                    context.tr('Offline. Showing what was saved earlier.'),
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}

/// Clamps the system text scale.
///
/// Honouring the user's font-size setting is required for accessibility, but
/// an unbounded scale breaks fixed-height rows and the bottom navigation
/// labels. Clamping to 1.3 keeps large-text users supported without the
/// layout collapsing.
class _TextScaleGuard extends StatelessWidget {
  const _TextScaleGuard({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final MediaQueryData media = MediaQuery.of(context);

    return MediaQuery(
      data: media.copyWith(
        textScaler: media.textScaler.clamp(
          minScaleFactor: 0.9,
          maxScaleFactor: 1.3,
        ),
      ),
      child: child,
    );
  }
}
