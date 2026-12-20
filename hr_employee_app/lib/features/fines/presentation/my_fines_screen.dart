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

/// A month as `year * 100 + month`, so months sort and compare as numbers.
int _monthKey(DateTime date) => date.year * 100 + date.month;

DateTime _monthStart(int key) => DateTime(key ~/ 100, key % 100);

/// The employee's own fines, newest first, viewable one month at a time.
/// Read only.
///
/// The API pages fines without a month filter, so the screen loads every page
/// (an employee has a handful of fines a month) and filters on the device.
class MyFinesScreen extends ConsumerStatefulWidget {
  const MyFinesScreen({super.key});

  @override
  ConsumerState<MyFinesScreen> createState() => _MyFinesScreenState();
}

enum _Period { all, current, previous, custom }

class _MyFinesScreenState extends ConsumerState<MyFinesScreen> {
  /// Opens on this month.
  _Period _period = _Period.current;

  /// The day range of [_Period.custom].
  DateTimeRange? _range;

  Future<void> _pickRange(List<MyFine> fines) async {
    final DateTime today = DateUtils.dateOnly(DateTime.now());
    DateTime first = today;
    for (final MyFine f in fines) {
      if (f.date.isBefore(first)) first = f.date;
    }
    final DateTimeRange? picked = await showDateRangePicker(
      context: context,
      firstDate: DateTime(first.year, first.month),
      lastDate: DateTime(today.year, today.month + 1, 0),
      initialDateRange: _range,
      helpText: context.tr('Choose dates'),
    );
    if (picked != null && mounted) {
      setState(() {
        _range = picked;
        _period = _Period.custom;
      });
    }
  }

