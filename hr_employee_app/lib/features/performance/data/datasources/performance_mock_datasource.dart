import 'dart:typed_data';

import 'package:hr_employee_app/core/exceptions/app_exception.dart';
import 'package:hr_employee_app/core/services/file_picker_service.dart';
import 'package:hr_employee_app/features/performance/data/datasources/performance_remote_datasource.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/features/performance/domain/scorecard_rules.dart';
import 'package:hr_employee_app/shared/helpers/mock_support.dart';
import 'package:hr_employee_app/shared/models/paginated_response.dart';

/// Fixture-backed stand-in. NOT A BACKEND, see [MockSupport]: it keeps what is
/// typed for the session and scores with the preview calculator.
class PerformanceMockDataSource implements PerformanceRemoteDataSource {
  PerformanceMockDataSource();

  int _version = 1;
  int _nextFile = 1;
  late Scorecard _current = _seed();

  String get _rowVersion => 'mock-$_version';

  static ScorecardSummary _summary(
    ScorecardStatus status, {
    double? score,
    DateTime? submittedOn,
  }) => ScorecardSummary(
    id: 2,
    periodName: 'Current quarter',
    status: status,
    itemCount: 4,
    overallScore: score,
    reviewerName: 'Su Myat Noe',
    submittedOn: submittedOn,
    submissionDueDate: MockSupport.today.add(const Duration(days: 12)),
  );

  static Scorecard _seed() => Scorecard(
    summary: _summary(ScorecardStatus.draft),
    periodStatus: 'Active',
    rowVersion: 'mock-1',
    canEdit: true,
    history: <ReviewAction>[
      ReviewAction(
        action: 'Finalize Plan',
        toStatus: 'Draft',
        actorName: 'HR Officer',
        occurredAt: MockSupport.at(MockSupport.daysAgo(40), 9, 30),
      ),
    ],
    items: const <ScorecardItem>[
      ScorecardItem(
        id: 11,
        kpiCode: 'PRD-01',
        kpiName: 'Invoices processed',
        categoryName: 'Productivity',
        weight: 40,
        unit: 'invoices',
        rule: KpiRule(
          measurementType: 'Number',
          direction: 'Higher Is Better',
          scoringMethod: 'Capped Percentage',
          target: 100,
          maxAchievementPct: 120,
        ),
      ),
      ScorecardItem(
        id: 12,
        kpiCode: 'QLT-01',
        kpiName: 'Customer rating',
        categoryName: 'Quality',
        weight: 25,
        rule: KpiRule(
          measurementType: 'Rating',
          direction: 'Higher Is Better',
          scoringMethod: 'Rating Based',
          target: 4,
          maxRating: 5,
        ),
      ),
      ScorecardItem(
        id: 13,
        kpiCode: 'QLT-02',
        kpiName: 'Response time',
        categoryName: 'Quality',
        weight: 20,
        unit: 'hours',
        rule: KpiRule(
          measurementType: 'Hours',
          direction: 'Range Based',
          scoringMethod: 'Range Based',
          target: 3,
          rangeMin: 2,
          rangeMax: 4,
        ),
      ),
      ScorecardItem(
        id: 14,
        kpiCode: 'LRN-01',
        kpiName: 'Finish the yearly training',
        categoryName: 'Learning',
        weight: 15,
        rule: KpiRule(
          measurementType: 'Boolean',
          direction: 'Higher Is Better',
          scoringMethod: 'Boolean',
          target: 1,
        ),
      ),
    ],
  );

  static final ScorecardSummary _past = ScorecardSummary(
    id: 1,
    periodName: 'Last quarter',
    status: ScorecardStatus.finalized,
    itemCount: 4,
    overallScore: 89,
    ratingLabel: 'Exceeds Expectations',
    reviewerName: 'Su Myat Noe',
    submittedOn: MockSupport.daysAgo(80),
    submissionDueDate: MockSupport.daysAgo(78),
  );

  @override
  Future<PaginatedResponse<ScorecardSummary>> getScorecards(
    PageRequest page,
  ) async {
    await MockSupport.delay();
    final List<ScorecardSummary> all = <ScorecardSummary>[
      _current.summary,
      _past,
    ];
    return PaginatedResponse<ScorecardSummary>(
      items: MockSupport.page(all, page.pageNumber, page.pageSize),
      pageNumber: page.pageNumber,
      pageSize: page.pageSize,
      totalCount: all.length,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    );
  }

