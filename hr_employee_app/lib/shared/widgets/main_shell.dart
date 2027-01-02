import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/config/app_config.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/widgets/mock_data_banner.dart';
import 'package:hr_employee_app/core/widgets/responsive_layout.dart';
import 'package:hr_employee_app/core/widgets/wide_detail.dart';
import 'package:hr_employee_app/features/attendance/presentation/screens/attendance_detail_screen.dart';
import 'package:hr_employee_app/features/leave/presentation/screens/leave_detail_screen.dart';
import 'package:hr_employee_app/features/payslip/presentation/screens/payslip_detail_screen.dart';
import 'package:material_ui/material_ui.dart';

/// The tab bar chrome that wraps the main screens: four tabs and a raised
/// centre button that opens the Services hub.
///
/// Holds no feature state: the shell is given to it by `GoRouter`, and each
/// branch keeps its own navigation stack.
class MainShell extends ConsumerWidget {
  const MainShell({required this.shell, super.key});

  final StatefulNavigationShell shell;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AppConfig config = ref.watch(appConfigProvider);

    final bool wide = ResponsiveLayout.isWide(context);

    final Widget content = Column(
      children: <Widget>[
        if (config.useMockData)
          const SafeArea(bottom: false, child: MockDataBanner(compact: true)),
        // The banner has taken the status-bar inset; without this every tab
        // whose header pads for the status bar would pad for it twice.
        // The Builder gives the insets left inside the Scaffold's body: with
        // those outside it, a tab would make room for the keyboard twice.
        Expanded(
          child: Builder(
            builder: (BuildContext context) => MediaQuery.removePadding(
              context: context,
              removeTop: config.useMockData,
              child: shell,
            ),
          ),
        ),
      ],
    );

    // Wide landscape: a side rail replaces the bottom bar.
    if (wide) {
      return Scaffold(
        body: Row(
          children: <Widget>[
            _SideRail(currentIndex: shell.currentIndex, onSelect: _onSelect),
            VerticalDivider(width: 1, color: context.palette.border),
            Expanded(
              child: _WideBody(shell: shell, content: content),
            ),
          ],
        ),
      );
    }

    return Scaffold(
      body: content,
      bottomNavigationBar: _BottomNavigation(
        currentIndex: shell.currentIndex,
        onSelect: _onSelect,
        onCentre: () => _onSelect(_Branch.services),
      ),
    );
  }

  /// Switches branch, or pops to the branch root when the active tab is
  /// tapped again — the behaviour users expect from a tab bar.
  void _onSelect(int index) {
    shell.goBranch(index, initialLocation: index == shell.currentIndex);
  }
}

/// Branch indexes, in the order `app_router.dart` declares them.
abstract final class _Branch {
  static const int home = 0;
  static const int attendance = 1;
  static const int leave = 2;
  // 3 is Payslip: reached from the dashboard and the Services hub, with no
  // tab of its own.
  static const int profile = 4;
  static const int services = 5;
}

/// What sits right of the rail in the wide layout.
///
/// Home lays itself out in two panes. Attendance, Leave and Payslip are a
/// list with the chosen item's detail beside it. Other tabs are a single
/// column, held to a readable width.
class _WideBody extends ConsumerWidget {
  const _WideBody({required this.shell, required this.content});

  final StatefulNavigationShell shell;
  final Widget content;

  static const double _listWidth = 420;

