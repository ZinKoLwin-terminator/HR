import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/core/widgets/app_text_field.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/features/performance/domain/scorecard_rules.dart';
import 'package:material_ui/material_ui.dart';

/// One KPI: how it is scored, the result input that fits its measurement, what
/// the result earns, a comment and the evidence files. Read-only without
/// [isEditable].
class KpiItemCard extends StatelessWidget {
  const KpiItemCard({
    required this.item,
    required this.position,
    required this.actual,
    required this.comment,
    required this.isEditable,
    required this.isBusy,
    required this.showFeedback,
    required this.onChanged,
    required this.onAddEvidence,
    required this.onOpenEvidence,
    required this.onRemoveEvidence,
    super.key,
    this.errorText,
  });

  final ScorecardItem item;
  final int position;

  /// What is typed (or chosen: `1`, `0`, a rating).
  final TextEditingController actual;
  final TextEditingController comment;
  final bool isEditable;
  final bool isBusy;
  final bool showFeedback;

  /// The server's word on this KPI, until it is edited.
  final String? errorText;
  final VoidCallback onChanged;
  final VoidCallback onAddEvidence;
  final ValueChanged<KpiAttachment> onOpenEvidence;
  final ValueChanged<KpiAttachment> onRemoveEvidence;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;
    final TextStyle? muted = textStyles.bodySmall?.copyWith(
      color: palette.textSecondary,
    );

    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            '$position. ${item.kpiName}',
            style: textStyles.titleSmall?.copyWith(fontWeight: FontWeight.w800),
          ),
          Text('${item.kpiCode} · ${item.categoryName}', style: muted),
          Gap.xs,
          Text(ScorecardRules.plainRule(item), style: muted),
          Gap.xs,
          Text(
            'Target ${ScorecardRules.targetText(item)}   ·   '
            'Weight ${ScorecardRules.number(item.weight)}%',
            style: textStyles.labelLarge,
          ),
          Gap.md,
          if (isEditable)
            _input(context)
          else
            AppInfoRow(
              label: 'Your result',
              value: ScorecardRules.actualText(item) ?? 'No result',
            ),
          Gap.sm,
          _score(context),
          Gap.md,
          if (isEditable)
            AppTextField(
              key: ValueKey<String>('kpi-comment-${item.id}'),
              label: 'Comment for your reviewer',
              showOptional: true,
              controller: comment,
              isEnabled: !isBusy,
              maxLength: ScorecardRules.commentMaxLength,
              minLines: 1,
              maxLines: 4,
              onChanged: (_) => onChanged(),
            )
          else if (item.employeeComment case final String text)
            AppInfoRow(label: 'Your comment', value: text, isMultiline: true),
          if (isEditable || item.attachments.isNotEmpty) _evidence(context),
          if (showFeedback &&
              (item.managerRating != null || item.managerComment != null))
            AppInfoRow(
              label: 'Manager',
              value: <String>[
                if (item.managerRating case final double rating)
                  'Rating ${ScorecardRules.number(rating)} of 5.',
                ?item.managerComment,
              ].join(' '),
              isMultiline: true,
            ),
        ],
      ),
    );
  }

  Widget _input(BuildContext context) {
    final List<int>? steps = switch (ScorecardRules.kindOf(item)) {
      ResultKind.boolean => const <int>[1, 0],
      ResultKind.rating => ScorecardRules.ratingSteps(item),
      ResultKind.number => null,
    };
    final bool isBoolean = ScorecardRules.kindOf(item) == ResultKind.boolean;
    final String? error =
        errorText ?? ScorecardRules.resultError(item, actual.text);

    if (steps == null) {
      return AppTextField(
        key: ValueKey<String>('kpi-actual-${item.id}'),
        label: 'Your result',
        controller: actual,
        hint: 'Enter result',
        helperText: actual.text.trim().isEmpty
            ? 'Required before you submit'
            : null,
        errorText: error,
        isEnabled: !isBusy,
        keyboardType: const TextInputType.numberWithOptions(
          decimal: true,
          signed: true,
        ),
        suffix: item.unit == null
            ? null
            : Padding(
                padding: EdgeInsets.symmetric(horizontal: AppSpacing.md),
                child: Center(widthFactor: 1, child: Text(item.unit!)),
              ),
        onChanged: (_) => onChanged(),
      );
    }

    final num? chosen = ScorecardRules.parse(actual.text);
    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          isBoolean ? 'Your result' : 'Your rating',
          style: textStyles.labelLarge,
        ),
        Gap.xs,
        Wrap(
          spacing: AppSpacing.sm,
          runSpacing: AppSpacing.xs,
          children: <Widget>[
            for (final int step in steps)
              ChoiceChip(
                key: ValueKey<String>('kpi-choice-${item.id}-$step'),
                label: Text(
                  isBoolean ? (step == 1 ? 'Done' : 'Not done') : '$step',
                ),
                selected: chosen == step,
                onSelected: isBusy
                    ? null
                    : (bool selected) {
                        // Tapping the chosen one again clears the result.
                        actual.text = selected ? '$step' : '';
                        onChanged();
                      },
              ),
          ],
        ),
        if (error != null)
          Text(
            error,
            style: textStyles.bodySmall?.copyWith(color: palette.danger),
          )
        else if (chosen == null)
          Text(
            'Required before you submit',
            style: textStyles.bodySmall?.copyWith(color: palette.textTertiary),
          ),
      ],
    );
  }

  Widget _score(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;
    final ItemScore? score = ScorecardRules.itemScore(
      item,
      isEditable ? ScorecardRules.parse(actual.text) : item.actualValue,
    );
    if (score == null) {
      return const SizedBox.shrink();
    }
    final double pct = score.achievementPct;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          '${score.isPreview ? 'Preview ≈ ' : 'Achievement '}'
          '${ScorecardRules.score(pct)}%   ·   Points '
          '${ScorecardRules.score(score.points)} / '
          '${ScorecardRules.number(item.weight)}',
          style: textStyles.labelMedium,
        ),
        Gap.xs,
        LinearProgressIndicator(
          value: (pct / 100).clamp(0, 1),
          color: pct >= 100
              ? palette.success
              : (pct >= 80 ? palette.warning : palette.danger),
          backgroundColor: palette.surfaceMuted,
        ),
      ],
    );
  }

  Widget _evidence(BuildContext context) {
    final bool isFull =
        item.attachments.length >= ScorecardRules.maxFilesPerKpi;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        for (final KpiAttachment file in item.attachments)
          Row(
            children: <Widget>[
              Expanded(
                child: TextButton.icon(
                  onPressed: () => onOpenEvidence(file),
                  icon: const Icon(Icons.attach_file_rounded),
                  label: Align(
                    alignment: AlignmentDirectional.centerStart,
                    child: Text(
                      '${file.fileName} (${_size(file.sizeBytes)})',
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ),
              ),
              if (isEditable)
                IconButton(
                  tooltip: 'Remove ${file.fileName}',
                  onPressed: isBusy ? null : () => onRemoveEvidence(file),
                  icon: const Icon(Icons.close_rounded),
                ),
            ],
          ),
        if (isEditable)
          TextButton.icon(
            key: ValueKey<String>('kpi-evidence-${item.id}'),
            onPressed: isBusy || isFull ? null : onAddEvidence,
            icon: const Icon(Icons.add_rounded),
            label: Text(
              'Evidence ${item.attachments.length}/'
              '${ScorecardRules.maxFilesPerKpi}',
            ),
          ),
      ],
    );
  }

  static String _size(int bytes) => bytes < 1024 * 1024
      ? '${(bytes / 1024).ceil()} KB'
      : '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
}