  @override
  Future<Scorecard> getById(int id) async {
    await MockSupport.delay();
    if (id == _current.id) {
      return _current;
    }
    if (id != _past.id) {
      throw const NotFoundException('The scorecard was not found.');
    }
    const List<num> actuals = <num>[85, 4, 3, 1];
    return Scorecard(
      summary: _past,
      periodStatus: 'Closed',
      rowVersion: 'mock-past',
      canEdit: false,
      managerRating: 4,
      managerComment: 'A steady quarter. Keep the response times up.',
      history: const <ReviewAction>[],
      items: <ScorecardItem>[
        for (final (int i, ScorecardItem item) in _seed().items.indexed)
          _scored(item, actuals[i], null),
      ],
    );
  }

  @override
  Future<Scorecard> saveResults(
    int id,
    String rowVersion,
    ScorecardResults results,
  ) async {
    await MockSupport.delay();
    _check(rowVersion);
    _version++;
    final Map<int, KpiResultInput> byId = <int, KpiResultInput>{
      for (final KpiResultInput r in results.items) r.itemId: r,
    };
    return _replace(
      items: <ScorecardItem>[
        for (final ScorecardItem item in _current.items)
          _scored(item, byId[item.id]?.actualValue, byId[item.id]?.comment),
      ],
      comment: results.comment,
    );
  }

  @override
  Future<Scorecard> submit(int id, String rowVersion) async {
    await MockSupport.delay();
    _check(rowVersion);
    if (_current.items.any((ScorecardItem i) => i.actualValue == null)) {
      throw const ValidationException(
        'Every KPI needs an actual result before it can be scored.',
        statusCode: 400,
      );
    }
    _version++;
    final double score = ScorecardRules.progress(
      _current.items,
      (ScorecardItem i) => i.actualValue,
    ).points;
    return _replace(
      summary: _summary(
        ScorecardStatus.submitted,
        score: score,
        submittedOn: MockSupport.today,
      ),
      canEdit: false,
      action: 'Submit',
    );
  }

  @override
  Future<EvidenceUpload> addEvidence(
    int itemId,
    String rowVersion,
    PickedFile file,
  ) async {
    await MockSupport.delay();
    _check(rowVersion);
    _version++;
    final KpiAttachment added = KpiAttachment(
      id: _nextFile++,
      fileName: file.name,
      contentType: 'application/octet-stream',
      sizeBytes: file.sizeBytes,
    );
    _current = _current.withEvidence(
      itemId,
      _rowVersion,
      (List<KpiAttachment> files) => <KpiAttachment>[...files, added],
    );
    return EvidenceUpload(attachment: added, rowVersion: _rowVersion);
  }

  @override
  Future<String> removeEvidence(int id, String rowVersion) async {
    await MockSupport.delay();
    _check(rowVersion);
    _version++;
    for (final ScorecardItem item in _current.items) {
      _current = _current.withEvidence(
        item.id,
        _rowVersion,
        (List<KpiAttachment> files) =>
            files.where((KpiAttachment f) => f.id != id).toList(),
      );
    }
    return _rowVersion;
  }

  @override
  Future<Uint8List> downloadEvidence(int id) async =>
      throw const NotFoundException('Sample data keeps no file contents.');

  void _check(String rowVersion) {
    if (!_current.canEdit || rowVersion != _rowVersion) {
      throw const ConflictException(
        'The scorecard changed. Reload and try again.',
        statusCode: 409,
      );
    }
  }

  static ScorecardItem _scored(ScorecardItem item, num? actual, String? note) {
    final ItemScore? score = ScorecardRules.itemScore(item, actual);
    return ScorecardItem(
      id: item.id,
      kpiCode: item.kpiCode,
      kpiName: item.kpiName,
      categoryName: item.categoryName,
      rule: item.rule,
      weight: item.weight,
      unit: item.unit,
      actualValue: actual,
      employeeComment: note,
      achievementPct: score?.achievementPct,
      weightedScore: score?.points,
      attachments: item.attachments,
    );
  }

  Scorecard _replace({
    ScorecardSummary? summary,
    List<ScorecardItem>? items,
    String? comment,
    bool? canEdit,
    String? action,
  }) => _current = Scorecard(
    summary: summary ?? _current.summary,
    periodStatus: _current.periodStatus,
    rowVersion: _rowVersion,
    canEdit: canEdit ?? _current.canEdit,
    items: items ?? _current.items,
    employeeComment: comment ?? _current.employeeComment,
    history: <ReviewAction>[
      ..._current.history,
      if (action != null)
        ReviewAction(
          action: action,
          toStatus: 'Submitted',
          actorName: MockSupport.fullName,
          occurredAt: DateTime.now().toUtc(),
        ),
    ],
  );
}