  /// Pulls the remaining pages so every month is complete.
  void _loadRest(PaginatedState<MyFine> state) {
    if (!state.hasMore ||
        state.isLoadingMore ||
        state.loadMoreFailure != null) {
      return;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        ref.read(myFinesProvider.notifier).loadMore();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    // The totals bring the currency; without them amounts show without one.
    final FineTotals? known = ref.watch(fineTotalsProvider).value;
    final AsyncValue<PaginatedState<MyFine>> fines = ref.watch(myFinesProvider);
    final PaginatedState<MyFine>? loaded = fines.value;
    if (loaded != null) {
      _loadRest(loaded);
    }

    final DateTime now = DateTime.now();
    final int currentKey = _monthKey(now);
    final int previousKey = _monthKey(DateTime(now.year, now.month - 1));
    int countOf(int key) => loaded == null
        ? 0
        : loaded.items.where((MyFine f) => _monthKey(f.date) == key).length;

    return GrievanceScaffold(
      title: context.tr('My fines'),
      subtitle: context.tr('Payroll deducts approved fines'),
      bottom: loaded == null
          ? null
          : _PeriodStrip(
              period: _period,
              range: _range,
              totalCount: loaded.items.length,
              currentCount: countOf(currentKey),
              previousCount: countOf(previousKey),
              onSelected: (_Period value) => setState(() => _period = value),
              onCustom: () => _pickRange(loaded.items),
            ),
      body: AsyncValueView<PaginatedState<MyFine>>(
        value: fines,
        loading: const PaginatedListSkeleton(lines: 2),
        onRetry: () => ref
          ..invalidate(myFinesProvider)
          ..invalidate(fineTotalsProvider),
        data: (PaginatedState<MyFine> state) {
          final DateTimeRange? range = _range;
          final bool isRange = _period == _Period.custom && range != null;
          final int? monthKey = switch (_period) {
            _Period.current => currentKey,
            _Period.previous => previousKey,
            _ => null,
          };
          final List<MyFine> shown = isRange
              ? state.items
                    .where(
                      (MyFine f) =>
                          !f.date.isBefore(range.start) &&
                          f.date.isBefore(
                            range.end.add(const Duration(days: 1)),
                          ),
                    )
                    .toList()
              : monthKey == null
              ? state.items
              : state.items
                    .where((MyFine f) => _monthKey(f.date) == monthKey)
                    .toList();
          final String? title = isRange
              ? _rangeLabel(range)
              : monthKey == null
              ? null
              : DateFormatter.monthYear(_monthStart(monthKey));
          return PaginatedListView<_Row>(
            items: _rows(shown, grouped: monthKey == null),
            hasMore: state.hasMore,
            isLoadingMore: state.isLoadingMore,
            loadMoreFailure: state.loadMoreFailure,
            padding: EdgeInsets.all(AppSpacing.lg),
            separator: SizedBox(height: AppSpacing.md),
            header: state.isEmpty
                ? null
                : _Header(
                    title: title,
                    fines: shown,
                    totals: known,
                    isComplete: !state.hasMore,
                  ),
            emptyTitle: context.tr('No fines'),
            emptyMessage: context.tr(
              state.isEmpty
                  ? 'Fines appear here when HR adds one.'
                  : 'No fines in this period.',
            ),
            emptyIcon: Icons.task_alt_rounded,
            onRefresh: () {
              ref.invalidate(fineTotalsProvider);
              return ref.read(myFinesProvider.notifier).refresh();
            },
            // Pages load on their own; this is also the footer's retry.
            onLoadMore: () => state.loadMoreFailure != null
                ? ref.read(myFinesProvider.notifier).retryLoadMore()
                : ref.read(myFinesProvider.notifier).loadMore(),
            itemBuilder: (_, _Row row, _) => switch (row) {
              _MonthRow() => _MonthHeading(row: row, currencyCode: known),
              _FineRow() => _FineTile(
                fine: row.fine,
                currencyCode: known?.currencyCode,
              ),
            },
          );
        },
      ),
    );
  }
}

String _money(double amount, String? currencyCode) => currencyCode == null
    ? CurrencyFormatter.formatPlain(amount, 'MMK')
    : CurrencyFormatter.format(amount, currencyCode);

/// `5 Oct – 20 Nov 2026`, or `5 – 20 Nov 2026` inside one month.
String _rangeLabel(DateTimeRange r) {
  if (DateUtils.isSameDay(r.start, r.end)) {
    return DateFormatter.dayMonthYear(r.start);
  }
  return '${DateFormatter.dayMonth(r.start)} – '
      '${DateFormatter.dayMonthYear(r.end)}';
}

/// What a waived fine does not cost.
double _cost(MyFine f) => f.state == 'Waived' ? 0 : f.amount;

sealed class _Row {
  const _Row();
}

/// A month's heading in the all-months list.
class _MonthRow extends _Row {
  const _MonthRow({
    required this.month,
    required this.count,
    required this.sum,
  });

  final int month;
  final int count;
  final double sum;
}

class _FineRow extends _Row {
  const _FineRow(this.fine);

  final MyFine fine;
}

List<_Row> _rows(List<MyFine> fines, {required bool grouped}) {
  if (!grouped) {
    return <_Row>[for (final MyFine f in fines) _FineRow(f)];
  }
  final List<_Row> rows = <_Row>[];
  int? current;
  for (int i = 0; i < fines.length; i++) {
    final int key = _monthKey(fines[i].date);
    if (key != current) {
      current = key;
      final List<MyFine> inMonth = fines
          .where((MyFine f) => _monthKey(f.date) == key)
          .toList();
      rows.add(
        _MonthRow(
          month: key,
          count: inMonth.length,
          sum: inMonth.fold(0, (double t, MyFine f) => t + _cost(f)),
        ),
      );
    }
    rows.add(_FineRow(fines[i]));
  }
  return rows;
}

/// The period choice on the header band: all, this month, last month or a
/// day range of the employee's own.
class _PeriodStrip extends StatelessWidget {
  const _PeriodStrip({
    required this.period,
    required this.range,
    required this.totalCount,
    required this.currentCount,
    required this.previousCount,
    required this.onSelected,
    required this.onCustom,
  });

