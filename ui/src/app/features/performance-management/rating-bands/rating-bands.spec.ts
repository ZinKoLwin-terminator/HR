import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { RatingBand, Scorecard } from '../../../core/models/kpi.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { RatingBandDataService } from '../../../core/services/data/kpi-data.services';
import { DEFAULT_RATING_BANDS } from '../../../mock-data/kpi/rating-bands.mock';
import {
  RatingBandFormData,
  RatingBandFormDialogComponent,
} from './rating-band-form-dialog.component';
import {
  bandFor,
  bandFormErrors,
  bandTones,
  changeNotes,
  coverageText,
  exampleScores,
  landing,
  latestScoredPeriod,
  parseScore,
  rangeText,
  scaleBands,
  scaleGeometry,
  scoreReason,
  toneAt,
} from './rating-band-view';

const BANDS = DEFAULT_RATING_BANDS;
const byLabel = (label: string) => BANDS.find((b) => b.label === label)!;

const scorecard = (periodId: number, periodName: string, overallScore: number | null) =>
  ({ periodId, periodName, overallScore }) as Scorecard;

describe('Rating band helpers', () => {
  it('orders the active bands from 0 up, each up to the next', () => {
    const scale = scaleBands(BANDS);
    expect(scale.map((s) => [s.from, s.to])).toEqual([
      [0, 40],
      [40, 60],
      [60, 75],
      [75, 90],
      [90, null],
    ]);
    expect(rangeText(scale[3])).toBe('75 – under 90');
    expect(rangeText(scale[4])).toBe('90 and up');
  });

  it('colours the bands by rank: teal on top, red at the bottom, inactive muted', () => {
    const tones = bandTones(BANDS);
    expect(BANDS.map((b) => tones.get(b.id))).toEqual(['teal', 'blue', 'slate', 'amber', 'red']);
    expect(toneAt(0, 1)).toBe('teal');
    const withInactive = BANDS.map((b) =>
      b.label === 'Outstanding' ? { ...b, status: 'Inactive' as const } : b,
    );
    expect(bandTones(withInactive).get(byLabel('Outstanding').id)).toBe('muted');
    expect(bandTones(withInactive).get(byLabel('Exceeds Expectations').id)).toBe('teal');
  });

  it('gives a score the band with the highest minimum it reaches, after rounding', () => {
    expect(bandFor(78.5, BANDS)?.label).toBe('Exceeds Expectations');
    expect(bandFor(89.99, BANDS)?.label).toBe('Exceeds Expectations');
    expect(bandFor(89.995, BANDS)?.label).toBe('Outstanding');
    expect(bandFor(104, BANDS)?.label).toBe('Outstanding');
    expect(bandFor(0, BANDS)?.label).toBe('Unsatisfactory');
    expect(scoreReason(78.5, BANDS)).toBe('78.5 reaches 75 but not 90');
    expect(scoreReason(104, BANDS)).toBe('104 reaches 90, the top band');
  });

  it('gives no label below the lowest active band', () => {
    const noZero = BANDS.filter((b) => b.minScore > 0);
    expect(bandFor(38, noZero)).toBeNull();
    expect(scoreReason(38, noZero)).toBe('38 is below 40, the lowest band: no label');
    expect(coverageText(noZero)).toEqual({
      ok: false,
      text: 'Scores below 40 get no label: no active band starts at 0',
    });
    expect(coverageText(BANDS).ok).toBe(true);
  });

  it('reads only plain non-negative numbers', () => {
    expect(parseScore(' 72.5 ')).toBe(72.5);
    expect(parseScore('-1')).toBeNull();
    expect(parseScore('7e2')).toBeNull();
    expect(parseScore('')).toBeNull();
  });

  it('draws the bar to 110+ with the band minimums and 100 as ticks', () => {
    const g = scaleGeometry(scaleBands(BANDS));
    expect(g.end).toBe(110);
    expect(g.ticks.map((t) => t.label)).toEqual(['0', '40', '60', '75', '90', '100', '110+']);
    expect(g.segments.at(-1)!.left + g.segments.at(-1)!.width).toBeCloseTo(100);
    // A gap below the lowest band shows as "No label".
    expect(scaleGeometry(scaleBands(BANDS.filter((b) => b.minScore > 0))).segments[0].label).toBe(
      'No label',
    );
  });

  it('offers example scores around the band edges', () => {
    expect(exampleScores(scaleBands(BANDS))).toEqual([38, 62, 89.99, 104]);
  });

  it('picks the latest period with scored scorecards and counts the bands', () => {
    const cards = [
      scorecard(1, '2026 Q2', 50),
      scorecard(2, '2026 Q3', 78.5),
      scorecard(2, '2026 Q3', 91),
      scorecard(2, '2026 Q3', 92),
      scorecard(3, '2026 Q4', null),
    ];
    const r = latestScoredPeriod(cards, null)!;
    expect(r).toEqual({ periodId: 2, periodName: '2026 Q3', scores: [78.5, 91, 92] });
    const l = landing(r.scores, BANDS);
    expect(l.counts.get(byLabel('Outstanding').id)).toBe(2);
    expect(l.counts.get(byLabel('Exceeds Expectations').id)).toBe(1);
    expect(l.total).toBe(3);
    expect(l.average).toBe(87.17);
  });

  it('describes moving a minimum: the band, its neighbour and the labels that would change', () => {
    const outstanding = byLabel('Outstanding');
    const notes = changeNotes(
      BANDS,
      { ...outstanding, minScore: 85 },
      { periodId: 2, periodName: '2026 Q3', scores: [86, 88, 91, 70] },
    );
    expect(notes.map((n) => n.text)).toEqual([
      'Outstanding covers 85 and up.',
      'Exceeds Expectations becomes 75 to under 85.',
      "2 of the 4 scored scorecards in 2026 Q3 would earn a different label. Labels already given don't change; the bands apply when a scorecard is next scored.",
    ]);
  });

  it('warns when a band is deactivated and when no band starts at 0 any more', () => {
    const outstanding = byLabel('Outstanding');
    expect(changeNotes(BANDS, { ...outstanding, status: 'Inactive' }, null)[0].text).toBe(
      'Outstanding would no longer be used: scores from 90 and up would get Exceeds Expectations instead.',
    );
    const bottom = byLabel('Unsatisfactory');
    const texts = changeNotes(BANDS, { ...bottom, minScore: 20 }, null).map((n) => n.text);
    expect(texts).toContain('Scores below 20 get no label: no active band starts at 0.');
  });

  it('checks the label and the minimum, naming the band a minimum clashes with', () => {
    expect(bandFormErrors({ label: '', minScore: '', description: '' }, BANDS)).toEqual({
      label: 'Enter a label',
      minScore: 'Enter a minimum score',
    });
    expect(
      bandFormErrors({ label: 'exceeds expectations', minScore: '75', description: '' }, BANDS),
    ).toEqual({
      label: 'A band with this label already exists',
      minScore: 'Exceeds Expectations already starts at 75',
    });
    const check = (minScore: string) =>
      bandFormErrors({ label: 'New', minScore, description: '' }, BANDS).minScore;
    expect(check('501')).toBe('Use a score from 0 to 500');
    expect(check('72.555')).toBe('Use at most 2 decimal places');
    expect(check('abc')).toBe('Enter a number, such as 75 or 72.5');
    expect(check('72.55')).toBeUndefined();
  });
});

