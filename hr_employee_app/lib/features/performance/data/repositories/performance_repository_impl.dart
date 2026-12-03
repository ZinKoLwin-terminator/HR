import 'package:hr_employee_app/core/errors/repository_guard.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/services/file_picker_service.dart';
import 'package:hr_employee_app/core/utils/app_logger.dart';
import 'package:hr_employee_app/features/performance/data/datasources/evidence_file_store.dart';
import 'package:hr_employee_app/features/performance/data/datasources/performance_remote_datasource.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/features/performance/domain/repositories/performance_repository.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';

/// Log lines carry the operation only: never a result, comment or file name.
class PerformanceRepositoryImpl
    with RepositoryGuard
    implements PerformanceRepository {
  PerformanceRepositoryImpl({
    required this._remote,
    required this.logger,
    EvidenceFileStore? files,
  }) : _files = files ?? createEvidenceFileStore();

  final PerformanceRemoteDataSource _remote;
  final EvidenceFileStore _files;

  @override
  final AppLogger logger;

  @override
  Future<Result<PaginatedResponse<ScorecardSummary>>> getScorecards({
    required PageRequest page,
  }) => guard(operation: 'getScorecards', () => _remote.getScorecards(page));

  @override
  Future<Result<Scorecard>> getById(int id) =>
      guard(operation: 'getScorecard', () => _remote.getById(id));

  @override
  Future<Result<Scorecard>> saveResults(
    int id, {
    required String rowVersion,
    required ScorecardResults results,
  }) => guard(
    operation: 'saveScorecardResults',
    () => _remote.saveResults(id, rowVersion, results),
  );

  @override
  Future<Result<Scorecard>> submit(int id, {required String rowVersion}) =>
      guard(operation: 'submitScorecard', () => _remote.submit(id, rowVersion));

  @override
  Future<Result<EvidenceUpload>> addEvidence(
    int itemId, {
    required String rowVersion,
    required PickedFile file,
  }) => guard(
    operation: 'addEvidence',
    () => _remote.addEvidence(itemId, rowVersion, file),
  );

  @override
  Future<Result<String>> removeEvidence(int id, {required String rowVersion}) =>
      guard(
        operation: 'removeEvidence',
        () => _remote.removeEvidence(id, rowVersion),
      );

  @override
  Future<Result<void>> openEvidence(KpiAttachment attachment) =>
      guard(operation: 'openEvidence', () async {
        await _files.openOrThrow(
          attachment.fileName,
          attachment.contentType,
          await _remote.downloadEvidence(attachment.id),
        );
      });

  @override
  Future<void> clearDownloads() async {
    try {
      await _files.clear();
    } on Object catch (error) {
      logger.warning('Could not clear evidence files: ${error.runtimeType}');
    }
  }
}
