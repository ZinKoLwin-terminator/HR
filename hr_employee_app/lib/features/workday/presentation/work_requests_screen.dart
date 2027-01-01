import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_button.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/core/widgets/app_pill_tabs.dart';
import 'package:hr_employee_app/core/widgets/app_snackbar.dart';
import 'package:hr_employee_app/core/widgets/app_text_field.dart';
import 'package:hr_employee_app/core/widgets/async_value_view.dart';
import 'package:hr_employee_app/core/widgets/paginated_list_view.dart';
import 'package:hr_employee_app/core/widgets/status_chip.dart';
import 'package:hr_employee_app/features/grievance/presentation/widgets/grievance_header.dart';
import 'package:hr_employee_app/features/workday/domain/workday.dart';
import 'package:hr_employee_app/features/workday/presentation/workday_providers.dart';
import 'package:hr_employee_app/shared/models/paginated_state.dart';
import 'package:material_ui/material_ui.dart';

/// The employee's attendance corrections and overtime, and a new one of each.
class WorkRequestsScreen extends ConsumerStatefulWidget {
  const WorkRequestsScreen({super.key});

  @override
  ConsumerState<WorkRequestsScreen> createState() => _WorkRequestsScreenState();
}

class _WorkRequestsScreenState extends ConsumerState<WorkRequestsScreen>
    with SingleTickerProviderStateMixin {
  late final TabController _tabs = TabController(length: 2, vsync: this)
    ..addListener(_onTab);

  WorkRequestKind _kind = WorkRequestKind.correction;

  void _onTab() {
    final WorkRequestKind kind = _tabs.index == 0
        ? WorkRequestKind.correction
        : WorkRequestKind.overtime;
    if (kind != _kind) setState(() => _kind = kind);
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final bool isCorrection = _kind == WorkRequestKind.correction;
    return GrievanceScaffold(
      title: context.tr('Requests'),
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'new-work-request',
        onPressed: () => WorkRequestForm.show(context, _kind),
        icon: const Icon(Icons.add_rounded),
        label: Text(
          context.tr(
            isCorrection ? 'New attendance request' : 'Request overtime',
          ),
        ),
      ),
      body: Column(
        children: <Widget>[
          Padding(
            padding: EdgeInsets.all(AppSpacing.lg),
            child: AppPillTabs(
              controller: _tabs,
              labels: <String>[
                context.tr('Attendance'),
                context.tr('Overtime'),
              ],
            ),
          ),
          Expanded(
            child: TabBarView(
              controller: _tabs,
              children: <Widget>[
                const _RequestList(kind: WorkRequestKind.correction),
                const _RequestList(kind: WorkRequestKind.overtime),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _RequestList extends ConsumerWidget {
  const _RequestList({required this.kind});

  final WorkRequestKind kind;

  @override
  Widget build(BuildContext context, WidgetRef ref) =>
      AsyncValueView<PaginatedState<WorkRequest>>(
        value: ref.watch(workRequestsProvider(kind)),
        loading: const PaginatedListSkeleton(lines: 2),
        onRetry: () => ref.invalidate(workRequestsProvider(kind)),
        data: (PaginatedState<WorkRequest> state) =>
            PaginatedListView<WorkRequest>(
              items: state.items,
              hasMore: state.hasMore,
              isLoadingMore: state.isLoadingMore,
              loadMoreFailure: state.loadMoreFailure,
              padding: EdgeInsets.fromLTRB(
                AppSpacing.lg,
                0,
                AppSpacing.lg,
                AppSpacing.huge + AppSpacing.xxxl,
              ),
              separator: SizedBox(height: AppSpacing.md),
              emptyTitle: context.tr('No requests yet'),
              emptyIcon: Icons.edit_calendar_outlined,
              onRefresh: () =>
                  ref.read(workRequestsProvider(kind).notifier).refresh(),
              onLoadMore: () =>
                  ref.read(workRequestsProvider(kind).notifier).loadMore(),
              itemBuilder: (_, WorkRequest request, _) =>
                  _RequestTile(kind: kind, request: request),
            ),
      );
}

class _RequestTile extends StatelessWidget {
  const _RequestTile({required this.kind, required this.request});

  final WorkRequestKind kind;
  final WorkRequest request;

  @override
  Widget build(BuildContext context) {
    final TextTheme textStyles = Theme.of(context).textTheme;
    final WorkRequest r = request;
    final String times = kind == WorkRequestKind.overtime
        ? '${r.from} – ${r.to}'
        : <String>[
            if (r.from != null) context.tr('In {0}', <Object>[r.from!]),
            if (r.to != null) context.tr('Out {0}', <Object>[r.to!]),
          ].join('   ');
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  DateFormatter.weekdayDayMonth(r.date),
                  style: textStyles.titleSmall,
                ),
              ),
              RequestStatusChip(status: r.status),
            ],
          ),
          Text(times, style: textStyles.bodyMedium),
          Gap.xs,
          Text(r.reason, style: textStyles.bodySmall),
          if (r.decidedBy != null)
            Text(
              <String>[
                context.tr('Decided by {0}', <Object>[r.decidedBy!]),
                if (r.remarks?.isNotEmpty ?? false) r.remarks!,
              ].join(' · '),
              style: textStyles.bodySmall?.copyWith(
                color: context.palette.textTertiary,
              ),
            ),
        ],
      ),
    );
  }
}

