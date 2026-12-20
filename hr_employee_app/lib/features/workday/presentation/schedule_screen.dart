import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/core/widgets/app_empty_view.dart';
import 'package:hr_employee_app/core/widgets/app_pill_tabs.dart';
import 'package:hr_employee_app/core/widgets/async_value_view.dart';
import 'package:hr_employee_app/core/widgets/pull_to_refresh.dart';
import 'package:hr_employee_app/features/grievance/presentation/widgets/grievance_header.dart';
import 'package:hr_employee_app/features/workday/domain/workday.dart';
import 'package:hr_employee_app/features/workday/presentation/workday_providers.dart';
import 'package:intl/intl.dart' show DateFormat;
import 'package:material_ui/material_ui.dart';

/// The employee's week and the year's holidays.
class ScheduleScreen extends ConsumerStatefulWidget {
  const ScheduleScreen({super.key});

  @override
  ConsumerState<ScheduleScreen> createState() => _ScheduleScreenState();
}

class _ScheduleScreenState extends ConsumerState<ScheduleScreen>
    with SingleTickerProviderStateMixin {
  late final TabController _tabs = TabController(length: 2, vsync: this);

  /// The Monday shown.
  DateTime _week = _mondayOf(DateTime.now());

  /// Whether the holidays show as a month grid rather than a list.
  bool _calendar = false;

  /// The first of the month the holiday calendar shows.
  DateTime _month = DateTime(DateTime.now().year, DateTime.now().month);

  void _moveMonth(int months) =>
      setState(() => _month = DateTime(_month.year, _month.month + months));

  static DateTime _mondayOf(DateTime day) =>
      DateTime(day.year, day.month, day.day - (day.weekday - 1));

  void _move(int weeks) => setState(
    () => _week = DateTime(_week.year, _week.month, _week.day + 7 * weeks),
  );

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return GrievanceScaffold(
      title: context.tr('Schedule and holidays'),
      body: Column(
        children: <Widget>[
          Padding(
            padding: EdgeInsets.fromLTRB(
              AppSpacing.lg,
              AppSpacing.lg,
              AppSpacing.lg,
              0,
            ),
            child: AppPillTabs(
              controller: _tabs,
              labels: <String>[context.tr('Schedule'), context.tr('Holidays')],
            ),
          ),
          Expanded(
            child: TabBarView(
              controller: _tabs,
              children: <Widget>[_buildSchedule(context), _buildHolidays()],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSchedule(BuildContext context) {
    final DateTime thisMonday = _mondayOf(DateTime.now());
    return PullToRefresh(
      onRefresh: () => ref.refresh(scheduleProvider(_week).future),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.all(AppSpacing.lg),
        children: <Widget>[
          _WeekNavigator(
            start: _week,
            isCurrentWeek: _week == thisMonday,
            onPrevious: () => _move(-1),
            onNext: () => _move(1),
            onReset: () => setState(() => _week = thisMonday),
          ),
          Gap.md,
          _InList<List<ScheduleDay>>(
            value: ref.watch(scheduleProvider(_week)),
            onRetry: () => ref.invalidate(scheduleProvider(_week)),
            data: (List<ScheduleDay> days) => days.isEmpty
                ? AppEmptyView(
                    title: context.tr('No schedule for this week'),
                    icon: Icons.calendar_view_week_outlined,
                    isCompact: true,
                  )
                : AppCard(
                    padding: EdgeInsets.symmetric(vertical: AppSpacing.xs),
                    child: Column(
                      children: <Widget>[
                        for (int i = 0; i < days.length; i++) ...<Widget>[
                          if (i > 0) const _RowDivider(),
                          _DayRow(day: days[i]),
                        ],
                      ],
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildHolidays() {
    final int year = _calendar ? _month.year : DateTime.now().year;
    final AsyncValue<List<Holiday>> holidaysValue = ref.watch(
      holidaysProvider(year),
    );
    return PullToRefresh(
      onRefresh: () => ref.refresh(holidaysProvider(year).future),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.all(AppSpacing.lg),
        children: <Widget>[
          Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: <Widget>[
              if (_calendar)
                Expanded(
                  child: _MonthNavigator(
                    month: _month,
                    onPrevious: () => _moveMonth(-1),
                    onNext: () => _moveMonth(1),
                  ),
                )
              else
                Expanded(
                  child: _HolidayTitle(
                    year: year,
                    count: holidaysValue.hasValue
                        ? holidaysValue.requireValue.length
                        : null,
                  ),
                ),
              Gap.wSm,
              _ViewToggle(
                isCalendar: _calendar,
                onChanged: (bool value) => setState(() => _calendar = value),
              ),
            ],
          ),
          Gap.sm,
          _InList<List<Holiday>>(
            value: holidaysValue,
            onRetry: () => ref.invalidate(holidaysProvider(year)),
            data: (List<Holiday> holidays) => _calendar
                ? _HolidayCalendar(month: _month, holidays: holidays)
                : _HolidaySection(year: year, holidays: holidays),
          ),
        ],
      ),
    );
  }
}

/// "Holidays 2026" with how many there are.
class _HolidayTitle extends StatelessWidget {
  const _HolidayTitle({required this.year, required this.count});

  final int year;
  final int? count;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    return Row(
      children: <Widget>[
        Flexible(
          child: Text(
            '${context.tr('Holidays')} $year',
            style: Theme.of(context).textTheme.titleMedium,
            overflow: TextOverflow.ellipsis,
          ),
        ),
        if (count != null && count! > 0) ...<Widget>[
          Gap.wSm,
          _Pill(
            label: '$count',
            background: palette.successSurface,
            foreground: palette.success,
            icon: Icons.celebration_rounded,
          ),
        ],
      ],
    );
  }
}

/// List / calendar switch for the holidays.
class _ViewToggle extends StatelessWidget {
  const _ViewToggle({required this.isCalendar, required this.onChanged});

  final bool isCalendar;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final ColorScheme scheme = Theme.of(context).colorScheme;
    Widget button(IconData icon, String tooltip, bool value) {
      final bool selected = isCalendar == value;
      return IconButton(
        tooltip: tooltip,
        onPressed: () => onChanged(value),
        icon: Icon(icon, size: AppSizes.iconSm),
        style: IconButton.styleFrom(
          backgroundColor: selected ? scheme.primary : Colors.transparent,
          foregroundColor: selected ? scheme.onPrimary : palette.textSecondary,
          minimumSize: const Size.square(36),
          padding: EdgeInsets.zero,
        ),
      );
    }

    return Container(
      padding: EdgeInsets.all(AppSpacing.xxs),
      decoration: BoxDecoration(
        color: palette.surface,
        borderRadius: AppRadius.chip,
        border: Border.all(color: palette.border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          button(Icons.view_agenda_outlined, context.tr('List'), false),
          button(Icons.calendar_month_outlined, context.tr('Calendar'), true),
        ],
      ),
    );
  }
}

/// The month switcher: a pill with round arrows around the month name.
class _MonthNavigator extends StatelessWidget {
  const _MonthNavigator({
    required this.month,
    required this.onPrevious,
    required this.onNext,
  });

  final DateTime month;
  final VoidCallback onPrevious;
  final VoidCallback onNext;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    return Container(
      padding: EdgeInsets.all(AppSpacing.xxs),
      decoration: BoxDecoration(
        color: palette.surface,
        borderRadius: AppRadius.chip,
        border: Border.all(color: palette.border),
      ),
      child: Row(
        children: <Widget>[
          _RoundButton(
            icon: Icons.chevron_left_rounded,
            tooltip: context.tr('Previous month'),
            onPressed: onPrevious,
          ),
          Expanded(
            child: Text(
              DateFormatter.monthYear(month),
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleSmall
                  ?.copyWith(color: palette.textPrimary),
            ),
          ),
          _RoundButton(
            icon: Icons.chevron_right_rounded,
            tooltip: context.tr('Next month'),
            onPressed: onNext,
          ),
        ],
      ),
    );
  }
}

/// A month grid with the holidays marked, and that month's holidays below.
class _HolidayCalendar extends StatelessWidget {
  const _HolidayCalendar({required this.month, required this.holidays});

  final DateTime month;
  final List<Holiday> holidays;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme text = Theme.of(context).textTheme;
    final ColorScheme scheme = Theme.of(context).colorScheme;

    final List<Holiday> inMonth =
        holidays
            .where(
              (Holiday h) =>
                  h.date.year == month.year && h.date.month == month.month,
            )
            .toList()
          ..sort((Holiday a, Holiday b) => a.date.compareTo(b.date));
    final Set<int> marked = <int>{for (final Holiday h in inMonth) h.date.day};

    final int lead = month.weekday - 1;
    final int length = DateUtils.getDaysInMonth(month.year, month.month);
    final int rows = ((lead + length) / 7).ceil();
    final DateTime today = DateFormatter.dateOnly(DateTime.now());

    Widget cell(int index) {
      final int day = index - lead + 1;
      if (day < 1 || day > length) return const Expanded(child: SizedBox());
      final bool isToday = DateFormatter.isSameDay(
        DateTime(month.year, month.month, day),
        today,
      );
      final bool isHoliday = marked.contains(day);
      final Color background = isToday
          ? scheme.primary
          : isHoliday
          ? palette.successSurface
          : Colors.transparent;
      final Color ink = isToday
          ? scheme.onPrimary
          : isHoliday
          ? palette.success
          : palette.textPrimary;
      return Expanded(
        child: Center(
          child: Container(
            width: 38.w,
            height: 38.w,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: background,
              shape: BoxShape.circle,
              border: isToday && isHoliday
                  ? Border.all(color: palette.success, width: 2)
                  : null,
            ),
            child: Text(
              '$day',
              style: text.labelLarge?.copyWith(
                color: ink,
                fontWeight: isToday || isHoliday
                    ? FontWeight.w700
                    : FontWeight.w500,
              ),
            ),
          ),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        AppCard(
          padding: EdgeInsets.symmetric(
            horizontal: AppSpacing.sm,
            vertical: AppSpacing.md,
          ),
          child: Column(
            children: <Widget>[
              Row(
                children: <Widget>[
                  for (int i = 0; i < 7; i++)
                    Expanded(
                      child: Center(
                        child: Text(
                          DateFormatter.weekdayShort(DateTime(2024, 1, 1 + i))
                              .toUpperCase(),
                          style: text.labelSmall?.copyWith(
                            color: palette.textTertiary,
                            fontWeight: FontWeight.w600,
                            letterSpacing: 0.4,
                          ),
                        ),
                      ),
                    ),
                ],
              ),
              Gap.sm,
              for (int r = 0; r < rows; r++)
                Padding(
                  padding: EdgeInsets.symmetric(vertical: AppSpacing.xxs),
                  child: Row(
                    children: <Widget>[
                      for (int c = 0; c < 7; c++) cell(r * 7 + c),
                    ],
                  ),
                ),
            ],
          ),
        ),
        Gap.lg,
        if (inMonth.isEmpty)
          Padding(
            padding: EdgeInsets.all(AppSpacing.md),
            child: Center(
              child: Text(
                context.tr('No holidays this month'),
                style: text.bodyMedium?.copyWith(color: palette.textTertiary),
              ),
            ),
          )
        else
          AppCard(
            padding: EdgeInsets.symmetric(vertical: AppSpacing.xs),
            child: Column(
              children: <Widget>[
                for (int i = 0; i < inMonth.length; i++) ...<Widget>[
                  if (i > 0) const _RowDivider(),
                  _HolidayRow(
                    holiday: inMonth[i],
                    isPast: inMonth[i].date.isBefore(today),
                    isNext: false,
                  ),
                ],
              ],
            ),
          ),
      ],
    );
  }
}

/// An [AsyncValueView] inside a list: its loader and error need a height.
class _InList<T> extends StatelessWidget {
  const _InList({
    required this.value,
    required this.onRetry,
    required this.data,
  });

  final AsyncValue<T> value;
  final VoidCallback onRetry;
  final Widget Function(T value) data;

  @override
  Widget build(BuildContext context) => value.hasValue
      ? data(value.requireValue)
      : SizedBox(
          height: 320,
          child: AsyncValueView<T>(value: value, onRetry: onRetry, data: data),
        );
}

/// The week switcher: a pill with round arrows around the date range.
class _WeekNavigator extends StatelessWidget {
  const _WeekNavigator({
    required this.start,
    required this.isCurrentWeek,
    required this.onPrevious,
    required this.onNext,
    required this.onReset,
  });

  final DateTime start;
  final bool isCurrentWeek;
  final VoidCallback onPrevious;
  final VoidCallback onNext;
  final VoidCallback onReset;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme text = Theme.of(context).textTheme;
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final DateTime end = DateTime(start.year, start.month, start.day + 6);
    return Container(
      padding: EdgeInsets.all(AppSpacing.xs),
      decoration: BoxDecoration(
        color: palette.surface,
        borderRadius: AppRadius.chip,
        border: Border.all(color: palette.border),
      ),
      child: Row(
        children: <Widget>[
          _RoundButton(
            icon: Icons.chevron_left_rounded,
            tooltip: context.tr('Previous week'),
            onPressed: onPrevious,
          ),
          Expanded(
            child: InkWell(
              borderRadius: AppRadius.chip,
              onTap: isCurrentWeek ? null : onReset,
              child: Padding(
                padding: EdgeInsets.symmetric(vertical: AppSpacing.xs),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Text(
                      DateFormatter.dateRange(start, end),
                      style: text.titleSmall?.copyWith(
                        color: palette.textPrimary,
                      ),
                    ),
                    Text(
                      context.tr(
                        isCurrentWeek ? 'This week' : 'Back to this week',
                      ),
                      style: text.labelSmall?.copyWith(
                        color: isCurrentWeek
                            ? palette.textTertiary
                            : scheme.primary,
                        fontWeight: isCurrentWeek ? null : FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          _RoundButton(
            icon: Icons.chevron_right_rounded,
            tooltip: context.tr('Next week'),
            onPressed: onNext,
          ),
        ],
      ),
    );
  }
}

class _RoundButton extends StatelessWidget {
  const _RoundButton({
    required this.icon,
    required this.tooltip,
    required this.onPressed,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => IconButton(
    tooltip: tooltip,
    onPressed: onPressed,
    icon: Icon(icon),
    style: IconButton.styleFrom(
      backgroundColor: context.palette.primarySurface,
      foregroundColor: Theme.of(context).colorScheme.primary,
      minimumSize: const Size.square(AppSizes.minTouchTarget - 8),
    ),
  );
}

class _RowDivider extends StatelessWidget {
  const _RowDivider();

  @override
  Widget build(BuildContext context) => Divider(
    height: 1,
    thickness: 1,
    indent: AppSpacing.lg + 52.w + AppSpacing.md,
    endIndent: AppSpacing.lg,
    color: context.palette.divider,
  );
}

/// A rounded date block: weekday above, day number below.
class _DateTile extends StatelessWidget {
  const _DateTile({
    required this.date,
    required this.background,
    required this.foreground,
  });

  final DateTime date;
  final Color background;
  final Color foreground;

  @override
  Widget build(BuildContext context) {
    final TextTheme text = Theme.of(context).textTheme;
    return Container(
      width: 52.w,
      padding: EdgeInsets.symmetric(vertical: AppSpacing.sm),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(AppRadius.md),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Text(
            DateFormatter.weekdayShort(date).toUpperCase(),
            style: text.labelSmall?.copyWith(
              color: foreground.withValues(alpha: 0.85),
              fontWeight: FontWeight.w600,
              letterSpacing: 0.6,
            ),
          ),
          Text(
            '${date.day}',
            style: text.titleLarge?.copyWith(
              color: foreground,
              fontWeight: FontWeight.w700,
              height: 1.15,
            ),
          ),
        ],
      ),
    );
  }
}

/// A small pill: today, next holiday, a day's kind.
class _Pill extends StatelessWidget {
  const _Pill({
    required this.label,
    required this.background,
    required this.foreground,
    this.icon,
  });

  final String label;
  final Color background;
  final Color foreground;
  final IconData? icon;

  @override
  Widget build(BuildContext context) => Container(
    padding: EdgeInsets.symmetric(
      horizontal: AppSpacing.sm,
      vertical: AppSpacing.xxs,
    ),
    decoration: BoxDecoration(color: background, borderRadius: AppRadius.chip),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (icon != null) ...<Widget>[
          Icon(icon, size: 12.r, color: foreground),
          SizedBox(width: AppSpacing.xs),
        ],
        Text(
          label,
          style: Theme.of(context).textTheme.labelSmall
              ?.copyWith(color: foreground, fontWeight: FontWeight.w600),
        ),
      ],
    ),
  );
}

class _DayRow extends StatelessWidget {
  const _DayRow({required this.day});

  final ScheduleDay day;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme text = Theme.of(context).textTheme;
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final bool today = DateFormatter.isToday(day.date);

    final (Color tint, Color ink, IconData icon) = switch (day.kind) {
      'Shift' => (
        palette.primarySurface,
        scheme.primary,
        Icons.schedule_rounded,
      ),
      'Holiday' => (
        palette.successSurface,
        palette.success,
        Icons.celebration_rounded,
      ),
      'Leave' => (
        palette.infoSurface,
        palette.info,
        Icons.beach_access_rounded,
      ),
      _ => (palette.cloud, palette.textTertiary, Icons.bedtime_outlined),
    };
    final bool muted = day.kind == 'Off' || day.kind == 'NoShift';

    return Container(
      margin: EdgeInsets.symmetric(horizontal: AppSpacing.xs),
      padding: EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm,
      ),
      decoration: BoxDecoration(
        color: today ? palette.primarySurface : null,
        borderRadius: BorderRadius.circular(AppRadius.md),
      ),
      child: Row(
        children: <Widget>[
          _DateTile(
            date: day.date,
            background: today ? scheme.primary : tint,
            foreground: today ? scheme.onPrimary : ink,
          ),
          Gap.wMd,
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  day.label,
                  style: text.titleSmall?.copyWith(
                    color: muted ? palette.textTertiary : palette.textPrimary,
                  ),
                ),
                if (today) ...<Widget>[
                  SizedBox(height: AppSpacing.xxs),
                  _Pill(
                    label: context.tr('Today'),
                    background: scheme.primary,
                    foreground: scheme.onPrimary,
                  ),
                ],
              ],
            ),
          ),
          Container(
            padding: EdgeInsets.all(AppSpacing.sm),
            decoration: BoxDecoration(color: tint, shape: BoxShape.circle),
            child: Icon(icon, size: AppSizes.iconSm, color: ink),
          ),
        ],
      ),
    );
  }
}

/// The year's holidays, grouped by month, with the next one called out.
class _HolidaySection extends StatelessWidget {
  const _HolidaySection({required this.year, required this.holidays});

  final int year;
  final List<Holiday> holidays;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme text = Theme.of(context).textTheme;

    final List<Holiday> sorted = <Holiday>[...holidays]
      ..sort((Holiday a, Holiday b) => a.date.compareTo(b.date));
    final DateTime today = DateFormatter.dateOnly(DateTime.now());
    Holiday? next;
    for (final Holiday h in sorted) {
      if (!h.date.isBefore(today)) {
        next = h;
        break;
      }
    }

    final Map<int, List<Holiday>> byMonth = <int, List<Holiday>>{};
    for (final Holiday h in sorted) {
      byMonth.putIfAbsent(h.date.month, () => <Holiday>[]).add(h);
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Gap.sm,
        if (sorted.isEmpty)
          Text(context.tr('No holidays this year'))
        else
          for (final MapEntry<int, List<Holiday>> month
              in byMonth.entries) ...<Widget>[
            Padding(
              padding: EdgeInsets.only(
                top: AppSpacing.sm,
                bottom: AppSpacing.sm,
                left: AppSpacing.xs,
              ),
              child: Text(
                DateFormat.MMMM().format(DateTime(year, month.key)),
                style: text.labelLarge?.copyWith(
                  color: palette.textSecondary,
                  letterSpacing: 0.4,
                ),
              ),
            ),
            AppCard(
              padding: EdgeInsets.symmetric(vertical: AppSpacing.xs),
              child: Column(
                children: <Widget>[
                  for (int i = 0; i < month.value.length; i++) ...<Widget>[
                    if (i > 0) const _RowDivider(),
                    _HolidayRow(
                      holiday: month.value[i],
                      isPast: month.value[i].date.isBefore(today),
                      isNext: identical(month.value[i], next),
                    ),
                  ],
                ],
              ),
            ),
          ],
      ],
    );
  }
}

