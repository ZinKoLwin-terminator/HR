import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:material_ui/material_ui.dart';

/// Tabs in a pill: the selected one fills with the brand colour. Drive it with
/// a [TabController] and pair it with a `TabBarView` to swipe between pages.
class AppPillTabs extends StatelessWidget {
  const AppPillTabs({
    required this.controller,
    required this.labels,
    super.key,
  });

  final TabController controller;
  final List<String> labels;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final TextStyle? label = Theme.of(context).textTheme.titleSmall;
    return Container(
      padding: EdgeInsets.all(AppSpacing.xs),
      decoration: BoxDecoration(
        color: palette.surface,
        borderRadius: AppRadius.chip,
        border: Border.all(color: palette.border),
      ),
      child: TabBar(
        controller: controller,
        dividerColor: Colors.transparent,
        indicatorSize: TabBarIndicatorSize.tab,
        splashBorderRadius: AppRadius.chip,
        indicator: BoxDecoration(
          color: scheme.primary,
          borderRadius: AppRadius.chip,
        ),
        labelColor: scheme.onPrimary,
        unselectedLabelColor: palette.textSecondary,
        labelStyle: label?.copyWith(fontWeight: FontWeight.w700),
        unselectedLabelStyle: label,
        tabs: <Widget>[
          for (final String text in labels) Tab(text: text, height: 40),
        ],
      ),
    );
  }
}
