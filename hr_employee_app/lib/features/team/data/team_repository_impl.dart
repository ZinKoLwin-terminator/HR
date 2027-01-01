import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/repository_guard.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/network/api_client.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/utils/app_logger.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/features/leave/data/models/unpaid_day_models.dart';
import 'package:hr_employee_app/features/leave/domain/entities/unpaid_day.dart';
import 'package:hr_employee_app/features/performance/data/datasources/evidence_file_store.dart';
import 'package:hr_employee_app/features/performance/data/models/scorecard_models.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/features/team/domain/team.dart';
import 'package:hr_employee_app/shared/helpers/mock_support.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';

/// Calls the mobile API (`docs/api_contracts.md` §13).
class TeamRepositoryImpl with RepositoryGuard implements TeamRepository {
  TeamRepositoryImpl({
    required this._client,
    required this.logger,
    EvidenceFileStore? files,
  }) : _files = files ?? createEvidenceFileStore();

  final ApiClient _client;
  final EvidenceFileStore _files;

  @override
  final AppLogger logger;

  @override
  Future<Result<TeamSummary>> getSummary() => guard(
    operation: 'getTeamSummary',
    () => _client.get<TeamSummary>(
      ApiEndpoints.teamSummary,
      decode: (Object? data) => summaryFromJson(Decode.object(data)),
    ),
  );

  @override
  Future<Result<List<TeamRequest>>> getRequests(TeamRequestKind kind) => guard(
    operation: 'getTeamRequests',
    () => _client.get<List<TeamRequest>>(
      ApiEndpoints.teamRequests(kind.wire),
      decode: (Object? data) =>
          Decode.objectList(data).map(requestFromJson).toList(),
    ),
  );

  @override
  Future<Result<List<UnpaidDayForecast>>> getUnpaidDays(int leaveRequestId) =>
      guard(
        operation: 'getTeamUnpaidDays',
        () => _client.get<List<UnpaidDayForecast>>(
          ApiEndpoints.teamUnpaidDays(leaveRequestId),
          decode: UnpaidDayModels.forecasts,
        ),
      );

  @override
  Future<Result<void>> decide(
    TeamRequestKind kind,
    TeamRequest request, {
    required bool approve,
    String? remarks,
  }) => guard(
    operation: 'decideTeamRequest',
    () => _client.postVoid(
      ApiEndpoints.teamDecision(
        kind.wire,
        request.id,
        approve ? 'approve' : 'reject',
      ),
      body: <String, dynamic>{
        'rowVersion': request.rowVersion,
        'remarks': remarks,
      },
    ),
  );

  @override
  Future<Result<List<TeamAttendance>>> getAttendance(DateTime date) => guard(
    operation: 'getTeamAttendance',
    () => _client.get<List<TeamAttendance>>(
      ApiEndpoints.teamAttendance,
      queryParameters: <String, dynamic>{'date': DateFormatter.toApiDate(date)},
      decode: (Object? data) => <TeamAttendance>[
        for (final Map<String, dynamic> json in Decode.objectList(data))
          TeamAttendance(
            employeeName: '${json['employeeName']}',
            employeeCode: '${json['employeeCode']}',
            status: '${json['status']}',
            lateMinutes: (json['lateMinutes'] as num?)?.toInt() ?? 0,
            checkIn: _time(json['checkIn']),
            checkOut: _time(json['checkOut']),
          ),
      ],
    ),
  );

