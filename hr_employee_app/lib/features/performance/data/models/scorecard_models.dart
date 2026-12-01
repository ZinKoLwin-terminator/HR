import 'package:hr_employee_app/core/network/api_client.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';

/// Reads the mobile API's performance payloads (`docs/api_contracts.md` §11).
abstract final class ScorecardModels {
  static ScorecardSummary summary(Map<String, dynamic> json) =>
      ScorecardSummary(
        id: _int(json['id']),
        periodName: '${json['periodName']}',
        status: ScorecardStatus.fromWire(json['status'] as String?),
        itemCount: _int(json['itemCount']),
        overallScore: _double(json['overallScore']),
        ratingLabel: json['ratingLabel'] as String?,
        reviewerName: json['reviewerName'] as String?,
        submittedOn: _date(json['submittedOn']),
        submissionDueDate: _date(json['submissionDueDate']),
      );

  /// `{ scorecard, canEdit }`.
  static Scorecard answer(Map<String, dynamic> json) {
    final Map<String, dynamic> card = Decode.object(json['scorecard']);
    return Scorecard(
      summary: summary(card),
      periodStatus: '${card['periodStatus']}',
      rowVersion: '${card['rowVersion']}',
      canEdit: json['canEdit'] == true,
      items: Decode.objectList(card['items']).map(_item).toList(),
      history: Decode.objectList(card['history']).map(_action).toList(),
      employeeComment: card['employeeComment'] as String?,
      managerRating: _double(card['managerRating']),
      managerComment: card['managerComment'] as String?,
      hrComment: card['hrComment'] as String?,
    );
  }

  static KpiAttachment attachment(Map<String, dynamic> json) => KpiAttachment(
    id: _int(json['id']),
    fileName: '${json['fileName']}',
    contentType: '${json['contentType']}',
    sizeBytes: _int(json['sizeBytes']),
  );

  static EvidenceUpload upload(Map<String, dynamic> json) => EvidenceUpload(
    attachment: attachment(Decode.object(json['attachment'])),
    rowVersion: '${json['scorecardRowVersion']}',
  );

  /// The body of a save: every KPI, in the scorecard's order.
  static Map<String, dynamic> resultsBody(
    String rowVersion,
    ScorecardResults results,
  ) => <String, dynamic>{
    'rowVersion': rowVersion,
    'employeeComment': _blankToNull(results.comment),
    'items': <Map<String, dynamic>>[
      for (final KpiResultInput item in results.items)
        <String, dynamic>{
          'id': item.itemId,
          'actualValue': item.actualValue,
          'employeeComment': _blankToNull(item.comment),
        },
    ],
  };

  static ScorecardItem _item(Map<String, dynamic> json) => ScorecardItem(
    id: _int(json['id']),
    kpiCode: '${json['kpiCode']}',
    kpiName: '${json['kpiName']}',
    categoryName: '${json['categoryName'] ?? ''}',
    rule: KpiRule(
      measurementType: '${json['measurementType']}',
      direction: '${json['direction']}',
      scoringMethod: '${json['scoringMethod']}',
      target: json['target'] as num,
      rangeMin: json['rangeMin'] as num?,
      rangeMax: json['rangeMax'] as num?,
      maxRating: json['maxRating'] as num?,
      maxAchievementPct: json['maxAchievementPct'] as num?,
    ),
    weight: json['weight'] as num,
    unit: json['unit'] as String?,
    actualValue: json['actualValue'] as num?,
    employeeComment: json['employeeComment'] as String?,
    achievementPct: _double(json['achievementPct']),
    weightedScore: _double(json['weightedScore']),
    managerRating: _double(json['managerRating']),
    managerComment: json['managerComment'] as String?,
    attachments: Decode.objectList(json['attachments'] ?? const <Object?>[])
        .map(attachment)
        .toList(),
  );

  static ReviewAction _action(Map<String, dynamic> json) => ReviewAction(
    action: '${json['action']}',
    toStatus: '${json['toStatus']}',
    actorName: '${json['actorName']}',
    occurredAt: _instant('${json['occurredAtUtc']}'),
    comment: json['comment'] as String?,
  );

  /// UTC, also when the text says no zone.
  static DateTime _instant(String text) {
    final DateTime parsed = DateTime.parse(text);
    return parsed.isUtc
        ? parsed
        : DateTime.utc(
            parsed.year,
            parsed.month,
            parsed.day,
            parsed.hour,
            parsed.minute,
            parsed.second,
          );
  }

  static int _int(Object? value) => (value! as num).toInt();

  static double? _double(Object? value) => (value as num?)?.toDouble();

  static DateTime? _date(Object? value) =>
      DateFormatter.parseApiDate(value as String?);

  static String? _blankToNull(String? text) {
    final String? trimmed = text?.trim();
    return trimmed == null || trimmed.isEmpty ? null : trimmed;
  }
}