describe('RatingBandFormDialogComponent', () => {
  function setup(data: RatingBandFormData, service: Partial<RatingBandDataService> = {}) {
    const close = vi.fn();
    TestBed.configureTestingModule({
      imports: [RatingBandFormDialogComponent],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
        { provide: RatingBandDataService, useValue: service },
        { provide: ConfirmDialogService, useValue: { confirmDelete: () => of(true) } },
      ],
    });
    const fixture = TestBed.createComponent(RatingBandFormDialogComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const type = (id: string, value: string) => {
      const input = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const save = () => {
      el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      fixture.detectChanges();
    };
    return { fixture, el, type, save, close };
  }

  const bands: RatingBand[] = BANDS.map((b) => ({ ...b }));

  it('shows the duplicate errors only after Save, and does not call the server', () => {
    const create = vi.fn();
    const { el, type, save } = setup(
      { band: null, bands, results: null, canDelete: false },
      { create },
    );
    type('band-label', 'Exceeds expectations');
    type('band-minScore', '75');
    expect(el.textContent).not.toContain('already');
    save();
    expect(el.textContent).toContain('A band with this label already exists');
    expect(el.textContent).toContain('Exceeds Expectations already starts at 75');
    expect(el.textContent).toContain('2 fields need your attention');
    expect(create).not.toHaveBeenCalled();
  });

  it('previews a moved minimum on the scale', () => {
    const outstanding = bands.find((b) => b.label === 'Outstanding')!;
    const { el, type } = setup({
      band: outstanding,
      bands,
      results: { periodId: 2, periodName: '2026 Q3', scores: [86, 95] },
      canDelete: true,
    });
    expect(el.textContent).toContain('Edit Outstanding');
    type('band-minScore', '85');
    expect(el.textContent).toContain('Outstanding covers 85 and up.');
    expect(el.textContent).toContain('Exceeds Expectations becomes 75 to under 85.');
    expect(el.textContent).toContain('1 of the 2 scored scorecards in 2026 Q3');
    expect(el.textContent).toContain('Delete');
  });

  it('creates an active band with trimmed values and a numeric minimum', () => {
    const saved = { id: 9, label: 'Exceptional', minScore: 100 } as RatingBand;
    const create = vi.fn(() => of(saved));
    const { type, save, close } = setup(
      { band: null, bands, results: null, canDelete: false },
      { create },
    );
    type('band-label', ' Exceptional ');
    type('band-minScore', '100');
    save();
    expect(create).toHaveBeenCalledWith({
      label: 'Exceptional',
      minScore: 100,
      description: '',
      status: 'Active',
    });
    expect(close).toHaveBeenCalledWith({ action: 'saved', band: saved });
  });

  it('shows a field error from the server on that field', () => {
    const create = vi.fn(() =>
      throwError(() => ({
        code: 'Conflict',
        message: 'Minimum score must be unique.',
        fieldErrors: { minScore: 'Minimum score "95" already exists.' },
      })),
    );
    const { el, type, save } = setup(
      { band: null, bands, results: null, canDelete: false },
      { create },
    );
    type('band-label', 'Exceptional');
    type('band-minScore', '95');
    save();
    expect(el.textContent).toContain('Minimum score "95" already exists.');
  });
});