class RequestStatusChip extends StatelessWidget {
  const RequestStatusChip({required this.status, super.key});

  final String status;

  @override
  Widget build(BuildContext context) => StatusChip(
    label: context.tr(status),
    tone: switch (status) {
      'Approved' => StatusTone.positive,
      'Rejected' => StatusTone.negative,
      _ => StatusTone.warning,
    },
    isCompact: true,
  );
}

/// The form of a new request, in a bottom sheet. Closes with true once sent.
class WorkRequestForm extends ConsumerStatefulWidget {
  const WorkRequestForm({
    required this.kind,
    super.key,
    this.date,
    this.from,
    this.to,
    this.note,
  });

  final WorkRequestKind kind;

  /// The day to start from.
  final DateTime? date;

  /// The times to start from, `HH:mm`.
  final String? from;
  final String? to;

  /// Why the form opened, when the employee did not ask for it.
  final String? note;

  static Future<void> show(
    BuildContext context,
    WorkRequestKind kind, {
    DateTime? date,
    String? from,
    String? to,
    String? note,
  }) async {
    final bool? sent = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      useRootNavigator: true,
      builder: (_) => WorkRequestForm(
        kind: kind,
        date: date,
        from: from,
        to: to,
        note: note,
      ),
    );
    if ((sent ?? false) && context.mounted) {
      AppSnackBar.success(context, context.tr('Request sent.'));
    }
  }

  @override
  ConsumerState<WorkRequestForm> createState() => _WorkRequestFormState();
}

class _WorkRequestFormState extends ConsumerState<WorkRequestForm> {
  final TextEditingController _reason = TextEditingController();
  late DateTime? _date = widget.date;
  late String? _from = widget.from;
  late String? _to = widget.to;
  String? _error;
  bool _isBusy = false;

  bool get _isCorrection => widget.kind == WorkRequestKind.correction;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _pickDate() async {
    final DateTime now = DateTime.now();
    // A correction is only for the current month; overtime keeps a year back.
    final DateTime first = _isCorrection
        ? DateTime(now.year, now.month)
        : DateTime(now.year - 1, now.month, now.day);
    final DateTime? picked = await showDatePicker(
      context: context,
      initialDate: _date == null || _date!.isBefore(first) ? now : _date,
      firstDate: first,
      lastDate: now,
    );
    if (picked != null && mounted) {
      setState(() => _date = picked);
    }
  }

  Future<void> _pickTime(String? current, ValueChanged<String> set) async {
    final List<String> parts = (current ?? '09:00').split(':');
    final TimeOfDay? picked = await showTimePicker(
      context: context,
      initialTime: TimeOfDay(
        hour: int.parse(parts[0]),
        minute: int.parse(parts[1]),
      ),
    );
    if (picked != null && mounted) {
      String two(int n) => n.toString().padLeft(2, '0');
      setState(() => set('${two(picked.hour)}:${two(picked.minute)}'));
    }
  }

