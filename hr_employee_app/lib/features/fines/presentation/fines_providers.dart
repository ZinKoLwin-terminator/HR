import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/providers/paginated_list_notifier.dart';
import 'package:hr_employee_app/features/fines/data/fines_repository_impl.dart';
import 'package:hr_employee_app/features/fines/domain/my_fine.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';
import 'package:hr_employee_app/shared/models/paginated_state.dart';

final Provider<FinesRepository> finesRepositoryProvider =
    Provider<FinesRepository>(
      (Ref ref) => ref.watch(appConfigProvider).useMockData
          ? MockFinesRepository()
          : FinesRepositoryImpl(
              client: ref.watch(apiClientProvider),
              logger: ref.watch(appLoggerProvider),
            ),
    );

class MyFinesController extends PaginatedListNotifier<MyFine> {
  @override
  Future<Result<PaginatedResponse<MyFine>>> fetchPage(PageRequest page) =>
      ref.read(finesRepositoryProvider).getFines(page: page);

  @override
  Object identityOf(MyFine item) => item.id;
}

/// Dropped with its screen, so the next person to sign in never sees it.
final myFinesProvider =
    AsyncNotifierProvider.autoDispose<
      MyFinesController,
      PaginatedState<MyFine>
    >(MyFinesController.new);

final fineTotalsProvider = FutureProvider.autoDispose<FineTotals>(
  (Ref ref) async =>
      (await ref.watch(finesRepositoryProvider).getTotals()).valueOrThrow(),
);
