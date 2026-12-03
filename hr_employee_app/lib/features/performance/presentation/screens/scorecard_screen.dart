import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/services/file_picker_service.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_button.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/core/widgets/app_snackbar.dart';
import 'package:hr_employee_app/core/widgets/app_text_field.dart';
import 'package:hr_employee_app/core/widgets/async_value_view.dart';
import 'package:hr_employee_app/core/widgets/confirm_dialog.dart';
import 'package:hr_employee_app/features/grievance/presentation/widgets/grievance_header.dart';
import 'package:hr_employee_app/features/leave/presentation/providers/leave_providers.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/features/performance/domain/scorecard_rules.dart';
import 'package:hr_employee_app/features/performance/presentation/providers/performance_providers.dart';
import 'package:hr_employee_app/features/performance/presentation/widgets/kpi_item_card.dart';
import 'package:hr_employee_app/features/performance/presentation/widgets/scorecard_status_chip.dart';
import 'package:material_ui/material_ui.dart';

/// One scorecard: enter results, attach evidence, save a draft and submit for
/// review; afterwards the result and the feedback. As on the web's My KPIs.
class ScorecardScreen extends ConsumerStatefulWidget {
  const ScorecardScreen({required this.scorecardId, super.key});

  final int scorecardId;

  @override
  ConsumerState<ScorecardScreen> createState() => _ScorecardScreenState();
}

class _ScorecardScreenState extends ConsumerState<ScorecardScreen> {
  final Map<int, TextEditingController> _actuals =
      <int, TextEditingController>{};
  final Map<int, TextEditingController> _comments =
      <int, TextEditingController>{};
  final TextEditingController _overall = TextEditingController();

  /// The saved values the fields were last filled from.
  String? _filledFrom;
  Map<int, String> _serverErrors = const <int, String>{};
  String? _formError;
  bool _isConflict = false;
  bool _isBusy = false;

  AsyncNotifierProvider<ScorecardController, Scorecard> get _provider =>
      scorecardControllerProvider(widget.scorecardId);

  ScorecardController get _controller => ref.read(_provider.notifier);

