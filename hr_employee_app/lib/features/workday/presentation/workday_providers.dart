import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/providers/paginated_list_notifier.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/features/workday/data/workday_repository_impl.dart';
import 'package:hr_employee_app/features/workday/domain/workday.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';
import 'package:hr_employee_app/shared/models/paginated_state.dart';

final Provider<WorkdayRepository> workdayRepositoryProvider =
    Provider<WorkdayRepository>(
      (Ref ref) => ref.watch(appConfigProvider).useMockData
          ? MockWorkdayRepository()
          : WorkdayRepositoryImpl(
              client: ref.watch(apiClientProvider),
              logger: ref.watch(appLoggerProvider),
            ),
    );

class WorkRequestsController extends PaginatedListNotifier<WorkRequest> {
  WorkRequestsController(this.kind);

  final WorkRequestKind kind;

  @override
  Future<Result<PaginatedResponse<WorkRequest>>> fetchPage(PageRequest page) =>
      ref.read(workdayRepositoryProvider).getRequests(kind, page: page);

  @override
  Object identityOf(WorkRequest item) => item.id;

  /// Sends a request; its failure, or null.
  Future<Failure?> create(WorkRequestInput input) async {
    final Result<void> result = await ref
        .read(workdayRepositoryProvider)
        .create(kind, input);
    if (result.isSuccess && ref.mounted) {
      if (kind == WorkRequestKind.overtime) {
        ref.invalidate(requestedOvertimeDatesProvider);
      }
      ref.invalidateSelf();
    }
    return result.failureOrNull;
  }
}

final workRequestsProvider = AsyncNotifierProvider.autoDispose
    .family<
      WorkRequestsController,
      PaginatedState<WorkRequest>,
      WorkRequestKind
    >(WorkRequestsController.new);

/// The days (`yyyy-MM-dd`) of the employee's newest overtime requests, whatever
/// their status: the server takes one request a day.
final requestedOvertimeDatesProvider = FutureProvider.autoDispose<Set<String>>(
  (Ref ref) async =>
      (await readRequestedOvertimeDates(ref.watch(workdayRepositoryProvider)))
          .valueOrThrow(),
);

/// A direct read, for a caller that shows nothing while it waits.
Future<Result<Set<String>>> readRequestedOvertimeDates(
  WorkdayRepository repository,
) async {
  final Result<PaginatedResponse<WorkRequest>> result = await repository
      .getRequests(
        WorkRequestKind.overtime,
        page: const PageRequest(pageSize: 100),
      );
  return result.fold(
    onSuccess: (PaginatedResponse<WorkRequest> page) =>
        Result<Set<String>>.success(<String>{
          for (final WorkRequest request in page.items)
            DateFormatter.toApiDate(request.date),
        }),
    onFailure: Result<Set<String>>.failure,
  );
}

/// The overtime rules in force on a date (without a time).
final overtimeRulesProvider = FutureProvider.autoDispose
    .family<OvertimeRules, DateTime>(
      (Ref ref, DateTime date) async =>
          (await ref.watch(workdayRepositoryProvider).getOvertimeRules(date))
              .valueOrThrow(),
    );

final scheduleProvider = FutureProvider.autoDispose
    .family<List<ScheduleDay>, DateTime>(
      (Ref ref, DateTime day) async =>
          (await ref.watch(workdayRepositoryProvider).getSchedule(day))
              .valueOrThrow(),
    );

final holidaysProvider = FutureProvider.autoDispose.family<List<Holiday>, int>(
  (Ref ref, int year) async =>
      (await ref.watch(workdayRepositoryProvider).getHolidays(year))
          .valueOrThrow(),
);

final documentsProvider = FutureProvider.autoDispose<List<EmployeeDocument>>(
  (Ref ref) async => (await ref.watch(workdayRepositoryProvider).getDocuments())
      .valueOrThrow(),
);