  final _Period period;
  final DateTimeRange? range;
  final int totalCount;
  final int currentCount;
  final int previousCount;
  final ValueChanged<_Period> onSelected;
  final VoidCallback onCustom;

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    scrollDirection: Axis.horizontal,
    padding: AppSpacing.screenHorizontal,
    child: Row(
      children: <Widget>[
        _MonthChip(
          label: context.tr('All'),
          count: totalCount,
          isSelected: period == _Period.all,
          onTap: () => onSelected(_Period.all),
        ),
        Gap.wSm,
        _MonthChip(
          label: context.tr('This month'),
          count: currentCount,
          isSelected: period == _Period.current,
          onTap: () => onSelected(_Period.current),
        ),
        Gap.wSm,
        _MonthChip(
          label: context.tr('Last month'),
          count: previousCount,
          isSelected: period == _Period.previous,
          onTap: () => onSelected(_Period.previous),
        ),
        Gap.wSm,
        _MonthChip(
          label: range == null ? context.tr('Custom') : _rangeLabel(range!),
          count: null,
          icon: Icons.date_range_rounded,
          isSelected: period == _Period.custom,
          onTap: onCustom,
        ),
      ],
    ),
  );
}

class _MonthChip extends StatelessWidget {
  const _MonthChip({
    required this.label,
    required this.count,
    required this.isSelected,
    required this.onTap,
    this.icon,
  });

  final String label;
  final IconData? icon;
  final int? count;
  final bool isSelected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    const Color onBrand = AppColors.textOnPrimary;
    final Color ink = isSelected ? AppColors.brand : onBrand;
    final TextTheme textStyles = Theme.of(context).textTheme;

