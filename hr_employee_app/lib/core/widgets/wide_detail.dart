import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/core/widgets/responsive_layout.dart';
import 'package:material_ui/material_ui.dart';

/// A detail page chosen from a list while the wide layout is showing: the
/// route it stands for, the tab it was chosen on, and its path parameters.
@immutable
class WideDetail {
  const WideDetail({
    required this.branch,
    required this.routeName,
    required this.params,
  });

  final int branch;
  final String routeName;
  final Map<String, String> params;

  String get key => '$routeName/${params.values.join('/')}';
}

class WideDetailController extends Notifier<WideDetail?> {
  @override
  WideDetail? build() => null;

  // Riverpod 3 notifiers expose `state` for the owner only, hence methods.
  void show(WideDetail? detail) => state = detail;
}

/// The detail shown beside the list in the wide layout, if any.
final NotifierProvider<WideDetailController, WideDetail?> wideDetailProvider =
    NotifierProvider<WideDetailController, WideDetail?>(
      WideDetailController.new,
    );

/// Opens a list item's detail: beside the list in the wide layout, pushed
/// over the tabs everywhere else.
void openListDetail(
  BuildContext context, {
  required int branch,
  required String routeName,
  required Map<String, String> params,
}) {
  if (ResponsiveLayout.isWide(context)) {
    ProviderScope.containerOf(context)
        .read(wideDetailProvider.notifier)
        .show(WideDetail(branch: branch, routeName: routeName, params: params));
    return;
  }
  context.pushNamed(routeName, pathParameters: params);
}

/// Marks a detail screen shown in the wide layout's right pane, where there
/// is nothing to go back to.
class EmbeddedDetail extends InheritedWidget {
  const EmbeddedDetail({required super.child, super.key});

  static bool of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<EmbeddedDetail>() != null;

  @override
  bool updateShouldNotify(EmbeddedDetail oldWidget) => false;
}