  @override
  Future<Result<List<TeamLeave>>> getLeave(DateTime from, DateTime to) => guard(
    operation: 'getTeamLeave',
    () => _client.get<List<TeamLeave>>(
      ApiEndpoints.teamLeave,
      queryParameters: <String, dynamic>{
        'from': DateFormatter.toApiDate(from),
        'to': DateFormatter.toApiDate(to),
      },
      decode: (Object? data) => <TeamLeave>[
        for (final Map<String, dynamic> json in Decode.objectList(data))
          TeamLeave(
            employeeName: '${json['employeeName']}',
            leaveType: '${json['leaveType']}',
            status: '${json['status']}',
            start: DateFormatter.parseApiDate('${json['startDate']}')!,
            end: DateFormatter.parseApiDate('${json['endDate']}')!,
            isHalfDay: json['halfDay'] == true,
            applicationNo: '${json['applicationNo'] ?? ''}',
            employeeCode: '${json['employeeCode'] ?? ''}',
            days: json['days'] as num?,
            reason: '${json['reason'] ?? ''}',
            appliedOn: DateFormatter.parseApiDate('${json['appliedOn']}'),
            actionedByName: json['actionedByName'] as String?,
            actionedOn: DateFormatter.parseApiDate('${json['actionedOn']}'),
            approverRemarks: json['approverRemarks'] as String?,
            unpaidDays: UnpaidDayModels.days(json['unpaidDays']),
          ),
      ],
    ),
  );

  @override
  Future<Result<PaginatedResponse<TeamReview>>> getReviews(PageRequest page) =>
      guard(
        operation: 'getTeamReviews',
        () => _client.getPage<TeamReview>(
          ApiEndpoints.teamReviews,
          page: page,
          fromItem: (Map<String, dynamic> json) => TeamReview(
            employeeName: '${json['employeeName']}',
            summary: ScorecardModels.summary(json),
          ),
        ),
      );

  @override
  Future<Result<TeamReviewDetail>> getReview(int id) => guard(
    operation: 'getTeamReview',
    () => _client.get<TeamReviewDetail>(
      ApiEndpoints.teamReview(id),
      decode: _review,
    ),
  );

  @override
  Future<Result<TeamReviewDetail>> review(
    TeamReviewDetail review,
    ReviewStep step, {
    String? comment,
    num? rating,
  }) => guard(
    operation: 'reviewScorecard',
    () => _client.post<TeamReviewDetail>(
      ApiEndpoints.teamReviewStep(review.card.id, step.wire),
      body: <String, dynamic>{
        'rowVersion': review.card.rowVersion,
        'comment': comment,
        // On approval the comment is the manager's review comment too.
        if (step == ReviewStep.approve) ...<String, dynamic>{
          'managerRating': rating,
          'managerComment': comment,
        },
      },
      decode: _review,
    ),
  );

  @override
  Future<Result<void>> openEvidence(KpiAttachment attachment) =>
      guard(operation: 'openTeamEvidence', () async {
        await _files.openOrThrow(
          attachment.fileName,
          attachment.contentType,
          await _client.downloadBytes(ApiEndpoints.teamEvidence(attachment.id)),
        );
      });

  static TeamReviewDetail _review(Object? data) {
    final Map<String, dynamic> json = Decode.object(data);
    return TeamReviewDetail(
      employeeName: '${json['employeeName']}',
      card: ScorecardModels.answer(<String, dynamic>{
        'scorecard': json,
        'canEdit': false,
      }),
    );
  }

  static TeamSummary summaryFromJson(Map<String, dynamic> json) {
    int number(String key) => (json[key] as num?)?.toInt() ?? 0;
    return TeamSummary(
      directReports: number('directReports'),
      canApproveLeave: json['canApproveLeave'] == true,
      canApproveAttendance: json['canApproveAttendance'] == true,
      canReviewKpi: json['canReviewKpi'] == true,
      pendingLeave: number('pendingLeave'),
      pendingAdjustments: number('pendingAdjustments'),
      pendingOvertime: number('pendingOvertime'),
      pendingReviews: number('pendingReviews'),
    );
  }

  static TeamRequest requestFromJson(Map<String, dynamic> json) => TeamRequest(
    id: (json['id'] as num).toInt(),
    employeeName: '${json['employeeName']}',
    employeeCode: '${json['employeeCode']}',
    title: '${json['title']}',
    detail: '${json['detail']}',
    start: DateFormatter.parseApiDate('${json['startDate']}')!,
    end: DateFormatter.parseApiDate('${json['endDate']}')!,
    reason: '${json['reason'] ?? ''}',
    rowVersion: '${json['rowVersion']}',
  );

