import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/services/file_picker_service.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';

/// The employee's own KPI scorecards.
abstract interface class PerformanceRepository {
  /// Newest period first.
  Future<Result<PaginatedResponse<ScorecardSummary>>> getScorecards({
    required PageRequest page,
  });

  Future<Result<Scorecard>> getById(int id);

  /// Saves a draft. Nothing is submitted.
  Future<Result<Scorecard>> saveResults(
    int id, {
    required String rowVersion,
    required ScorecardResults results,
  });

  /// Submits the saved results for review.
  Future<Result<Scorecard>> submit(int id, {required String rowVersion});

  Future<Result<EvidenceUpload>> addEvidence(
    int itemId, {
    required String rowVersion,
    required PickedFile file,
  });

  /// Returns the scorecard's new row version.
  Future<Result<String>> removeEvidence(int id, {required String rowVersion});

  /// Downloads a file to app-private storage and opens it.
  Future<Result<void>> openEvidence(KpiAttachment attachment);

  /// Deletes downloaded files. Called on sign-out; never fails.
  Future<void> clearDownloads();
}
