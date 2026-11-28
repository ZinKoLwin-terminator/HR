import { Scorecard, ScorecardItem } from '../../../core/models/kpi.models';
import {
  currentScorecard,
  dueText,
  itemScore,
  plainRule,
  ratingSteps,
  scoreHistory,
  scorecardBanner,
  scorecardProgress,
} from './my-kpis-view';

const item = (over: Partial<ScorecardItem>): ScorecardItem =>
  ({
    id: 1,
    kpiCode: 'K',
    measurementType: 'Number',
    unit: null,
    direction: 'Higher Is Better',
    scoringMethod: 'Direct Percentage',
    target: 100,
    rangeMin: null,
    rangeMax: null,
    maxRating: null,
    maxAchievementPct: null,
    weight: 40,
    actualValue: null,
    achievementPct: null,
    weightedScore: null,
    attachments: [],
    ...over,
  }) as ScorecardItem;

describe('My KPIs view', () => {
  it('says how a KPI is scored in plain words', () => {
    expect(
      plainRule(
        item({
          direction: 'Lower Is Better',
          scoringMethod: 'Capped Percentage',
          maxAchievementPct: 120,
        }),
      ).text,
    ).toBe('Lower is better. Hitting the target scores 100%, up to 120%.');
    expect(plainRule(item({})).text).toBe('Higher is better. Hitting the target scores 100%.');
    expect(
      plainRule(item({ scoringMethod: 'Rating Based', measurementType: 'Rating', maxRating: 5 }))
        .text,
    ).toBe('Enter a rating from 0 to 5. 5 scores 100%.');
    expect(
      plainRule(
        item({
          scoringMethod: 'Range Based',
          direction: 'Range Based',
          rangeMin: 2,
          rangeMax: 4,
          unit: 'hours',
        }),
      ).text,
    ).toBe('2 to 4 hrs scores 100%; faster or slower scores less.');
  });

  it('offers rating buttons for a small whole-number scale only', () => {
    expect(ratingSteps({ maxRating: 5 })).toEqual([0, 1, 2, 3, 4, 5]);
    expect(ratingSteps({ maxRating: 4.5 })).toBeNull();
    expect(ratingSteps({ maxRating: 100 })).toBeNull();
  });

  it('previews what is typed and keeps the server figure for the saved result', () => {
    const capped = item({
      direction: 'Lower Is Better',
      scoringMethod: 'Capped Percentage',
      target: 6,
      maxAchievementPct: 120,
      weight: 35,
    });
    expect(itemScore(capped, '3')).toEqual({
      achievementPct: 120,
      points: 42,
      capped: true,
      preview: true,
    });
    const saved = item({ actualValue: 85, achievementPct: 85, weightedScore: 34 });
    expect(itemScore(saved, 85)).toEqual({
      achievementPct: 85,
      points: 34,
      capped: false,
      preview: false,
    });
    expect(itemScore(saved, '')).toBeNull();
  });

  it('adds up the points of the KPIs with a result, against what they could earn', () => {
    const items = [item({ id: 1, weight: 40 }), item({ id: 2, weight: 60 })];
    const p = scorecardProgress(items, (i) => (i.id === 1 ? 85 : null));
    expect(p).toEqual({
      total: 2,
      entered: 1,
      left: 1,
      points: 34,
      possible: 40,
      preview: true,
    });
  });

  it('tells the employee what is left, then that it is ready, then where it stands', () => {
    const card = {
      status: 'Draft' as const,
      reviewerName: 'Aung Myo Oo',
      submittedOn: null,
      overallScore: null,
      ratingLabel: null,
    };
    expect(scorecardBanner(card, true, 2)?.lead).toBe('2 left.');
    expect(scorecardBanner(card, true, 0)?.lead).toBe('Ready to submit.');
    const submitted = scorecardBanner(
      { ...card, status: 'Submitted', submittedOn: '2027-01-10' },
      false,
      0,
    );
    expect(submitted?.text).toContain('Aung Myo Oo is reviewing your results.');
  });

  it('writes the due date with the days left', () => {
    expect(dueText('2027-01-14', '2026-11-24')).toBe('14 Jan 2027 · 51 days');
    expect(dueText('2026-11-24', '2026-11-24')).toBe('24 Nov 2026 · today');
    expect(dueText('2026-11-20', '2026-11-24')).toBe('20 Nov 2026 · 4 days late');
    expect(dueText(null, '2026-11-24')).toBe('No due date');
  });

  it('picks the scorecard in progress and the finalized scores, oldest first', () => {
    const row = (id: number, status: Scorecard['status'], score: number | null) =>
      ({ id, status, overallScore: score }) as Scorecard;
    const rows = [row(3, 'Draft', null), row(2, 'Finalized', 80), row(1, 'Finalized', 70)];
    expect(currentScorecard(rows)?.id).toBe(3);
    expect(scoreHistory(rows).map((r) => r.id)).toEqual([1, 2]);
    expect(currentScorecard([row(1, 'Finalized', 70)])).toBeNull();
  });
});
