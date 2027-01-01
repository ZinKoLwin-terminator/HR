import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/providers/paginated_list_notifier.dart';
import 'package:hr_employee_app/features/leave/domain/entities/unpaid_day.dart';
import 'package:hr_employee_app/features/team/data/team_repository_impl.dart';
import 'package:hr_employee_app/features/team/domain/team.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';
import 'package:hr_employee_app/shared/models/paginated_state.dart';

final Provider<TeamRepository> teamRepositoryProvider =
    Provider<TeamRepository>(
      (Ref ref) => ref.watch(appConfigProvider).useMockData
          ? MockTeamRepository()
          : TeamRepositoryImpl(
              client: ref.watch(apiClientProvider),
              logger: ref.watch(appLoggerProvider),
            ),
    );

/// Nobody's manager when the server gives no answer: the menu entry then stays
/// away, and the rest of the app is unaffected.
final teamSummaryProvider = FutureProvider.autoDispose<TeamSummary>(
  (Ref ref) async =>
      (await ref.watch(teamRepositoryProvider).getSummary()).valueOrNull ??
      const TeamSummary(),
);

final teamRequestsProvider = FutureProvider.autoDispose
    .family<List<TeamRequest>, TeamRequestKind>(
      (Ref ref, TeamRequestKind kind) async =>
          (await ref.watch(teamRepositoryProvider).getRequests(kind))
              .valueOrThrow(),
    );

/// The days that become unpaid when a leave request is approved now, or null
/// when the server gave no answer: the manager is then told so.
final teamUnpaidDaysProvider = FutureProvider.autoDispose
    .family<List<UnpaidDayForecast>?, int>(
      (Ref ref, int leaveRequestId) async =>
          (await ref
                  .watch(teamRepositoryProvider)
                  .getUnpaidDays(leaveRequestId))
              .valueOrNull,
    );

final teamAttendanceProvider = FutureProvider.autoDispose
    .family<List<TeamAttendance>, DateTime>(
      (Ref ref, DateTime date) async =>
          (await ref.watch(teamRepositoryProvider).getAttendance(date))
              .valueOrThrow(),
    );

/// The leave of a month, named by its first day.
final teamLeaveProvider = FutureProvider.autoDispose
    .family<List<TeamLeave>, DateTime>(
      (Ref ref, DateTime month) async =>
          (await ref
                  .watch(teamRepositoryProvider)
                  .getLeave(month, DateTime(month.year, month.month + 1, 0)))
              .valueOrThrow(),
    );

class TeamReviewsController extends PaginatedListNotifier<TeamReview> {
  @override
  Future<Result<PaginatedResponse<TeamReview>>> fetchPage(PageRequest page) =>
      ref.read(teamRepositoryProvider).getReviews(page);

  @override
  Object identityOf(TeamReview item) => item.summary.id;
}

final teamReviewsProvider =
    AsyncNotifierProvider.autoDispose<
      TeamReviewsController,
      PaginatedState<TeamReview>
    >(TeamReviewsController.new);

class TeamReviewController extends AsyncNotifier<TeamReviewDetail> {
  TeamReviewController(this.id);

  final int id;

  @override
  Future<TeamReviewDetail> build() async =>
      (await ref.watch(teamRepositoryProvider).getReview(id)).valueOrThrow();

  /// Takes a step; its failure, or null.
  Future<Failure?> take(ReviewStep step, {String? comment, num? rating}) async {
    final TeamReviewDetail? current = state.value;
    if (current == null) {
      return const UnexpectedFailure();
    }
    final Result<TeamReviewDetail> result = await ref
        .read(teamRepositoryProvider)
        .review(current, step, comment: comment, rating: rating);
    if (result.valueOrNull case final TeamReviewDetail answer
        when ref.mounted) {
      state = AsyncValue<TeamReviewDetail>.data(answer);
      ref.invalidate(teamReviewsProvider);
      ref.invalidate(teamSummaryProvider);
    }
    return result.failureOrNull;
  }
}

final teamReviewProvider = AsyncNotifierProvider.autoDispose
    .family<TeamReviewController, TeamReviewDetail, int>(
      TeamReviewController.new,
    );
