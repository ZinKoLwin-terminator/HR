import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/app/config/app_config.dart';
import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/providers/core_providers.dart';
import 'package:hr_employee_app/core/providers/paginated_list_notifier.dart';
import 'package:hr_employee_app/core/services/file_picker_service.dart';
import 'package:hr_employee_app/features/performance/data/datasources/performance_mock_datasource.dart';
import 'package:hr_employee_app/features/performance/data/datasources/performance_remote_datasource.dart';
import 'package:hr_employee_app/features/performance/data/repositories/performance_repository_impl.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/features/performance/domain/repositories/performance_repository.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';
import 'package:hr_employee_app/shared/models/paginated_state.dart';

final Provider<PerformanceRemoteDataSource> performanceDataSourceProvider =
    Provider<PerformanceRemoteDataSource>((Ref ref) {
      final AppConfig config = ref.watch(appConfigProvider);
      return config.useMockData
          ? PerformanceMockDataSource()
          : PerformanceRemoteDataSourceImpl(ref.watch(apiClientProvider));
    });

final Provider<PerformanceRepository> performanceRepositoryProvider =
    Provider<PerformanceRepository>(
      (Ref ref) => PerformanceRepositoryImpl(
        remote: ref.watch(performanceDataSourceProvider),
        logger: ref.watch(appLoggerProvider),
      ),
    );

/// The employee's scorecards, newest period first.
class MyScorecardsController extends PaginatedListNotifier<ScorecardSummary> {
  @override
  Future<Result<PaginatedResponse<ScorecardSummary>>> fetchPage(
    PageRequest page,
  ) => ref.read(performanceRepositoryProvider).getScorecards(page: page);

  @override
  Object identityOf(ScorecardSummary item) => item.id;
}

/// Dropped with its screen, so the next person to sign in never sees it.
final myScorecardsControllerProvider =
    AsyncNotifierProvider.autoDispose<
      MyScorecardsController,
      PaginatedState<ScorecardSummary>
    >(MyScorecardsController.new);

/// One scorecard and its writes. Holds the latest answer, so each write sends
/// the latest row version. A write returns its failure, or null.
class ScorecardController extends AsyncNotifier<Scorecard> {
  ScorecardController(this.id);

  final int id;

  PerformanceRepository get _repository =>
      ref.read(performanceRepositoryProvider);

  @override
  Future<Scorecard> build() async {
    final Result<Scorecard> result = await ref
        .watch(performanceRepositoryProvider)
        .getById(id);
    return result.valueOrThrow();
  }

  Future<Failure?> save(ScorecardResults results) => _apply(
    (Scorecard card) => _repository.saveResults(
      id,
      rowVersion: card.rowVersion,
      results: results,
    ),
    (Scorecard _, Scorecard saved) => saved,
  );

  Future<Failure?> submit() => _apply(
    (Scorecard card) => _repository.submit(id, rowVersion: card.rowVersion),
    (Scorecard _, Scorecard submitted) => submitted,
  );

  Future<Failure?> addEvidence(int itemId, PickedFile file) => _apply(
    (Scorecard card) => _repository.addEvidence(
      itemId,
      rowVersion: card.rowVersion,
      file: file,
    ),
    (Scorecard card, EvidenceUpload upload) => card.withEvidence(
      itemId,
      upload.rowVersion,
      (List<KpiAttachment> files) => <KpiAttachment>[
        ...files,
        upload.attachment,
      ],
    ),
  );

  Future<Failure?> removeEvidence(int itemId, KpiAttachment file) => _apply(
    (Scorecard card) =>
        _repository.removeEvidence(file.id, rowVersion: card.rowVersion),
    (Scorecard card, String rowVersion) => card.withEvidence(
      itemId,
      rowVersion,
      (List<KpiAttachment> files) =>
          files.where((KpiAttachment f) => f.id != file.id).toList(),
    ),
  );

  Future<Failure?> open(KpiAttachment file) async =>
      (await _repository.openEvidence(file)).failureOrNull;

  Future<Failure?> _apply<T>(
    Future<Result<T>> Function(Scorecard card) write,
    Scorecard Function(Scorecard card, T answer) change,
  ) async {
    final Scorecard? card = state.value;
    if (card == null) {
      return const UnexpectedFailure();
    }
    final Result<T> result = await write(card);
    return result.fold(
      onSuccess: (T answer) {
        if (ref.mounted) {
          state = AsyncValue<Scorecard>.data(change(card, answer));
          ref.invalidate(myScorecardsControllerProvider);
        }
        return null;
      },
      onFailure: (Failure failure) => failure,
    );
  }
}

/// Dropped when the screen closes, so opening it again reads it afresh.
final scorecardControllerProvider = AsyncNotifierProvider.autoDispose
    .family<ScorecardController, Scorecard, int>(ScorecardController.new);
