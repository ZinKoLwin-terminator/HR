import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:hr_employee_app/core/errors/repository_guard.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/network/api_client.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/utils/app_logger.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/features/workday/domain/workday.dart';
import 'package:hr_employee_app/shared/helpers/mock_support.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';

/// Calls the mobile API (`docs/api_contracts.md` §12).
class WorkdayRepositoryImpl with RepositoryGuard implements WorkdayRepository {
  WorkdayRepositoryImpl({required this._client, required this.logger});

  final ApiClient _client;

  @override
  final AppLogger logger;

  static String _path(WorkRequestKind kind) => switch (kind) {
    WorkRequestKind.correction => ApiEndpoints.attendanceAdjustments,
    WorkRequestKind.overtime => ApiEndpoints.overtime,
  };

  @override
  Future<Result<PaginatedResponse<WorkRequest>>> getRequests(
    WorkRequestKind kind, {
    required PageRequest page,
  }) => guard(
    operation: 'getWorkRequests',
    () => _client.getPage<WorkRequest>(
      _path(kind),
      page: page,
      fromItem: (Map<String, dynamic> json) => requestFromJson(kind, json),
    ),
  );

  @override
  Future<Result<void>> create(WorkRequestKind kind, WorkRequestInput input) =>
      guard(
        operation: 'createWorkRequest',
        () => _client.post<void>(
          _path(kind),
          body: requestBody(kind, input),
          decode: Decode.unit,
        ),
      );

  @override
  Future<Result<OvertimeRules>> getOvertimeRules(DateTime date) => guard(
    operation: 'getOvertimeRules',
    () => _client.get<OvertimeRules>(
      ApiEndpoints.overtimeLimits,
      queryParameters: <String, dynamic>{'date': DateFormatter.toApiDate(date)},
      decode: (Object? data) => overtimeRulesFromJson(Decode.object(data)),
    ),
  );

  @override
  Future<Result<List<ScheduleDay>>> getSchedule(DateTime day) => guard(
    operation: 'getSchedule',
    () => _client.get<List<ScheduleDay>>(
      ApiEndpoints.schedule,
      queryParameters: <String, dynamic>{
        'weekStart': DateFormatter.toApiDate(day),
      },
      decode: (Object? data) => <ScheduleDay>[
        for (final Map<String, dynamic> json in Decode.objectList(
          Decode.object(data)['days'],
        ))
          ScheduleDay(
            date: DateFormatter.parseApiDate('${json['date']}')!,
            kind: '${json['kind']}',
            label: '${json['label']}',
          ),
      ],
    ),
  );

  @override
  Future<Result<List<Holiday>>> getHolidays(int year) => guard(
    operation: 'getHolidays',
    () => _client.get<List<Holiday>>(
      ApiEndpoints.holidays,
      queryParameters: <String, dynamic>{'year': year},
      decode: (Object? data) => <Holiday>[
        for (final Map<String, dynamic> json in Decode.objectList(data))
          Holiday(
            date: DateFormatter.parseApiDate('${json['date']}')!,
            name: '${json['name']}',
            type: '${json['type']}',
          ),
      ],
    ),
  );

  @override
  Future<Result<List<EmployeeDocument>>> getDocuments() => guard(
    operation: 'getMyDocuments',
    () => _client.get<List<EmployeeDocument>>(
      ApiEndpoints.myDocuments,
      decode: (Object? data) => <EmployeeDocument>[
        for (final Map<String, dynamic> json in Decode.objectList(data))
          EmployeeDocument(
            type: '${json['type']}',
            title: '${json['title']}',
            fileName: '${json['fileName']}',
            uploadedOn: DateFormatter.parseApiDate('${json['uploadedOn']}')!,
            expiryDate: DateFormatter.parseApiDate(
              json['expiryDate'] as String?,
            ),
          ),
      ],
    ),
  );

  static WorkRequest requestFromJson(
    WorkRequestKind kind,
    Map<String, dynamic> json,
  ) {
    final bool isCorrection = kind == WorkRequestKind.correction;
    return WorkRequest(
      id: (json['id'] as num).toInt(),
      date: DateFormatter.parseApiDate('${json['date']}')!,
      status: '${json['status']}',
      reason: '${json['reason']}',
      from: _time(json[isCorrection ? 'requestedCheckIn' : 'startTime']),
      to: _time(json[isCorrection ? 'requestedCheckOut' : 'endTime']),
      decidedBy: json['decidedBy'] as String?,
      remarks: json['remarks'] as String?,
    );
  }

  static OvertimeRules overtimeRulesFromJson(Map<String, dynamic> json) =>
      OvertimeRules(
        isEligible: json['isEligible'] as bool,
        promptAfterCheckOut: json['promptAfterCheckOut'] as bool,
        showMissingRequest: json['showMissingRequest'] as bool,
        promptMinMinutes: (json['promptMinMinutes'] as num).toInt(),
      );

