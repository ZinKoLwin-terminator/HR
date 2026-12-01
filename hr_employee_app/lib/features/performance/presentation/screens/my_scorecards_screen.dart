import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/core/widgets/async_value_view.dart';
import 'package:hr_employee_app/core/widgets/paginated_list_view.dart';
import 'package:hr_employee_app/core/widgets/status_chip.dart';
import 'package:hr_employee_app/features/grievance/presentation/widgets/grievance_header.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/features/performance/domain/scorecard_rules.dart';
import 'package:hr_employee_app/features/performance/presentation/providers/performance_providers.dart';
import 'package:hr_employee_app/features/performance/presentation/widgets/scorecard_status_chip.dart';
import 'package:hr_employee_app/shared/models/paginated_state.dart';
import 'package:material_ui/material_ui.dart';

/// The employee's KPI scorecards, newest period first.
class MyScorecardsScreen extends ConsumerWidget {
  const MyScorecardsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<PaginatedState<ScorecardSummary>> scorecards = ref.watch(
      myScorecardsControllerProvider,
    );

    return GrievanceScaffold(
      title: 'My KPIs',
      subtitle: 'Enter your results and submit them for review',
      body: AsyncValueView<PaginatedState<ScorecardSummary>>(
        value: scorecards,
        loadingMessages: const <String>[
          'Fetching your scorecards…',
          'Almost there…',
        ],
        loading: const PaginatedListSkeleton(lines: 3),
        onRetry: () => ref.invalidate(myScorecardsControllerProvider),
        data: (PaginatedState<ScorecardSummary> state) =>
            PaginatedListView<ScorecardSummary>(
              items: state.items,
              hasMore: state.hasMore,
              isLoadingMore: state.isLoadingMore,
              loadMoreFailure: state.loadMoreFailure,
              padding: EdgeInsets.all(AppSpacing.lg),
              header: _ScoreHistory(cards: state.items),
              separator: SizedBox(height: AppSpacing.md),
              onRefresh: () =>
                  ref.read(myScorecardsControllerProvider.notifier).refresh(),
              onLoadMore: () =>
                  ref.read(myScorecardsControllerProvider.notifier).loadMore(),
              emptyTitle: 'No scorecards yet',
              emptyMessage:
                  'Your KPIs appear here once HR has planned them for an '
                  'evaluation period.',
              emptyIcon: Icons.flag_outlined,
              itemBuilder: (
                BuildContext context,
                ScorecardSummary card,
                int index,
              ) => _ScorecardTile(card: card),
            ),
      ),
    );
  }
}

/// The finalized scores of the loaded periods, oldest first.
class _ScoreHistory extends StatelessWidget {
  const _ScoreHistory({required this.cards});

  final List<ScorecardSummary> cards;

  static const double _height = 72;

  @override
  Widget build(BuildContext context) {
    final List<ScorecardSummary> scored = cards
        .where(
          (ScorecardSummary c) =>
              c.status == ScorecardStatus.finalized && c.overallScore != null,
        )
        .take(6)
        .toList()
        .reversed
        .toList();
    if (scored.length < 2) {
      return const SizedBox.shrink();
    }
    final double top = scored.fold(
      100,
      (double m, ScorecardSummary c) =>
          c.overallScore! > m ? c.overallScore! : m,
    );
    final TextTheme textStyles = Theme.of(context).textTheme;
    return Padding(
      padding: EdgeInsets.only(bottom: AppSpacing.md),
      child: AppSectionCard(
        title: context.tr('Score history'),
        icon: Icons.bar_chart_rounded,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: <Widget>[
            for (final ScorecardSummary c in scored)
              Expanded(
                child: Column(
                  children: <Widget>[
                    Text(
                      ScorecardRules.score(c.overallScore!),
                      style: textStyles.labelSmall,
                    ),
                    Container(
                      height: _height * c.overallScore! / top,
                      margin: EdgeInsets.symmetric(horizontal: AppSpacing.xs),
                      decoration: BoxDecoration(
                        color: Theme.of(context).colorScheme.primary,
                        borderRadius: AppRadius.field,
                      ),
                    ),
                    Text(
                      c.periodName,
                      style: textStyles.labelSmall,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _ScorecardTile extends StatelessWidget {
  const _ScorecardTile({required this.card});

  final ScorecardSummary card;

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;
    final double? score = card.overallScore;
    final TextStyle? muted = textStyles.bodySmall?.copyWith(
      color: palette.textSecondary,
    );

    return AppCard(
      onTap: () => context.pushNamed(
        RouteNames.scorecard,
        pathParameters: <String, String>{RouteParams.scorecardId: '${card.id}'},
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  card.periodName,
                  style: textStyles.titleSmall?.copyWith(
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              ScorecardStatusChip(status: card.status),
            ],
          ),
          Gap.sm,
          Text(
            '${card.itemCount} KPIs · reviewer ${card.reviewer}',
            style: muted,
          ),
          Text(
            'Due ${ScorecardRules.dueText(card.submissionDueDate, today: DateTime.now(), isOpen: card.status.isOpen)}',
            style: muted,
          ),
          if (ScorecardRules.isLate(card)) ...<Widget>[
            Gap.xs,
            const StatusChip(
              label: 'Submitted late',
              tone: StatusTone.warning,
              isCompact: true,
            ),
          ],
          Gap.sm,
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  score == null
                      ? 'No score yet'
                      : <String>[
                          ScorecardRules.score(score),
                          ?card.ratingLabel,
                        ].join(' · '),
                  style: textStyles.titleSmall,
                ),
              ),
              Text(
                card.status.isOpen ? 'Continue' : 'View',
                style: textStyles.labelLarge?.copyWith(
                  color: Theme.of(context).colorScheme.primary,
                ),
              ),
              const Icon(Icons.chevron_right_rounded),
            ],
          ),
        ],
      ),
    );
  }
}
