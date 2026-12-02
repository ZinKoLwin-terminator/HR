import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/core/widgets/async_value_view.dart';
import 'package:hr_employee_app/core/widgets/paginated_list_view.dart';
import 'package:hr_employee_app/core/widgets/status_chip.dart';
import 'package:hr_employee_app/features/fines/domain/my_fine.dart';
import 'package:hr_employee_app/features/fines/presentation/fines_providers.dart';
import 'package:hr_employee_app/features/grievance/presentation/widgets/grievance_header.dart';
import 'package:hr_employee_app/shared/helpers/currency_formatter.dart';
import 'package:hr_employee_app/shared/models/paginated_state.dart';
import 'package:material_ui/material_ui.dart';

/// The employee's own fines, newest first. Read only.
class MyFinesScreen extends ConsumerWidget {
  const MyFinesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // The totals bring the currency; without them amounts show without one.
    final AsyncValue<FineTotals> totals = ref.watch(fineTotalsProvider);
    final FineTotals? known = totals.value;

    return GrievanceScaffold(
      title: context.tr('My fines'),
      subtitle: context.tr('Payroll deducts approved fines'),
      body: AsyncValueView<PaginatedState<MyFine>>(
        value: ref.watch(myFinesProvider),
        loading: const PaginatedListSkeleton(lines: 2),
        onRetry: () => ref
          ..invalidate(myFinesProvider)
          ..invalidate(fineTotalsProvider),
        data: (PaginatedState<MyFine> state) => PaginatedListView<MyFine>(
          items: state.items,
          hasMore: state.hasMore,
          isLoadingMore: state.isLoadingMore,
          loadMoreFailure: state.loadMoreFailure,
          padding: EdgeInsets.all(AppSpacing.lg),
          separator: SizedBox(height: AppSpacing.md),
          header: state.isEmpty ? null : _Header(totals: known),
          emptyTitle: context.tr('No fines'),
          emptyMessage: context.tr('Fines appear here when HR adds one.'),
          emptyIcon: Icons.task_alt_rounded,
          onRefresh: () {
            ref.invalidate(fineTotalsProvider);
            return ref.read(myFinesProvider.notifier).refresh();
          },
          onLoadMore: () => ref.read(myFinesProvider.notifier).loadMore(),
          itemBuilder: (_, MyFine fine, _) =>
              _FineTile(fine: fine, currencyCode: known?.currencyCode),
        ),
      ),
    );
  }
}

String _money(double amount, String? currencyCode) => currencyCode == null
    ? CurrencyFormatter.formatPlain(amount, 'MMK')
    : CurrencyFormatter.format(amount, currencyCode);

class _Header extends StatelessWidget {
  const _Header({required this.totals});

  final FineTotals? totals;

  @override
  Widget build(BuildContext context) {
    final FineTotals? t = totals;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (t != null)
          AppCard(
            child: Column(
              children: <Widget>[
                for (final (String label, double amount) in <(String, double)>[
                  ('Waiting for approval', t.pending),
                  ('Still to deduct', t.toDeduct),
                  ('Deducted so far', t.deducted),
                ])
                  AppInfoRow(
                    label: context.tr(label),
                    value: _money(amount, t.currencyCode),
                  ),
              ],
            ),
          ),
        Gap.sm,
        Text(
          context.tr(
            'Is a late day wrong? Ask for a correction before the fine is '
            'approved.',
          ),
          style: Theme.of(context).textTheme.bodySmall,
        ),
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: TextButton.icon(
            onPressed: () => context.pushNamed(RouteNames.workRequests),
            icon: const Icon(Icons.edit_calendar_outlined),
            label: Text(context.tr('Ask for a correction')),
          ),
        ),
      ],
    );
  }
}

class _FineTile extends StatelessWidget {
  const _FineTile({required this.fine, required this.currencyCode});

  final MyFine fine;
  final String? currencyCode;

  @override
  Widget build(BuildContext context) {
    final TextTheme textStyles = Theme.of(context).textTheme;
    final MyFine f = fine;
    final TextStyle? muted = textStyles.bodySmall?.copyWith(
      color: context.palette.textSecondary,
    );
    final String detail = f.lateMinutes == null
        ? f.reason
        : <String>[
            context.tr('{0} min late', <Object>[f.lateMinutes!]),
            if (f.ruleText.isNotEmpty) f.ruleText,
          ].join(' · ');
    // A carried-over fine is partly deducted.
    final bool isPartly = f.deducted > 0 && f.remaining > 0;
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  DateFormatter.dayMonthYear(f.date),
                  style: textStyles.titleSmall,
                ),
              ),
              _StateChip(state: f.state),
            ],
          ),
          Gap.xs,
          Row(
            children: <Widget>[
              Expanded(child: Text(f.typeName, style: textStyles.bodyMedium)),
              Gap.wSm,
              Text(
                _money(f.amount, currencyCode),
                style: textStyles.titleSmall,
              ),
            ],
          ),
          if (detail.isNotEmpty) Text(detail, style: muted),
          if (isPartly)
            Text(
              context.tr('Deducted {0}, still to deduct {1}', <Object>[
                _money(f.deducted, currencyCode),
                _money(f.remaining, currencyCode),
              ]),
              style: muted,
            ),
          if (f.decisionReason?.isNotEmpty ?? false)
            Text(f.decisionReason!, style: muted),
        ],
      ),
    );
  }
}

class _StateChip extends StatelessWidget {
  const _StateChip({required this.state});

  final String state;

  @override
  Widget build(BuildContext context) => StatusChip(
    label: context.tr(state),
    tone: switch (state) {
      'Pending' => StatusTone.warning,
      'Approved' || 'In payroll' => StatusTone.info,
      'Waived' => StatusTone.positive,
      _ => StatusTone.neutral,
    },
    isCompact: true,
  );
}