    return Semantics(
      button: true,
      selected: isSelected,
      label: count == null ? label : '$label, $count',
      child: ExcludeSemantics(
        child: Material(
          color: isSelected ? onBrand : onBrand.withValues(alpha: 0.12),
          shape: const StadiumBorder(),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onTap,
            child: Padding(
              padding: EdgeInsets.fromLTRB(
                AppSpacing.md,
                AppSpacing.xs + 2,
                count == null ? AppSpacing.md : AppSpacing.xs + 2,
                AppSpacing.xs + 2,
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  if (icon != null) ...<Widget>[
                    Icon(icon, size: AppSizes.iconSm, color: ink),
                    Gap.wXs,
                  ],
                  Text(
                    label,
                    style: textStyles.labelLarge?.copyWith(
                      color: ink,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  if (count != null) ...<Widget>[
                    Gap.wXs,
                    Container(
                      constraints: const BoxConstraints(minWidth: 20),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 1,
                      ),
                      decoration: BoxDecoration(
                        color: isSelected
                            ? AppColors.brand.withValues(alpha: 0.10)
                            : onBrand.withValues(alpha: 0.18),
                        borderRadius: AppRadius.chip,
                      ),
                      child: Text(
                        '$count',
                        textAlign: TextAlign.center,
                        style: textStyles.labelSmall?.copyWith(
                          color: ink,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The summary above the list: one month's figures, or every month's.
class _Header extends StatelessWidget {
  const _Header({
    required this.title,
    required this.fines,
    required this.totals,
    required this.isComplete,
  });

  /// The month or day range shown; null for every month.
  final String? title;
  final List<MyFine> fines;
  final FineTotals? totals;

  /// False while pages are still loading, when a month's sums may be short.
  final bool isComplete;

  @override
  Widget build(BuildContext context) {
    final FineTotals? t = totals;
    final String? code = t?.currencyCode;
    double sum(bool Function(MyFine f) test, double Function(MyFine f) value) =>
        fines.where(test).fold(0, (double a, MyFine f) => a + value(f));

    // One month adds its own fines; every month uses the server's totals.
    final (double pending, double toDeduct, double deducted)? figures =
        title != null
        ? (
            sum((MyFine f) => f.state == 'Pending', (MyFine f) => f.amount),
            sum((MyFine f) => f.state == 'Approved', (MyFine f) => f.remaining),
            sum(
              (MyFine f) => f.state == 'In payroll' || f.state == 'Deducted',
              (MyFine f) => f.state == 'In payroll' ? f.amount : f.deducted,
            ),
          )
        : t == null
        ? null
        : (t.pending, t.toDeduct, t.deducted);

    final TextTheme textStyles = Theme.of(context).textTheme;
    final Color muted = context.palette.textSecondary;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (figures != null)
          AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  title ?? context.tr('All months'),
                  style: textStyles.labelLarge?.copyWith(color: muted),
                ),
                Gap.xxs,
                Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: <Widget>[
                    Expanded(
                      child: Text(
                        _money(figures.$1 + figures.$2 + figures.$3, code),
                        style: textStyles.headlineSmall?.copyWith(
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                    if (title != null)
                      Text(
                        context.tr(
                          fines.length == 1 ? '{0} fine' : '{0} fines',
                          <Object>[fines.length],
                        ),
                        style: textStyles.bodySmall?.copyWith(color: muted),
                      ),
                  ],
                ),
                Gap.md,
                Row(
                  children: <Widget>[
                    _Stat(
                      label: context.tr('Waiting for approval'),
                      value: _money(figures.$1, code),
                      color: context.palette.warning,
                    ),
                    _Stat(
                      label: context.tr('Still to deduct'),
                      value: _money(figures.$2, code),
                      color: context.palette.info,
                    ),
                    _Stat(
                      label: context.tr('Deducted so far'),
                      value: _money(figures.$3, code),
                      color: context.palette.success,
                    ),
                  ],
                ),
                if (title != null && !isComplete) ...<Widget>[
                  Gap.sm,
                  Text(
                    context.tr('Loading the rest of the fines…'),
                    style: textStyles.bodySmall?.copyWith(color: muted),
                  ),
                ],
              ],
            ),
          ),
        Gap.sm,
        Text(
          context.tr(
            'Is a late day wrong? Ask for a correction before the fine is '
            'approved.',
          ),
          style: textStyles.bodySmall,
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

/// A small figure with a colour dot, three to a row.
class _Stat extends StatelessWidget {
  const _Stat({required this.label, required this.value, required this.color});

  final String label;
  final String value;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final TextTheme textStyles = Theme.of(context).textTheme;
    return Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Container(
                width: 8,
                height: 8,
                decoration: BoxDecoration(color: color, shape: BoxShape.circle),
              ),
              Gap.wXs,
              Expanded(
                child: Text(
                  label,
                  style: textStyles.labelSmall?.copyWith(
                    color: context.palette.textSecondary,
                  ),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
          Gap.xxs,
          Text(
            value,
            style: textStyles.titleSmall,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
        ],
      ),
    );
  }
}

/// A month's heading and what it adds up to, in the all-months list.
class _MonthHeading extends StatelessWidget {
  const _MonthHeading({required this.row, required this.currencyCode});

  final _MonthRow row;
  final FineTotals? currencyCode;

  @override
  Widget build(BuildContext context) {
    final TextTheme textStyles = Theme.of(context).textTheme;
    return Padding(
      padding: EdgeInsets.only(top: AppSpacing.sm),
      child: Row(
        children: <Widget>[
          Expanded(
            child: Text(
              DateFormatter.monthYear(_monthStart(row.month)),
              style: textStyles.titleSmall,
            ),
          ),
          Text(
            '${context.tr(row.count == 1 ? '{0} fine' : '{0} fines', <Object>[row.count])} · ${_money(row.sum, currencyCode?.currencyCode)}',
            style: textStyles.bodySmall?.copyWith(
              color: context.palette.textSecondary,
            ),
          ),
        ],
      ),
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
