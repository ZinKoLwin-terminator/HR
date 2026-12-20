import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/widgets/app_button.dart';
import 'package:material_ui/material_ui.dart';

/// Asks for a decision's remarks. Returns them (maybe empty), or null when
/// cancelled. With [isReasonRequired] it does not close without any.
class DecisionDialog extends StatefulWidget {
  const DecisionDialog({
    required this.title,
    required this.confirmLabel,
    required this.isReasonRequired,
    super.key,
  });

  final String title;
  final String confirmLabel;
  final bool isReasonRequired;

  static Future<String?> show(
    BuildContext context, {
    required String title,
    required String confirmLabel,
    required bool isReasonRequired,
  }) => showDialog<String>(
    context: context,
    builder: (_) => DecisionDialog(
      title: title,
      confirmLabel: confirmLabel,
      isReasonRequired: isReasonRequired,
    ),
  );

  @override
  State<DecisionDialog> createState() => _DecisionDialogState();
}

class _DecisionDialogState extends State<DecisionDialog> {
  final TextEditingController _remarks = TextEditingController();
  bool _isMissing = false;

  @override
  void dispose() {
    _remarks.dispose();
    super.dispose();
  }

  void _confirm() {
    final String text = _remarks.text.trim();
    if (widget.isReasonRequired && text.isEmpty) {
      setState(() => _isMissing = true);
      return;
    }
    Navigator.of(context).pop(text);
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(context.tr(widget.title)),
    content: TextField(
      key: const ValueKey<String>('decision-remarks'),
      controller: _remarks,
      maxLength: 250,
      minLines: 1,
      maxLines: 4,
      onChanged: (_) {
        if (_isMissing) {
          setState(() => _isMissing = false);
        }
      },
      decoration: InputDecoration(
        labelText: context.tr(widget.isReasonRequired ? 'Reason' : 'Remarks'),
        helperText: widget.isReasonRequired ? null : context.tr('Optional'),
        errorText: _isMissing ? context.tr('A reason is required.') : null,
      ),
    ),
    actionsPadding: EdgeInsets.fromLTRB(
      AppSpacing.lg,
      0,
      AppSpacing.lg,
      AppSpacing.lg,
    ),
    // Side by side, both filling their half: a lone full-width button
    // would push Cancel onto a line of its own.
    actions: <Widget>[
      Row(
        children: <Widget>[
          Expanded(
            child: AppButton.secondary(
              label: context.tr('Cancel'),
              onPressed: () => Navigator.of(context).pop(),
            ),
          ),
          Gap.wMd,
          Expanded(
            child: widget.isReasonRequired
                ? AppButton.danger(
                    label: context.tr(widget.confirmLabel),
                    onPressed: _confirm,
                  )
                : AppButton(
                    label: context.tr(widget.confirmLabel),
                    onPressed: _confirm,
                  ),
          ),
        ],
      ),
    ],
  );
}
