import { KpiAttachment } from '../../../core/models/kpi.models';
import {
  appendReason,
  decisionPoints,
  offTarget,
  queueSummary,
  ratingWord,
  resultText,
  returnSuggestions,
  waitText,
  yourTurnText,
} from './review-view';

const file = { id: 1, fileName: 'sample.pdf' } as KpiAttachment;

describe('review view rules', () => {
  it('words the wait since submission and flags more than a week', () => {
    expect(waitText(null, '2026-11-24')).toBeNull();
    expect(waitText('2026-11-24', '2026-11-24')).toEqual({ text: 'Today', long: false });
    expect(waitText('2026-11-23', '2026-11-24')).toEqual({ text: 'Waiting 1 day', long: false });
    expect(waitText('2026-11-17', '2026-11-24')).toEqual({ text: 'Waiting 7 days', long: false });
    expect(waitText('2026-11-15', '2026-11-24')).toEqual({ text: 'Waiting 9 days', long: true });
  });

  it('sums up the queue: long waits and the one period’s due date', () => {
    const row = (submittedOn: string, periodName = '2026 Q4') => ({
      submittedOn,
      periodName,
      submissionDueDate: '2027-01-14',
    });
    expect(
      queueSummary(
        [row('2026-11-15'), row('2026-11-15'), row('2026-11-15'), row('2026-11-24')],
        '2026-11-24',
      ),
    ).toBe('3 have waited more than a week · 2026 Q4 results are due 14 Jan 2027');
    expect(queueSummary([row('2026-11-24'), row('2026-11-24', '2026 Q3')], '2026-11-24')).toBe('');
    expect(queueSummary([row('2026-11-01')], '2026-11-24')).toContain('1 has waited');
  });

  it('names the whole ratings only', () => {
    expect(ratingWord(1)).toBe('Well below expectations');
    expect(ratingWord(4)).toBe('Above expectations');
    expect(ratingWord(3.5)).toBeNull();
    expect(ratingWord(null)).toBeNull();
  });

  it('reads results the way the employee meant them', () => {
    const base = { unit: null, maxRating: null };
    expect(
      resultText({ ...base, actualValue: 4, scoringMethod: 'Rating Based', maxRating: 5 }),
    ).toBe('4 of 5');
    expect(resultText({ ...base, actualValue: 1, scoringMethod: 'Boolean' })).toBe('Done');
    expect(resultText({ ...base, actualValue: null, scoringMethod: 'Boolean' })).toBeNull();
    expect(
      offTarget({
        actualValue: 52000,
        target: 50000,
        direction: 'Exact Target',
        scoringMethod: 'Direct Percentage',
      }),
    ).toBe('2,000 off target');
    expect(
      offTarget({
        actualValue: 96,
        target: 95,
        direction: 'Higher Is Better',
        scoringMethod: 'Capped Percentage',
      }),
    ).toBeNull();
  });

  it('says what Approve leads to, with or without an HR final review', () => {
    expect(yourTurnText({ requiresHrReview: false, periodName: '2026 Q4' })).toContain(
      'Approving finalizes the scorecard, because 2026 Q4 has no HR final review.',
    );
    expect(yourTurnText({ requiresHrReview: true, periodName: '2026 Q4' })).toContain(
      'Approving sends it to HR',
    );
  });

  it('gives each decision its three lines', () => {
    const card = {
      employeeName: 'Hnin Ei Phyu',
      periodName: '2026 Q4',
      requiresHrReview: false,
      overallScore: 93.01,
      ratingLabel: 'Outstanding',
    };
    const approve = decisionPoints('approve', card).map((p) => p.text);
    expect(approve).toEqual([
      'Final score 93.01 · Outstanding.',
      '2026 Q4 has no HR final review, so approving finalizes the scorecard now.',
      'It can’t be changed afterwards. Hnin sees the result and your feedback on My KPIs.',
    ]);
    expect(decisionPoints('return', card)[0].text).toBe(
      'Hnin can change results and evidence, then submit again.',
    );
    expect(decisionPoints('reject', card).map((p) => p.text)).toContain(
      'No score is recorded for 2026 Q4.',
    );
    expect(decisionPoints('approve', { ...card, requiresHrReview: true })[1].text).toContain(
      'HR finalizes it next',
    );
  });

  it('suggests return reasons from the results, at most three', () => {
    expect(
      returnSuggestions([
        { kpiName: 'Attendance rate', achievementPct: 101, attachments: [] },
        { kpiName: 'Budget adherence', achievementPct: 96, attachments: [file] },
        { kpiName: 'Customer rating', achievementPct: 80, attachments: [] },
      ]),
    ).toEqual([
      'Recheck the budget adherence figure',
      'Recheck the customer rating figure',
      'Add evidence for attendance rate',
    ]);
  });

  it('adds a quick reason once, on its own line', () => {
    expect(appendReason('', 'A')).toBe('A');
    expect(appendReason('Note  ', 'A')).toBe('Note\nA');
    expect(appendReason('Note\nA', 'A')).toBe('Note\nA');
  });
});
