import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/features/performance/data/datasources/evidence_file_store.dart';
import 'package:hr_employee_app/features/performance/data/models/scorecard_models.dart';
import 'package:hr_employee_app/features/performance/domain/entities/scorecard.dart';
import 'package:hr_employee_app/features/performance/domain/kpi_calculator.dart';
import 'package:hr_employee_app/features/performance/domain/scorecard_rules.dart';

ScorecardItem item({
  int id = 1,
  String type = 'Number',
  String direction = 'Higher Is Better',
  String method = 'Direct Percentage',
  num? maxRating,
  num? cap,
  num? actual,
  double? achievement,
  double? points,
}) => ScorecardItem(
  id: id,
  kpiCode: 'K$id',
  kpiName: 'KPI $id',
  categoryName: 'Category',
  weight: 40,
  actualValue: actual,
  achievementPct: achievement,
  weightedScore: points,
  rule: KpiRule(
    measurementType: type,
    direction: direction,
    scoringMethod: method,
    target: 100,
    maxRating: maxRating,
    maxAchievementPct: cap,
  ),
);

void main() {
  group('calculator', () {
    // The cases the API and the web are held to.
    final File file = File('../docs/test-data/kpi-calculation-cases.json');
    final List<dynamic> cases = jsonDecode(file.readAsStringSync()) as List;

    for (final Map<String, dynamic> c in cases.cast<Map<String, dynamic>>()) {
      test('golden: ${c['name']}', () {
        final Map<String, dynamic> r = c['rule'] as Map<String, dynamic>;
        final double? result = KpiCalculator.achievement(
          KpiRule(
            measurementType: r['measurementType'] as String,
            direction: r['direction'] as String,
            scoringMethod: r['scoringMethod'] as String,
            target: r['target'] as num,
            rangeMin: r['rangeMin'] as num?,
            rangeMax: r['rangeMax'] as num?,
            maxRating: r['maxRating'] as num?,
            maxAchievementPct: r['maxAchievementPct'] as num?,
          ),
          c['actual'] as num,
        );
        expect(result, c['expectedAchievement']);
      });
    }

    test('points use the rounded achievement, midpoint away from zero', () {
      expect(KpiCalculator.weightedScore(85, 40), 34);
      expect(KpiCalculator.weightedScore(87.5, 25), 21.88);
    });
  });

  group('typed results', () {
    test('accept separators and Myanmar digits', () {
      expect(ScorecardRules.parse(' 1,250.5 '), 1250.5);
      expect(ScorecardRules.parse('၈၅'), 85);
      expect(ScorecardRules.parse(''), isNull);
      expect(ScorecardRules.parse('eighty'), isNull);
      expect(ScorecardRules.parse('1.23456'), isNull);
    });

    test('are checked by how the KPI is measured', () {
      final ScorecardItem rating = item(
        type: 'Rating',
        method: 'Rating Based',
        maxRating: 5,
      );
      final ScorecardItem lower = item(
        direction: 'Lower Is Better',
        method: 'Capped Percentage',
        cap: 120,
      );
      expect(ScorecardRules.resultError(rating, '6'), isNotNull);
      expect(ScorecardRules.resultError(rating, '5'), isNull);
      expect(ScorecardRules.resultError(lower, '-1'), isNotNull);
      expect(ScorecardRules.resultError(item(), '-1'), isNull);
      expect(ScorecardRules.resultError(item(), 'x'), isNotNull);
      expect(ScorecardRules.resultError(item(), ''), isNull);
    });

    test('show the saved score until they change, then a preview', () {
      final ScorecardItem saved = item(actual: 85, achievement: 85, points: 34);
      expect(ScorecardRules.itemScore(saved, 85)!.isPreview, isFalse);
      final ItemScore changed = ScorecardRules.itemScore(saved, 90)!;
      expect(changed.isPreview, isTrue);
      expect(changed.points, 36);
    });

    test('progress counts a zero as a result', () {
      final List<ScorecardItem> items = <ScorecardItem>[item(), item(id: 2)];
      final ScorecardProgress p = ScorecardRules.progress(
        items,
        (ScorecardItem i) => i.id == 1 ? 0 : null,
      );
      expect(p.entered, 1);
      expect(p.left, 1);
      expect(p.isComplete, isFalse);
    });
  });

  test('due dates count calendar days', () {
    final DateTime due = DateTime(2027, 1, 14);
    String text(int day) =>
        ScorecardRules.dueText(due, today: DateTime(2027, 1, day, 23, 30));
    expect(text(11), '14 Jan 2027 · 3 days left');
    expect(text(14), '14 Jan 2027 · today');
    expect(text(15), '14 Jan 2027 · 1 day late');
    expect(ScorecardRules.dueText(null, today: due), 'No due date');
  });

  test('server errors land on the KPI they name', () {
    expect(
      ScorecardRules.itemErrors(
        <String, List<String>>{
          'items[1].actualValue': <String>['Too high.'],
          'items[9].actualValue': <String>['Nowhere.'],
          'rowVersion': <String>['Required.'],
        },
        <ScorecardItem>[item(id: 11), item(id: 12)],
      ),
      <int, String>{12: 'Too high.'},
    );
  });

  test('a scorecard is read from the API and its results written', () {
    final Scorecard card = ScorecardModels.answer(
      jsonDecode('''
{"canEdit": true, "scorecard": {
  "id": 7, "periodName": "2026 Q4", "status": "Returned", "itemCount": 1,
  "overallScore": null, "ratingLabel": null, "reviewerName": null,
  "submittedOn": "2027-01-15", "submissionDueDate": "2027-01-14",
  "periodStatus": "Completed", "rowVersion": "AAAAAAAAB9E=",
  "employeeComment": null, "managerRating": null, "managerComment": null,
  "hrComment": null,
  "items": [{"id": 11, "kpiCode": "PRD-01", "kpiName": "Tasks",
    "categoryName": "Productivity", "measurementType": "Number", "unit": null,
    "direction": "Higher Is Better", "scoringMethod": "Direct Percentage",
    "target": 100.0, "rangeMin": null, "rangeMax": null, "maxRating": null,
    "weight": 100, "maxAchievementPct": null, "actualValue": 85.5,
    "employeeComment": "ok", "achievementPct": 85.5, "weightedScore": 85.5,
    "managerRating": null, "managerComment": null,
    "attachments": [{"id": 3, "fileName": "a.pdf",
      "contentType": "application/pdf", "sizeBytes": 10,
      "uploadedOn": "2027-01-10"}]}],
  "history": [{"step": "Manager", "action": "Return", "fromStatus": "Submitted",
    "toStatus": "Returned", "actorUserId": 1, "actorName": "Manager",
    "comment": "Check the total.", "overallScore": null,
    "occurredAtUtc": "2027-01-16T02:30:00"}]}}''') as Map<String, dynamic>,
    );

    expect(card.status, ScorecardStatus.returned);
    expect(card.summary.reviewer, 'HR');
    expect(ScorecardRules.isLate(card.summary), isTrue);
    expect(card.items.single.attachments.single.fileName, 'a.pdf');
    expect(card.latest('Return')!.comment, 'Check the total.');
    expect(card.history.single.occurredAt, DateTime.utc(2027, 1, 16, 2, 30));

    expect(
      ScorecardModels.resultsBody(
        card.rowVersion,
        const ScorecardResults(
          comment: '  ',
          items: <KpiResultInput>[
            KpiResultInput(itemId: 11, actualValue: 90, comment: ' done '),
          ],
        ),
      ),
      <String, dynamic>{
        'rowVersion': 'AAAAAAAAB9E=',
        'employeeComment': null,
        'items': <Map<String, dynamic>>[
          <String, dynamic>{
            'id': 11,
            'actualValue': 90,
            'employeeComment': 'done',
          },
        ],
      },
    );
  });

  test('a status this version does not know is never open', () {
    expect(ScorecardStatus.fromWire('Calibrating').isOpen, isFalse);
  });

  test('a downloaded file name cannot leave its directory', () {
    expect(safeEvidenceFileName('../../x.pdf'), 'x.pdf');
    expect(safeEvidenceFileName(r'..\..\y.pdf'), 'y.pdf');
    expect(safeEvidenceFileName('..'), 'evidence');
    expect(safeEvidenceFileName('a:b?.pdf'), 'a_b_.pdf');
  });
}