  static String? _time(Object? value) =>
      value is String && value.length >= 5 ? value.substring(0, 5) : null;
}

/// Sample data for the session. NOT A BACKEND.
class MockTeamRepository implements TeamRepository {
  final Map<TeamRequestKind, List<TeamRequest>> _requests =
      <TeamRequestKind, List<TeamRequest>>{
        TeamRequestKind.leave: <TeamRequest>[
          TeamRequest(
            id: 1,
            employeeName: 'Ko Ko Gyi',
            employeeCode: 'EMP-00502',
            title: 'Annual Leave',
            detail: '2 day(s)',
            start: MockSupport.today.add(const Duration(days: 7)),
            end: MockSupport.today.add(const Duration(days: 8)),
            reason: 'Family visit',
            rowVersion: 'mock',
          ),
        ],
        TeamRequestKind.adjustment: <TeamRequest>[],
        TeamRequestKind.overtime: <TeamRequest>[
          TeamRequest(
            id: 2,
            employeeName: 'Ko Ko Gyi',
            employeeCode: 'EMP-00502',
            title: 'Overtime',
            detail: '18:00 to 20:00 (2h 00m)',
            start: MockSupport.daysAgo(1),
            end: MockSupport.daysAgo(1),
            reason: 'Stock count',
            rowVersion: 'mock',
          ),
        ],
      };

  @override
  Future<Result<TeamSummary>> getSummary() async => Result<TeamSummary>.success(
    TeamSummary(
      directReports: 1,
      canApproveLeave: true,
      canApproveAttendance: true,
      pendingLeave: _requests[TeamRequestKind.leave]!.length,
      pendingOvertime: _requests[TeamRequestKind.overtime]!.length,
    ),
  );

  @override
  Future<Result<List<TeamRequest>>> getRequests(TeamRequestKind kind) async =>
      Result<List<TeamRequest>>.success(List<TeamRequest>.of(_requests[kind]!));

  /// The sandwich rule is off by default, here as on the server.
  @override
  Future<Result<List<UnpaidDayForecast>>> getUnpaidDays(
    int leaveRequestId,
  ) async =>
      const Result<List<UnpaidDayForecast>>.success(<UnpaidDayForecast>[]);

  @override
  Future<Result<void>> decide(
    TeamRequestKind kind,
    TeamRequest request, {
    required bool approve,
    String? remarks,
  }) async {
    _requests[kind]!.removeWhere((TeamRequest r) => r.id == request.id);
    return const Result<void>.success(null);
  }

  @override
  Future<Result<List<TeamAttendance>>> getAttendance(DateTime date) async =>
      const Result<List<TeamAttendance>>.success(<TeamAttendance>[
        TeamAttendance(
          employeeName: 'Ko Ko Gyi',
          employeeCode: 'EMP-00502',
          status: 'Late',
          lateMinutes: 12,
          checkIn: '09:27',
        ),
      ]);

  @override
  Future<Result<List<TeamLeave>>> getLeave(DateTime from, DateTime to) async =>
      const Result<List<TeamLeave>>.success(<TeamLeave>[]);

  @override
  Future<Result<PaginatedResponse<TeamReview>>> getReviews(
    PageRequest page,
  ) async => Result<PaginatedResponse<TeamReview>>.success(
    PaginatedResponse<TeamReview>(
      items: const <TeamReview>[],
      pageNumber: 1,
      pageSize: page.pageSize,
      totalCount: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    ),
  );

  static const Failure _none = NotFoundFailure('The scorecard was not found.');

  @override
  Future<Result<TeamReviewDetail>> getReview(int id) async =>
      const Result<TeamReviewDetail>.failure(_none);

  @override
  Future<Result<TeamReviewDetail>> review(
    TeamReviewDetail review,
    ReviewStep step, {
    String? comment,
    num? rating,
  }) async => const Result<TeamReviewDetail>.failure(_none);

  @override
  Future<Result<void>> openEvidence(KpiAttachment attachment) async =>
      const Result<void>.failure(_none);
}
