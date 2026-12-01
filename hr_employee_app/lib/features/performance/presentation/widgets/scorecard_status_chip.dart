import 'package:hr_employee_app/core/widgets/status_chip.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:material_ui/material_ui.dart';

class ScorecardStatusChip extends StatelessWidget {
  const ScorecardStatusChip({required this.status, super.key});

  final ScorecardStatus status;

  @override
  Widget build(BuildContext context) => StatusChip(
    label: status.label,
    tone: switch (status) {
      ScorecardStatus.draft => StatusTone.warning,
      ScorecardStatus.returned ||
      ScorecardStatus.rejected => StatusTone.negative,
      ScorecardStatus.finalized => StatusTone.positive,
      ScorecardStatus.unknown => StatusTone.neutral,
      _ => StatusTone.info,
    },
    isCompact: true,
  );
}
