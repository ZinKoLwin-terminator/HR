import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:hr_employee_app/core/network/api_client.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/services/file_picker_service.dart';
import 'package:hr_employee_app/features/performance/data/models/scorecard_models.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';

/// Reads and writes the employee's own scorecards.
abstract interface class PerformanceRemoteDataSource {
  Future<PaginatedResponse<ScorecardSummary>> getScorecards(PageRequest page);

  Future<Scorecard> getById(int id);

  Future<Scorecard> saveResults(
    int id,
    String rowVersion,
    ScorecardResults results,
  );

  Future<Scorecard> submit(int id, String rowVersion);

  Future<EvidenceUpload> addEvidence(
    int itemId,
    String rowVersion,
    PickedFile file,
  );

  Future<String> removeEvidence(int id, String rowVersion);

  Future<Uint8List> downloadEvidence(int id);
}

/// Calls the mobile API.
class PerformanceRemoteDataSourceImpl implements PerformanceRemoteDataSource {
  const PerformanceRemoteDataSourceImpl(this._client);

  final ApiClient _client;

  @override
  Future<PaginatedResponse<ScorecardSummary>> getScorecards(PageRequest page) =>
      _client.getPage<ScorecardSummary>(
        ApiEndpoints.scorecards,
        page: page,
        fromItem: ScorecardModels.summary,
      );

  @override
  Future<Scorecard> getById(int id) =>
      _client.get<Scorecard>(ApiEndpoints.scorecardById(id), decode: _answer);

  @override
  Future<Scorecard> saveResults(
    int id,
    String rowVersion,
    ScorecardResults results,
  ) => _client.put<Scorecard>(
    ApiEndpoints.scorecardResults(id),
    body: ScorecardModels.resultsBody(rowVersion, results),
    decode: _answer,
  );

  @override
  Future<Scorecard> submit(int id, String rowVersion) =>
      _client.post<Scorecard>(
        ApiEndpoints.submitScorecard(id),
        body: <String, dynamic>{'rowVersion': rowVersion},
        decode: _answer,
      );

  @override
  Future<EvidenceUpload> addEvidence(
    int itemId,
    String rowVersion,
    PickedFile file,
  ) async => _client.upload<EvidenceUpload>(
    ApiEndpoints.kpiItemAttachments(itemId),
    formData: FormData.fromMap(<String, dynamic>{
      'rowVersion': rowVersion,
      'file': await MultipartFile.fromFile(file.path, filename: file.name),
    }),
    decode: (Object? data) => ScorecardModels.upload(Decode.object(data)),
  );

  @override
  Future<String> removeEvidence(int id, String rowVersion) =>
      _client.delete<String>(
        ApiEndpoints.kpiAttachment(id),
        body: <String, dynamic>{'rowVersion': rowVersion},
        decode: (Object? data) =>
            '${Decode.object(data)['scorecardRowVersion']}',
      );

  @override
  Future<Uint8List> downloadEvidence(int id) =>
      _client.downloadBytes(ApiEndpoints.kpiAttachment(id));

  static Scorecard _answer(Object? data) =>
      ScorecardModels.answer(Decode.object(data));
}
