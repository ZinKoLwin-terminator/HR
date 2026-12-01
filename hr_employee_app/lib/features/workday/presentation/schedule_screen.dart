import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/core/widgets/app_empty_view.dart';
import 'package:hr_employee_app/core/widgets/async_value_view.dart';
import 'package:hr_employee_app/features/grievance/presentation/widgets/grievance_header.dart';
import 'package:hr_employee_app/features/workday/domain/workday.dart';
import 'package:hr_employee_app/features/workday/presentation/workday_providers.dart';
import 'package:material_ui/material_ui.dart';

/// The employee's week and the year's holidays.
class ScheduleScreen extends ConsumerStatefulWidget {
  const ScheduleScreen({super.key});

  @override
  ConsumerState<ScheduleScreen> createState() => _ScheduleScreenState();
}

class _ScheduleScreenState extends ConsumerState<ScheduleScreen> {
  /// The Monday shown.
  DateTime _week = _mondayOf(DateTime.now());

  static DateTime _mondayOf(DateTime day) =>
      DateTime(day.year, day.month, day.day - (day.weekday - 1));

  void _move(int weeks) => setState(
    () => _week = DateTime(_week.year, _week.month, _week.day + 7 * weeks),
  );

  @override
  Widget build(BuildContext context) {
    final int year = _week.year;
    return GrievanceScaffold(
      title: context.tr('Schedule and holidays'),
      body: ListView(
        padding: EdgeInsets.all(AppSpacing.lg),
        children: <Widget>[
          Row(
            children: <Widget>[
              IconButton(
                tooltip: context.tr('Previous week'),
                onPressed: () => _move(-1),
                icon: const Icon(Icons.chevron_left_rounded),
              ),
              Expanded(
                child: TextButton(
                  onPressed: () =>
                      setState(() => _week = _mondayOf(DateTime.now())),
                  child: Text(
                    DateFormatter.dateRange(
                      _week,
                      DateTime(_week.year, _week.month, _week.day + 6),
                    ),
                  ),
                ),
              ),
              IconButton(
                tooltip: context.tr('Next week'),
                onPressed: () => _move(1),
                icon: const Icon(Icons.chevron_right_rounded),
              ),
            ],
          ),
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
                    child: Column(
                      children: <Widget>[
                        for (final ScheduleDay day in days) _DayRow(day: day),
                      ],
                    ),
                  ),
          ),
          Gap.lg,
          Text(
            '${context.tr('Holidays')} $year',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          Gap.sm,
          _InList<List<Holiday>>(
            value: ref.watch(holidaysProvider(year)),
            onRetry: () => ref.invalidate(holidaysProvider(year)),
            data: (List<Holiday> holidays) => holidays.isEmpty
                ? Text(context.tr('No holidays this year'))
                : AppCard(
                    child: Column(
                      children: <Widget>[
                        for (final Holiday h in holidays)
                          AppInfoRow(
                            label: DateFormatter.weekdayDayMonth(h.date),
                            value: h.name,
                          ),
                      ],
                    ),
                  ),
          ),
        ],
      ),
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

class _DayRow extends StatelessWidget {
  const _DayRow({required this.day});

  final ScheduleDay day;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    return AppInfoRow(
      label: DateFormatter.weekdayDayMonth(day.date),
      value: day.label,
      icon: DateFormatter.isToday(day.date) ? Icons.today_rounded : null,
      valueStyle: Theme.of(context).textTheme.titleSmall?.copyWith(
        color: switch (day.kind) {
          'Shift' => palette.textPrimary,
          'Holiday' => palette.success,
          'Leave' => palette.info,
          _ => palette.textTertiary,
        },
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
          ? AppEmptyView(
              title: context.tr('No documents'),
              icon: Icons.folder_open_outlined,
            )
          : ListView.separated(
              padding: EdgeInsets.all(AppSpacing.lg),
              itemCount: documents.length,
              separatorBuilder: (_, _) => Gap.md,
              itemBuilder: (BuildContext context, int index) =>
                  _DocumentTile(document: documents[index]),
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
