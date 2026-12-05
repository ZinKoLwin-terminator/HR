import 'package:hr_employee_app/core/errors/repository_guard.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/network/api_client.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/utils/app_logger.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/features/fines/domain/my_fine.dart';
import 'package:hr_employee_app/shared/helpers/mock_support.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';

/// Calls the mobile API (`docs/api_contracts.md` §14).
class FinesRepositoryImpl with RepositoryGuard implements FinesRepository {
  FinesRepositoryImpl({required this._client, required this.logger});

  final ApiClient _client;

  @override
  final AppLogger logger;

  @override
  Future<Result<PaginatedResponse<MyFine>>> getFines({
    required PageRequest page,
  }) => guard(
    operation: 'getMyFines',
    () => _client.getPage<MyFine>(
      ApiEndpoints.fines,
      page: page,
      fromItem: fineFromJson,
    ),
  );

  @override
  Future<Result<FineTotals>> getTotals() => guard(
    operation: 'getMyFineTotals',
    () => _client.get<FineTotals>(
      ApiEndpoints.fineTotals,
      decode: (Object? data) => totalsFromJson(Decode.object(data)),
    ),
  );

  static MyFine fineFromJson(Map<String, dynamic> json) => MyFine(
    id: (json['id'] as num).toInt(),
    typeName: '${json['typeName']}',
    date: DateFormatter.parseApiDate('${json['date']}')!,
    amount: (json['amount'] as num).toDouble(),
    state: '${json['state']}',
    reason: json['reason'] as String? ?? '',
    lateMinutes: (json['lateMinutes'] as num?)?.toInt(),
    ruleText: json['ruleText'] as String? ?? '',
    deducted: (json['deducted'] as num).toDouble(),
    remaining: (json['remaining'] as num).toDouble(),
    decisionReason: json['decisionReason'] as String?,
  );

  static FineTotals totalsFromJson(Map<String, dynamic> json) => FineTotals(
    pending: (json['pending'] as num).toDouble(),
    toDeduct: (json['toDeduct'] as num).toDouble(),
    deducted: (json['deducted'] as num).toDouble(),
    currencyCode: '${json['currencyCode']}',
  );
}

/// Sample data. NOT A BACKEND.
class MockFinesRepository implements FinesRepository {
  final List<MyFine> _fines = <MyFine>[
    MyFine(
      id: 4,
      typeName: 'Late arrival',
      date: MockSupport.daysAgo(2),
      amount: 2000,
      state: 'Pending',
      lateMinutes: 20,
      ruleText: '16–30 min: 2,000',
      remaining: 2000,
    ),
    MyFine(
      id: 3,
      typeName: 'Uniform',
      date: MockSupport.daysAgo(9),
      amount: 5000,
      state: 'Approved',
      reason: 'No ID card at the gate',
      remaining: 5000,
    ),
    MyFine(
      id: 2,
      typeName: 'Late arrival',
      date: MockSupport.daysAgo(40),
      amount: 1000,
      state: 'Deducted',
      lateMinutes: 12,
      ruleText: '1–15 min: 1,000',
      deducted: 1000,
    ),
    MyFine(
      id: 1,
      typeName: 'Late arrival',
      date: MockSupport.daysAgo(44),
      amount: 1000,
      state: 'Waived',
      lateMinutes: 10,
      ruleText: '1–15 min: 1,000',
      decisionReason: 'Heavy rain',
    ),
  ];

  @override
  Future<Result<PaginatedResponse<MyFine>>> getFines({
    required PageRequest page,
  }) async {
    await MockSupport.delay();
    return Result<PaginatedResponse<MyFine>>.success(
      PaginatedResponse<MyFine>(
        items: MockSupport.page(_fines, page.pageNumber, page.pageSize),
        pageNumber: page.pageNumber,
        pageSize: page.pageSize,
        totalCount: _fines.length,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      ),
    );
  }

  @override
  Future<Result<FineTotals>> getTotals() async {
    await MockSupport.delay();
    double sum(Iterable<MyFine> fines, double Function(MyFine fine) value) =>
        fines.fold(0, (double total, MyFine fine) => total + value(fine));
    return Result<FineTotals>.success(
      FineTotals(
        pending: sum(
          _fines.where((MyFine f) => f.state == 'Pending'),
          (MyFine f) => f.amount,
        ),
        toDeduct: sum(
          _fines.where((MyFine f) => f.state == 'Approved'),
          (MyFine f) => f.remaining,
        ),
        deducted: sum(_fines, (MyFine f) => f.deducted),
        currencyCode: MockSupport.currencyCode,
      ),
    );
  }
}