  static Map<String, dynamic> requestBody(
    WorkRequestKind kind,
    WorkRequestInput input,
  ) => <String, dynamic>{
    'date': DateFormatter.toApiDate(input.date),
    if (kind == WorkRequestKind.correction) ...<String, dynamic>{
      'requestedCheckIn': _wire(input.from),
      'requestedCheckOut': _wire(input.to),
    } else ...<String, dynamic>{
      'startTime': _wire(input.from),
      'endTime': _wire(input.to),
    },
    'reason': input.reason.trim(),
  };

  static String? _time(Object? value) =>
      value is String && value.length >= 5 ? value.substring(0, 5) : null;

  static String? _wire(String? time) => time == null ? null : '$time:00';
}

/// Sample data for the session. NOT A BACKEND.
class MockWorkdayRepository implements WorkdayRepository {
  final Map<WorkRequestKind, List<WorkRequest>> _requests =
      <WorkRequestKind, List<WorkRequest>>{
        WorkRequestKind.correction: <WorkRequest>[
          WorkRequest(
            id: 1,
            date: MockSupport.daysAgo(6),
            status: 'Approved',
            reason: 'The gate was busy and I forgot to check in.',
            from: '08:55',
            decidedBy: 'Su Myat Noe',
          ),
        ],
        WorkRequestKind.overtime: <WorkRequest>[
          WorkRequest(
            id: 1,
            date: MockSupport.daysAgo(3),
            status: 'Pending',
            reason: 'Month end close',
            from: '18:00',
            to: '20:00',
          ),
        ],
      };

  @override
  Future<Result<PaginatedResponse<WorkRequest>>> getRequests(
    WorkRequestKind kind, {
    required PageRequest page,
  }) async {
    await MockSupport.delay();
    final List<WorkRequest> all = _requests[kind]!;
    return Result<PaginatedResponse<WorkRequest>>.success(
      PaginatedResponse<WorkRequest>(
        items: MockSupport.page(all, page.pageNumber, page.pageSize),
        pageNumber: page.pageNumber,
        pageSize: page.pageSize,
        totalCount: all.length,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      ),
    );
  }

  @override
  Future<Result<void>> create(
    WorkRequestKind kind,
    WorkRequestInput input,
  ) async {
    await MockSupport.delay();
    final List<WorkRequest> all = _requests[kind]!;
    if (all.any(
      (WorkRequest r) => DateFormatter.isSameDay(r.date, input.date),
    )) {
      return const Result<void>.failure(
        ValidationFailure('A request already exists for this date.'),
      );
    }
    all.insert(
      0,
      WorkRequest(
        id: all.length + 1,
        date: input.date,
        status: 'Pending',
        reason: input.reason,
        from: input.from,
        to: input.to,
      ),
    );
    return const Result<void>.success(null);
  }

  @override
  Future<Result<OvertimeRules>> getOvertimeRules(DateTime date) async {
    await MockSupport.delay();
    return const Result<OvertimeRules>.success(
      OvertimeRules(
        isEligible: true,
        promptAfterCheckOut: true,
        showMissingRequest: true,
        promptMinMinutes: 15,
      ),
    );
  }

  @override
  Future<Result<List<ScheduleDay>>> getSchedule(DateTime day) async {
    await MockSupport.delay();
    final DateTime monday = DateTime(
      day.year,
      day.month,
      day.day - (day.weekday - 1),
    );
    return Result<List<ScheduleDay>>.success(<ScheduleDay>[
      for (int i = 0; i < 7; i++)
        ScheduleDay(
          date: DateTime(monday.year, monday.month, monday.day + i),
          kind: i < 5 ? 'Shift' : 'Off',
          label: i < 5 ? '09:00–18:00' : 'Off',
        ),
    ]);
  }

  @override
  Future<Result<List<Holiday>>> getHolidays(int year) async {
    await MockSupport.delay();
    return Result<List<Holiday>>.success(<Holiday>[
      Holiday(
        date: DateTime(year, 1, 4),
        name: 'Independence Day',
        type: 'Public',
      ),
      Holiday(
        date: DateTime(year, 11, 20),
        name: 'Company Foundation Day',
        type: 'Company',
      ),
    ]);
  }

  @override
  Future<Result<List<EmployeeDocument>>> getDocuments() async {
    await MockSupport.delay();
    return Result<List<EmployeeDocument>>.success(<EmployeeDocument>[
      EmployeeDocument(
        type: 'Employment Contract',
        title: 'Employment contract',
        fileName: 'contract.pdf',
        uploadedOn: MockSupport.daysAgo(400),
      ),
    ]);
  }
}