  @override
  void dispose() {
    for (final TextEditingController c in <TextEditingController>[
      ..._actuals.values,
      ..._comments.values,
      _overall,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  static String _savedText(num? value) =>
      value == null ? '' : ScorecardRules.number(value).replaceAll(',', '');

  static String _keyOf(Scorecard card) => <Object?>[
    card.status,
    card.employeeComment,
    for (final ScorecardItem i in card.items) ...<Object?>[
      i.id,
      i.actualValue,
      i.employeeComment,
    ],
  ].join('\u0000');

  /// Fills the fields when the saved values changed on the server. An evidence
  /// answer moves the row version only, and keeps what is being typed.
  void _fill(Scorecard card) {
    final String key = _keyOf(card);
    if (key == _filledFrom) {
      return;
    }
    _filledFrom = key;
    for (final ScorecardItem item in card.items) {
      (_actuals[item.id] ??= TextEditingController()).text = _savedText(
        item.actualValue,
      );
      (_comments[item.id] ??= TextEditingController()).text =
          item.employeeComment ?? '';
    }
    _overall.text = card.employeeComment ?? '';
  }

  bool _isDirty(Scorecard card) =>
      card.canEdit &&
      (_overall.text.trim() != (card.employeeComment ?? '') ||
          card.items.any(
            (ScorecardItem i) =>
                _actuals[i.id]!.text.trim() != _savedText(i.actualValue) ||
                _comments[i.id]!.text.trim() != (i.employeeComment ?? ''),
          ));

  num? _valueOf(Scorecard card, ScorecardItem item) => card.canEdit
      ? ScorecardRules.parse(_actuals[item.id]!.text)
      : item.actualValue;

  ScorecardResults _results(Scorecard card) => ScorecardResults(
    comment: _overall.text,
    items: <KpiResultInput>[
      for (final ScorecardItem item in card.items)
        KpiResultInput(
          itemId: item.id,
          actualValue: ScorecardRules.parse(_actuals[item.id]!.text),
          comment: _comments[item.id]!.text,
        ),
    ],
  );

  void _edited(int? itemId) => setState(() {
    _formError = null;
    _serverErrors = <int, String>{..._serverErrors}..remove(itemId);
  });

  /// Stops before calling the server when a field is plainly wrong.
  bool _isValid(Scorecard card) {
    final bool valid = card.items.every(
      (ScorecardItem i) =>
          ScorecardRules.resultError(i, _actuals[i.id]!.text) == null,
    );
    setState(
      () =>
          _formError = valid ? null : 'Please correct the highlighted results.',
    );
    return valid;
  }

  /// Runs one write; the actions wait until it answers.
  Future<bool> _run(Future<Failure?> Function() write) async {
    setState(() {
      _isBusy = true;
      _formError = null;
      _isConflict = false;
      _serverErrors = const <int, String>{};
    });
    final Failure? failure = await write();
    if (!mounted) {
      return false;
    }
    setState(() {
      _isBusy = false;
      if (failure is ConflictFailure) {
        _isConflict = true;
        _formError = failure.message;
      } else if (failure is ValidationFailure) {
        _serverErrors = ScorecardRules.itemErrors(
          failure.fieldErrors,
          ref.read(_provider).value?.items ?? const <ScorecardItem>[],
        );
        _formError = failure.message;
      }
    });
    if (failure != null) {
      AppSnackBar.failure(context, failure);
    }
    return failure == null;
  }

  Future<void> _save(Scorecard card) async {
    FocusScope.of(context).unfocus();
    if (!_isValid(card)) {
      return;
    }
    if (await _run(() => _controller.save(_results(card))) && mounted) {
      AppSnackBar.success(context, 'Draft saved. Nothing is submitted yet.');
    }
  }

  Future<void> _submit(Scorecard card, ScorecardProgress progress) async {
    FocusScope.of(context).unfocus();
    if (!_isValid(card)) {
      return;
    }
    final int files = card.items.fold(
      0,
      (int n, ScorecardItem i) => n + i.attachments.length,
    );
    final bool confirmed = await ConfirmDialog.show(
      context,
      title: 'Submit your results?',
      message:
          '${progress.entered} results and $files evidence '
          '${files == 1 ? 'file' : 'files'} go to ${card.summary.reviewer} for '
          'review. Estimated score: about '
          '${ScorecardRules.score(progress.points)}; the server calculates the '
          'official one. You cannot change results after submitting, unless '
          'the scorecard is returned to you.',
      confirmLabel: 'Submit',
      icon: Icons.send_rounded,
    );
    if (!confirmed || !mounted) {
      return;
    }
    // Unsaved changes are saved first; the submit uses that answer's version.
    final bool submitted = await _run(() async {
      if (_isDirty(card)) {
        final Failure? failure = await _controller.save(_results(card));
        if (failure != null) {
          return failure;
        }
      }
      return _controller.submit();
    });
    if (submitted && mounted) {
      final double? score = ref.read(_provider).value?.summary.overallScore;
      AppSnackBar.success(
        context,
        score == null
            ? 'Submitted for review.'
            : 'Submitted for review. Score ${ScorecardRules.score(score)}.',
      );
    }
  }

  Future<void> _addEvidence(ScorecardItem item) async {
    final Result<List<PickedFile>> picked = await ref
        .read(filePickerServiceProvider)
        .pickFiles(
          allowedExtensions: ScorecardRules.fileExtensions,
          maxSizeBytes: ScorecardRules.maxFileBytes,
        );
    if (!mounted) {
      return;
    }
    final Failure? refused = picked.failureOrNull;
    if (refused != null) {
      AppSnackBar.failure(context, refused);
      return;
    }
    final PickedFile? file = picked.valueOrNull?.firstOrNull;
    if (file == null) {
      return;
    }
    if (await _run(() => _controller.addEvidence(item.id, file)) && mounted) {
      AppSnackBar.success(context, '${file.name} added.');
    }
  }

  Future<void> _removeEvidence(ScorecardItem item, KpiAttachment file) async {
    final bool confirmed = await ConfirmDialog.show(
      context,
      title: 'Remove this file?',
      message: '${file.fileName} will be removed from ${item.kpiName}.',
      confirmLabel: 'Remove',
      isDestructive: true,
    );
    if (confirmed && mounted) {
      await _run(() => _controller.removeEvidence(item.id, file));
    }
  }

  Future<void> _openEvidence(KpiAttachment file) async {
    final Failure? failure = await _controller.open(file);
    if (failure != null && mounted) {
      AppSnackBar.failure(context, failure);
    }
  }

  Future<void> _confirmLeave() async {
    final bool leave = await ConfirmDialog.show(
      context,
      title: 'Leave without saving?',
      message: 'Your unsaved results will be lost.',
      confirmLabel: 'Leave',
      cancelLabel: 'Stay',
      isDestructive: true,
    );
    if (leave && mounted) {
      Navigator.of(context).pop();
    }
  }

  void _reload() {
    setState(() {
      _isConflict = false;
      _formError = null;
    });
    ref.invalidate(_provider);
  }

  @override
  Widget build(BuildContext context) {
    // Outside of build: setting a field's text notifies its listeners.
    ref.listen<AsyncValue<Scorecard>>(_provider, (
      AsyncValue<Scorecard>? _,
      AsyncValue<Scorecard> next,
    ) {
      if (next.value case final Scorecard card) {
        _fill(card);
      }
    });
    final AsyncValue<Scorecard> value = ref.watch(_provider);
    final Scorecard? card = value.value;
    if (card != null && _filledFrom == null) {
      _fill(card);
    }
    final bool dirty = card != null && _isDirty(card);

    return PopScope<Object?>(
      canPop: !dirty && !_isBusy,
      onPopInvokedWithResult: (bool didPop, Object? _) {
        if (!didPop && !_isBusy) {
          _confirmLeave();
        }
      },
      child: GrievanceScaffold(
        title: card?.summary.periodName ?? 'My KPIs',
        subtitle: card == null
            ? null
            : (dirty ? 'Unsaved changes' : card.status.label),
        bottomBar: card != null && card.canEdit ? _bottomBar(card) : null,
        body: AsyncValueView<Scorecard>(
          value: value,
          loadingMessages: const <String>['Fetching your scorecard…'],
          onRetry: _reload,
          data: _body,
        ),
      ),
    );
  }

  ScorecardProgress _progress(Scorecard card) => ScorecardRules.progress(
    card.items,
    (ScorecardItem item) => _valueOf(card, item),
  );

  Widget _bottomBar(Scorecard card) {
    final ScorecardProgress progress = _progress(card);
    return SafeArea(
      top: false,
      child: Padding(
        padding: EdgeInsets.all(AppSpacing.md),
        child: Row(
          children: <Widget>[
            Expanded(
              child: AppButton.secondary(
                label: 'Save draft',
                isEnabled: !_isBusy,
                onPressed: () => _save(card),
              ),
            ),
            Gap.wMd,
            Expanded(
              child: AppButton(
                label: 'Submit',
                icon: Icons.send_rounded,
                isLoading: _isBusy,
                isEnabled: progress.isComplete && !_isConflict,
                onPressed: () => _submit(card, progress),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _body(Scorecard card) {
    final ScorecardProgress progress = _progress(card);
    final ReviewAction? decision = switch (card.status) {
      ScorecardStatus.returned => card.latest('Return'),
      ScorecardStatus.rejected => card.latest('Reject'),
      _ => null,
    };
    final String? banner = ScorecardRules.banner(card, progress.left);
    final AppPalette palette = context.palette;

    return RefreshIndicator(
      onRefresh: () async {
        _reload();
        await ref.read(_provider.future);
      },
      child: ListView(
        padding: EdgeInsets.all(AppSpacing.lg),
        children: <Widget>[
          _Summary(card: card, progress: progress),
          if (_formError case final String message)
            _Notice(
              text: message,
              color: palette.danger,
              background: palette.dangerSurface,
              actionLabel: _isConflict ? 'Reload' : null,
              onAction: _reload,
            ),
          if (decision != null)
            _Notice(
              text:
                  '${decision.action == 'Return' ? 'Returned' : 'Rejected'} by '
                  '${decision.actorName}: ${decision.comment ?? ''}',
              color: palette.danger,
              background: palette.dangerSurface,
            ),
          if (banner != null)
            _Notice(
              text: banner,
              color: palette.info,
              background: palette.infoSurface,
            ),
          if (card.status.isClosed) _Feedback(card: card),
          for (final (int index, ScorecardItem item) in card.items.indexed)
            Padding(
              padding: EdgeInsets.only(top: AppSpacing.md),
              child: KpiItemCard(
                item: item,
                position: index + 1,
                actual: _actuals[item.id]!,
                comment: _comments[item.id]!,
                isEditable: card.canEdit,
                isBusy: _isBusy,
                showFeedback: card.status.isClosed,
                errorText: _serverErrors[item.id],
                onChanged: () => _edited(item.id),
                onAddEvidence: () => _addEvidence(item),
                onOpenEvidence: _openEvidence,
                onRemoveEvidence: (KpiAttachment file) =>
                    _removeEvidence(item, file),
              ),
            ),
          Gap.md,
          AppCard(
            child: card.canEdit
                ? AppTextField(
                    key: const ValueKey<String>('scorecard-comment'),
                    label: 'Overall comment',
                    showOptional: true,
                    controller: _overall,
                    isEnabled: !_isBusy,
                    minLines: 2,
                    maxLines: 6,
                    maxLength: ScorecardRules.commentMaxLength,
                    onChanged: (_) => _edited(null),
                  )
                : AppInfoRow(
                    label: 'Overall comment',
                    value: card.employeeComment ?? 'No overall comment.',
                    isMultiline: true,
                  ),
          ),
          if (card.history.isNotEmpty) ...<Widget>[
            Gap.md,
            _History(history: card.history),
          ],
        ],
      ),
    );
  }
}

class _Summary extends StatelessWidget {
  const _Summary({required this.card, required this.progress});

  final Scorecard card;
  final ScorecardProgress progress;

  @override
  Widget build(BuildContext context) {
    final TextTheme textStyles = Theme.of(context).textTheme;
    final double? official = card.canEdit ? null : card.summary.overallScore;

    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  official != null
                      ? (card.status == ScorecardStatus.finalized
                            ? 'Overall score · final'
                            : 'Overall score')
                      : (progress.isPreview
                            ? 'Preview · points so far'
                            : 'Points so far'),
                  style: textStyles.labelLarge,
                ),
              ),
              ScorecardStatusChip(status: card.status),
            ],
          ),
          Text(
            official == null && progress.entered == 0
                ? '—'
                : ScorecardRules.score(official ?? progress.points),
            style: textStyles.headlineMedium?.copyWith(
              fontWeight: FontWeight.w800,
            ),
          ),
          if (official != null && card.summary.ratingLabel != null)
            Text(card.summary.ratingLabel!, style: textStyles.titleSmall),
          AppInfoRow(
            label: 'Results entered',
            value: '${progress.entered} of ${progress.total}',
          ),
          AppInfoRow(
            label: 'Submission due',
            value: ScorecardRules.dueText(
              card.summary.submissionDueDate,
              today: DateTime.now(),
              isOpen: card.status.isOpen,
            ),
          ),
          AppInfoRow(label: 'Reviewer', value: card.summary.reviewer),
        ],
      ),
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({
    required this.text,
    required this.color,
    required this.background,
    this.actionLabel,
    this.onAction,
  });

  final String text;
  final Color color;
  final Color background;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(top: AppSpacing.md),
    child: AppCard(
      backgroundColor: background,
      borderColor: color.withValues(alpha: 0.35),
      showShadow: false,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(text),
          if (actionLabel case final String label)
            TextButton(onPressed: onAction, child: Text(label)),
        ],
      ),
    ),
  );
}

class _Feedback extends StatelessWidget {
  const _Feedback({required this.card});

  final Scorecard card;

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(top: AppSpacing.md),
    child: AppSectionCard(
      title: 'Review feedback',
      icon: Icons.rate_review_outlined,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          AppInfoRow(
            label: "Manager's overall rating",
            value: card.managerRating == null
                ? '—'
                : ScorecardRules.number(card.managerRating!),
          ),
          AppInfoRow(
            label: "Manager's comment",
            value: card.managerComment ?? '—',
            isMultiline: true,
          ),
          AppInfoRow(
            label: 'HR comment',
            value: card.hrComment ?? '—',
            isMultiline: true,
          ),
        ],
      ),
    ),
  );
}

class _History extends StatelessWidget {
  const _History({required this.history});

  final List<ReviewAction> history;

  @override
  Widget build(BuildContext context) => AppSectionCard(
    title: 'History',
    icon: Icons.history_rounded,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        for (final ReviewAction step in history.reversed)
          AppInfoRow(
            label:
                '${step.action} · ${step.actorName} · '
                '${DateFormatter.dateTime(step.occurredAt)}',
            value: step.comment ?? step.toStatus,
            isMultiline: true,
          ),
      ],
    ),
  );
}
