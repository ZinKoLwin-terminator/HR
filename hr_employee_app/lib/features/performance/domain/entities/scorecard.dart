/// Where a scorecard stands. The employee never sees one in Planning.
enum ScorecardStatus {
  draft('Draft', 'Draft'),
  submitted('Submitted', 'Submitted'),
  underReview('Under Review', 'Under review'),
  returned('Returned', 'Returned'),
  resubmitted('Resubmitted', 'Resubmitted'),
  approved('Approved', 'Approved'),
  rejected('Rejected', 'Rejected'),
  finalized('Finalized', 'Finalized'),

  /// A status this version of the app does not know: shown, never acted on.
  unknown('', 'In progress');

  const ScorecardStatus(this.wire, this.label);

  final String wire;
  final String label;

  /// Waits for the employee.
  bool get isOpen => this == draft || this == returned;

  /// The review is over, so its feedback may be shown.
  bool get isClosed => this == finalized || this == rejected;

  static ScorecardStatus fromWire(String? value) => values.firstWhere(
    (ScorecardStatus s) => s.wire == value,
    orElse: () => unknown,
  );
}

/// One scorecard in the list.
class ScorecardSummary {
  const ScorecardSummary({
    required this.id,
    required this.periodName,
    required this.status,
    required this.itemCount,
    this.overallScore,
    this.ratingLabel,
    this.reviewerName,
    this.submittedOn,
    this.submissionDueDate,
  });

  final int id;
  final String periodName;
  final ScorecardStatus status;
  final int itemCount;
  final double? overallScore;
  final String? ratingLabel;

  /// Null when HR reviews it.
  final String? reviewerName;
  final DateTime? submittedOn;
  final DateTime? submissionDueDate;

  String get reviewer => reviewerName ?? 'HR';
}

/// A scorecard with its KPIs and history.
class Scorecard {
  const Scorecard({
    required this.summary,
    required this.periodStatus,
    required this.rowVersion,
    required this.canEdit,
    required this.items,
    required this.history,
    this.employeeComment,
    this.managerRating,
    this.managerComment,
    this.hrComment,
  });

  final ScorecardSummary summary;
  final String periodStatus;

  /// Sent with every write; every answer brings a new one.
  final String rowVersion;

  /// The server's word on whether results can be entered now.
  final bool canEdit;
  final List<ScorecardItem> items;
  final List<ReviewAction> history;
  final String? employeeComment;

  /// The review fields are null until the server shows them (the review is
  /// over).
  final double? managerRating;
  final String? managerComment;
  final String? hrComment;

  int get id => summary.id;

  ScorecardStatus get status => summary.status;

  /// The latest step with [action] (`Return`, `Reject`), whose comment is the
  /// reason.
  ReviewAction? latest(String action) =>
      history.where((ReviewAction a) => a.action == action).lastOrNull;

  /// After a file was added or removed: the new row version and file list.
  Scorecard withEvidence(
    int itemId,
    String rowVersion,
    List<KpiAttachment> Function(List<KpiAttachment> files) change,
  ) => Scorecard(
    summary: summary,
    periodStatus: periodStatus,
    rowVersion: rowVersion,
    canEdit: canEdit,
    items: <ScorecardItem>[
      for (final ScorecardItem item in items)
        item.id == itemId
            ? item.withAttachments(change(item.attachments))
            : item,
    ],
    history: history,
    employeeComment: employeeComment,
    managerRating: managerRating,
    managerComment: managerComment,
    hrComment: hrComment,
  );
}

/// How one KPI turns a result into an achievement.
class KpiRule {
  const KpiRule({
    required this.measurementType,
    required this.direction,
    required this.scoringMethod,
    required this.target,
    this.rangeMin,
    this.rangeMax,
    this.maxRating,
    this.maxAchievementPct,
  });

  final String measurementType;
  final String direction;
  final String scoringMethod;
  final num target;
  final num? rangeMin;
  final num? rangeMax;
  final num? maxRating;
  final num? maxAchievementPct;
}

/// One assigned KPI.
class ScorecardItem {
  const ScorecardItem({
    required this.id,
    required this.kpiCode,
    required this.kpiName,
    required this.categoryName,
    required this.rule,
    required this.weight,
    this.unit,
    this.actualValue,
    this.employeeComment,
    this.achievementPct,
    this.weightedScore,
    this.managerRating,
    this.managerComment,
    this.attachments = const <KpiAttachment>[],
  });

  final int id;
  final String kpiCode;
  final String kpiName;
  final String categoryName;
  final KpiRule rule;
  final num weight;
  final String? unit;
  final num? actualValue;
  final String? employeeComment;
  final double? achievementPct;
  final double? weightedScore;
  final double? managerRating;
  final String? managerComment;
  final List<KpiAttachment> attachments;

  ScorecardItem withAttachments(List<KpiAttachment> files) => ScorecardItem(
    id: id,
    kpiCode: kpiCode,
    kpiName: kpiName,
    categoryName: categoryName,
    rule: rule,
    weight: weight,
    unit: unit,
    actualValue: actualValue,
    employeeComment: employeeComment,
    achievementPct: achievementPct,
    weightedScore: weightedScore,
    managerRating: managerRating,
    managerComment: managerComment,
    attachments: files,
  );
}

/// An evidence file of a KPI.
class KpiAttachment {
  const KpiAttachment({
    required this.id,
    required this.fileName,
    required this.contentType,
    required this.sizeBytes,
  });

  final int id;
  final String fileName;
  final String contentType;
  final int sizeBytes;
}

/// One step of the review history.
class ReviewAction {
  const ReviewAction({
    required this.action,
    required this.toStatus,
    required this.actorName,
    required this.occurredAt,
    this.comment,
  });

  final String action;
  final String toStatus;
  final String actorName;
  final DateTime occurredAt;
  final String? comment;
}

/// What is sent for one KPI. A null value clears the result.
class KpiResultInput {
  const KpiResultInput({required this.itemId, this.actualValue, this.comment});

  final int itemId;
  final num? actualValue;
  final String? comment;
}

/// The whole form.
class ScorecardResults {
  const ScorecardResults({required this.items, this.comment});

  final List<KpiResultInput> items;
  final String? comment;
}

/// The answer to an upload.
class EvidenceUpload {
  const EvidenceUpload({required this.attachment, required this.rowVersion});

  final KpiAttachment attachment;
  final String rowVersion;
}