  Future<void> _submit() async {
    final String? problem = workRequestProblem(
      widget.kind,
      date: _date,
      from: _from,
      to: _to,
      reason: _reason.text,
    );
    if (problem != null) {
      setState(() => _error = context.tr(problem));
      return;
    }
    setState(() {
      _isBusy = true;
      _error = null;
    });
    final Failure? failure = await ref
        .read(workRequestsProvider(widget.kind).notifier)
        .create(
          WorkRequestInput(
            date: _date!,
            reason: _reason.text,
            from: _from,
            to: _to,
          ),
        );
    if (!mounted) {
      return;
    }
    if (failure == null) {
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _isBusy = false;
      _error = failure.message;
    });
  }

  @override
  Widget build(BuildContext context) {
    // Keeps the list's controller alive while the sheet is open.
    ref.watch(workRequestsProvider(widget.kind));
    final String choose = context.tr('Choose');
    return SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(
        AppSpacing.lg,
        0,
        AppSpacing.lg,
        AppSpacing.lg + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Text(
            context.tr(
              _isCorrection ? 'New attendance request' : 'Request overtime',
            ),
            style: Theme.of(context).textTheme.titleMedium,
          ),
          if (widget.note case final String note)
            Text(note, style: Theme.of(context).textTheme.bodySmall),
          if (_isCorrection)
            Text(
              context.tr(
                'A correction needs an attendance record on that day.',
              ),
              style: Theme.of(context).textTheme.bodySmall,
            ),
          Gap.md,
          _Choice(
            label: context.tr('Date'),
            value: _date == null ? choose : DateFormatter.dayMonthYear(_date!),
            onTap: _isBusy ? null : _pickDate,
          ),
          _Choice(
            label: context.tr(
              _isCorrection ? 'Correct check-in' : 'Start time',
            ),
            value: _from ?? choose,
            onTap: _isBusy
                ? null
                : () => _pickTime(_from, (String t) => _from = t),
            onClear: _isCorrection && _from != null
                ? () => setState(() => _from = null)
                : null,
          ),
          _Choice(
            label: context.tr(_isCorrection ? 'Correct check-out' : 'End time'),
            value: _to ?? choose,
            onTap: _isBusy ? null : () => _pickTime(_to, (String t) => _to = t),
            onClear: _isCorrection && _to != null
                ? () => setState(() => _to = null)
                : null,
          ),
          Gap.sm,
          AppTextField(
            key: const ValueKey<String>('request-reason'),
            label: context.tr('Reason'),
            controller: _reason,
            isEnabled: !_isBusy,
            minLines: 2,
            maxLines: 4,
            maxLength: _isCorrection ? 250 : 120,
          ),
          Gap.lg,
          if (_error case final String message)
            Padding(
              padding: EdgeInsets.only(bottom: AppSpacing.sm),
              child: Text(
                message,
                style: TextStyle(color: context.palette.danger),
              ),
            ),
          AppButton(
            label: context.tr('Submit'),
            isLoading: _isBusy,
            onPressed: _submit,
          ),
          if (widget.note != null)
            TextButton(
              onPressed: _isBusy ? null : () => Navigator.of(context).pop(),
              child: Text(context.tr('Not now')),
            ),
        ],
      ),
    );
  }
}

class _Choice extends StatelessWidget {
  const _Choice({
    required this.label,
    required this.value,
    required this.onTap,
    this.onClear,
  });

  final String label;
  final String value;
  final VoidCallback? onTap;
  final VoidCallback? onClear;

  @override
  Widget build(BuildContext context) => ListTile(
    contentPadding: EdgeInsets.zero,
    title: Text(label),
    subtitle: Text(value),
    onTap: onTap,
    trailing: onClear == null
        ? const Icon(Icons.chevron_right_rounded)
        : IconButton(onPressed: onClear, icon: const Icon(Icons.close_rounded)),
  );
}