class _HolidayRow extends StatelessWidget {
  const _HolidayRow({
    required this.holiday,
    required this.isPast,
    required this.isNext,
  });

  final Holiday holiday;
  final bool isPast;
  final bool isNext;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme text = Theme.of(context).textTheme;
    final Color ink = isPast ? palette.textTertiary : palette.success;
    final Color tint = isPast ? palette.cloud : palette.successSurface;
    return Container(
      margin: EdgeInsets.symmetric(horizontal: AppSpacing.xs),
      padding: EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm,
      ),
      decoration: BoxDecoration(
        color: isNext ? palette.successSurface : null,
        borderRadius: BorderRadius.circular(AppRadius.md),
      ),
      child: Row(
        children: <Widget>[
          _DateTile(date: holiday.date, background: tint, foreground: ink),
          Gap.wMd,
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  holiday.name,
                  style: text.titleSmall?.copyWith(
                    color: isPast ? palette.textTertiary : palette.textPrimary,
                  ),
                ),
                if (isNext) ...<Widget>[
                  SizedBox(height: AppSpacing.xxs),
                  _Pill(
                    label: context.tr('Next holiday'),
                    background: palette.success,
                    foreground: palette.surface,
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// The documents HR registered for the employee.
class DocumentsScreen extends ConsumerWidget {
  const DocumentsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => GrievanceScaffold(
    title: context.tr('My documents'),
    subtitle: context.tr('HR keeps the details here, not the files.'),
    body: AsyncValueView<List<EmployeeDocument>>(
      value: ref.watch(documentsProvider),
      onRetry: () => ref.invalidate(documentsProvider),
      data: (List<EmployeeDocument> documents) => documents.isEmpty
          ? PullToRefresh(
              onRefresh: () => ref.refresh(documentsProvider.future),
              child: CustomScrollView(
                slivers: <Widget>[
                  SliverFillRemaining(
                    hasScrollBody: false,
                    child: AppEmptyView(
                      title: context.tr('No documents'),
                      icon: Icons.folder_open_outlined,
                    ),
                  ),
                ],
              ),
            )
          : PullToRefresh(
              onRefresh: () => ref.refresh(documentsProvider.future),
              child: ListView.separated(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: EdgeInsets.all(AppSpacing.lg),
                itemCount: documents.length,
                separatorBuilder: (_, _) => Gap.md,
                itemBuilder: (BuildContext context, int index) =>
                    _DocumentTile(document: documents[index]),
              ),
            ),
    ),
  );
}

class _DocumentTile extends StatelessWidget {
  const _DocumentTile({required this.document});

  final EmployeeDocument document;

  @override
  Widget build(BuildContext context) {
    final TextTheme textStyles = Theme.of(context).textTheme;
    final DateTime? expiry = document.expiryDate;
    final bool expired =
        expiry != null &&
        expiry.isBefore(DateFormatter.dateOnly(DateTime.now()));
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(document.title, style: textStyles.titleSmall),
          Text(
            '${document.type} · ${document.fileName} · '
            '${DateFormatter.dayMonthYear(document.uploadedOn)}',
            style: textStyles.bodySmall,
          ),
          if (expiry != null)
            Text(
              context.tr(expired ? 'Expired {0}' : 'Expires {0}', <Object>[
                DateFormatter.dayMonthYear(expiry),
              ]),
              style: textStyles.bodySmall?.copyWith(
                color: expired
                    ? context.palette.danger
                    : context.palette.textSecondary,
              ),
            ),
        ],
      ),
    );
  }
}