  /// Tabs that are a list with a detail pane.
  static const Set<int> _masterDetail = <int>{1, 2, 3};

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final int index = shell.currentIndex;
    if (index == _Branch.home) {
      return content;
    }
    if (!_masterDetail.contains(index)) {
      return Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 760),
          child: content,
        ),
      );
    }

    final WideDetail? picked = ref.watch(wideDetailProvider);
    final WideDetail? detail = picked != null && picked.branch == index
        ? picked
        : null;

    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints box) {
        final MediaQueryData media = MediaQuery.of(context);
        final double detailWidth = box.maxWidth - _listWidth - 1;

        MediaQueryData sized(double width) =>
            media.copyWith(size: Size(width, media.size.height));

        return Row(
          children: <Widget>[
            SizedBox(
              width: _listWidth,
              child: MediaQuery(data: sized(_listWidth), child: content),
            ),
            VerticalDivider(width: 1, color: context.palette.border),
            Expanded(
              child: MediaQuery(
                data: sized(detailWidth),
                child: detail == null
                    ? _DetailPlaceholder()
                    : KeyedSubtree(
                        key: ValueKey<String>(detail.key),
                        child: EmbeddedDetail(child: _detailScreen(detail)),
                      ),
              ),
            ),
          ],
        );
      },
    );
  }

  Widget _detailScreen(WideDetail d) {
    switch (d.routeName) {
      case RouteNames.leaveDetail:
        return LeaveDetailScreen(
          leaveRequestId: d.params[RouteParams.leaveRequestId]!,
        );
      case RouteNames.attendanceDetail:
        return AttendanceDetailScreen(
          attendanceId: d.params[RouteParams.attendanceId]!,
        );
      default:
        return PayslipDetailScreen(payslipId: d.params[RouteParams.payslipId]!);
    }
  }
}

class _DetailPlaceholder extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    return ColoredBox(
      color: Theme.of(context).scaffoldBackgroundColor,
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Icon(
              Icons.touch_app_outlined,
              size: 40,
              color: palette.textTertiary,
            ),
            const SizedBox(height: 12),
            Text(
              context.tr('Select an item to see its details'),
              style: Theme.of(context).textTheme.bodyMedium
                  ?.copyWith(color: palette.textTertiary),
            ),
          ],
        ),
      ),
    );
  }
}

/// The wide layout's navigation: the same destinations as the bottom bar,
/// Services included, down the left edge.
class _SideRail extends StatelessWidget {
  const _SideRail({required this.currentIndex, required this.onSelect});

  final int currentIndex;
  final ValueChanged<int> onSelect;

  static const List<_NavItem> _items = <_NavItem>[
    ..._BottomNavigation._left,
    ..._BottomNavigation._right,
    _NavItem(
      branch: _Branch.services,
      label: 'Services',
      icon: Icons.apps_outlined,
      selectedIcon: Icons.apps_rounded,
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final int selected = _items.indexWhere(
      (_NavItem item) => item.branch == currentIndex,
    );

    return NavigationRail(
      backgroundColor: palette.surface,
      labelType: NavigationRailLabelType.all,
      selectedIndex: selected < 0 ? null : selected,
      onDestinationSelected: (int i) => onSelect(_items[i].branch),
      destinations: <NavigationRailDestination>[
        for (final _NavItem item in _items)
          NavigationRailDestination(
            icon: Icon(item.icon),
            selectedIcon: Icon(item.selectedIcon),
            label: Text(context.tr(item.label)),
          ),
      ],
    );
  }
}

class _BottomNavigation extends StatelessWidget {
  const _BottomNavigation({
    required this.currentIndex,
    required this.onSelect,
    required this.onCentre,
  });

  final int currentIndex;
  final ValueChanged<int> onSelect;

  /// The centre button opens the Services page, a branch with no tab of its own.
  final VoidCallback onCentre;

  static const List<_NavItem> _left = <_NavItem>[
    _NavItem(
      branch: _Branch.home,
      label: 'Home',
      icon: Icons.home_outlined,
      selectedIcon: Icons.home_rounded,
    ),
    _NavItem(
      branch: _Branch.attendance,
      label: 'Attendance',
      icon: Icons.schedule_outlined,
      selectedIcon: Icons.schedule_rounded,
    ),
  ];

  static const List<_NavItem> _right = <_NavItem>[
    _NavItem(
      branch: _Branch.leave,
      label: 'Leave',
      icon: Icons.event_available_outlined,
      selectedIcon: Icons.event_available_rounded,
    ),
    _NavItem(
      branch: _Branch.profile,
      label: 'Profile',
      icon: Icons.person_outline_rounded,
      selectedIcon: Icons.person_rounded,
    ),
  ];

  /// How far the centre button rises above the bar.
  static const double _rise = 20;
  static const double _barHeight = 64;
  static const double _centreSize = 60;

  Widget _tab(_NavItem item) => Expanded(
    child: _NavButton(
      item: item,
      isSelected: item.branch == currentIndex,
      onTap: () => onSelect(item.branch),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;

    // Full width and flush with the bottom edge; the bar's colour runs on
    // under the home indicator. The centre button rises above it.
    return Stack(
      clipBehavior: Clip.none,
      alignment: Alignment.topCenter,
      children: <Widget>[
        Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            // Room for the part of the centre button above the bar.
            const SizedBox(height: _rise),
            DecoratedBox(
              decoration: BoxDecoration(
                color: palette.surface,
                // Rounded shoulders either side of the raised button.
                borderRadius: const BorderRadius.vertical(
                  top: Radius.circular(24),
                ),
                border: Border(top: BorderSide(color: palette.border)),
                boxShadow: const <BoxShadow>[
                  BoxShadow(
                    color: AppColors.shadow,
                    blurRadius: 16,
                    offset: Offset(0, -4),
                  ),
                ],
              ),
              child: SafeArea(
                top: false,
                child: SizedBox(
                  height: _barHeight,
                  child: Row(
                    children: <Widget>[
                      ..._left.map(_tab),
                      // Room for the centre button.
                      const SizedBox(width: _centreSize + 16),
                      ..._right.map(_tab),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
        Positioned(
          top: 0,
          child: _CentreButton(
            size: _centreSize,
            ringColor: palette.surface,
            isSelected: currentIndex == _Branch.services,
            onTap: onCentre,
          ),
        ),
      ],
    );
  }
}

/// The raised navy circle in the middle of the bar. It opens Services.
class _CentreButton extends StatelessWidget {
  const _CentreButton({
    required this.size,
    required this.ringColor,
    required this.isSelected,
    required this.onTap,
  });

  final double size;

  /// The bar's colour, drawn as a ring so the button looks set into it.
  final Color ringColor;
  final bool isSelected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final String label = context.tr('Services');

    return Semantics(
      button: true,
      selected: isSelected,
      label: label,
      child: ExcludeSemantics(
        child: Tooltip(
          message: label,
          child: Container(
            height: size,
            width: size,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              border: Border.all(color: ringColor, width: 4),
              gradient: const LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: <Color>[AppColors.goldBright, AppColors.brand],
              ),
              boxShadow: <BoxShadow>[
                BoxShadow(
                  color: AppColors.brand.withValues(alpha: 0.35),
                  blurRadius: 14,
                  offset: const Offset(0, 6),
                ),
              ],
            ),
            child: Material(
              color: Colors.transparent,
              shape: const CircleBorder(),
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onTap: onTap,
                child: Icon(
                  // Four rounded squares, as on the reference bar.
                  isSelected ? Icons.apps_rounded : Icons.apps_outlined,
                  size: AppSizes.iconMd + 4,
                  color: AppColors.textOnPrimary,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// One tab: icon over its label, in the brand colour when selected.
class _NavButton extends StatelessWidget {
  const _NavButton({
    required this.item,
    required this.isSelected,
    required this.onTap,
  });

  final _NavItem item;
  final bool isSelected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final Color ink = isSelected ? palette.brandInk : palette.textTertiary;
    final String label = context.tr(item.label);

    return Semantics(
      button: true,
      selected: isSelected,
      label: label,
      child: ExcludeSemantics(
        child: InkResponse(
          onTap: onTap,
          radius: 32,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: <Widget>[
              Icon(
                isSelected ? item.selectedIcon : item.icon,
                size: AppSizes.iconMd + 2,
                color: ink,
              ),
              const SizedBox(height: 2),
              Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: ink,
                  fontWeight: isSelected ? FontWeight.w800 : FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _NavItem {
  const _NavItem({
    required this.branch,
    required this.label,
    required this.icon,
    required this.selectedIcon,
  });

  final int branch;
  final String label;
  final IconData icon;
  final IconData selectedIcon;
}
