import { describe, expect, it } from 'vitest';
import { CAPABILITIES, planTransition } from '../../shared/transition.ts';
import { analysis, track } from './fixtures.ts';

const auto = { transition: 'auto', blendBars: 'auto' } as const;
const local = (k: string, o = {}) => track(k, 'local', { analysis: analysis(o) });

describe('source capabilities', () => {
  it('only lets local files be analysed, blended and used to prime Jukebox', () => {
    expect(CAPABILITIES.local).toEqual({ analyze: true, blend: true, fade: true, prime: true });
    for (const s of ['spotify', 'youtube'] as const) expect(CAPABILITIES[s]).toEqual({ analyze: false, blend: false, fade: true, prime: false });
  });
});

describe('planner', () => {
  it('beat-matches two compatible local files', () => expect(planTransition(local('a'), local('b', { bpm: 124 }), auto).mode).toBe('beatmatch'));
  it.each([['spotify', 'local'], ['local', 'spotify'], ['youtube', 'youtube'], ['spotify', 'spotify'], ['youtube', 'local']] as const)(
    'never overlaps %s into %s, even if an analysis is present', (x, y) => {
      const t = planTransition(track('a', x, { analysis: analysis() }), track('b', y, { analysis: analysis() }), auto);
      expect(t.mode).toBe('fade'); expect(t.beat).toBeUndefined();
    });
  it('fades when the beat is unclear, unknown or too far away', () => {
    expect(planTransition(local('a'), local('b', { beatConfidence: 0.1 }), auto).mode).toBe('fade');
    expect(planTransition(local('a'), local('b', { bpm: 150 }), auto).mode).toBe('fade');
    expect(planTransition(local('a'), track('b'), auto).mode).toBe('fade');
  });
  it('cuts when the host says so, or when volume cannot be changed', () => {
    expect(planTransition(local('a'), local('b'), { ...auto, transition: 'cut' }).mode).toBe('cut');
    expect(planTransition(local('a'), track('b', 'youtube'), auto, (s) => ({ ...CAPABILITIES[s], fade: s === 'local' })).mode).toBe('cut');
  });
  it.each([4, 8, 16] as const)('honours a %i bar blend on bar lines, inside both tracks', (bars) => {
    const a = local('a', { bpm: 128, firstBeat: 0.2, downbeat: 2 }), b = local('b', { bpm: 126, firstBeat: 0.1, downbeat: 1 });
    const p = planTransition(a, b, { transition: 'auto', blendBars: bars }).beat!;
    expect(p.bars).toBe(bars);
    const barIndex = (p.aStart - 0.2 - 2 * a.analysis!.beatLength) / (4 * a.analysis!.beatLength);
    expect(barIndex).toBeCloseTo(Math.round(barIndex), 6);
    expect(p.bEnd - p.bStart).toBeCloseTo(bars * 4 * b.analysis!.beatLength, 6);
    expect(p.bStart).toBeGreaterThanOrEqual(0);
    expect(p.aStart + bars * 4 * a.analysis!.beatLength).toBeLessThanOrEqual(a.duration);
  });
  it('lands on the drop', () => {
    const barEnergy = [...Array(16).fill(-22), ...Array(74).fill(-12)];
    const p = planTransition(local('a'), local('b', { barEnergy }), { transition: 'auto', blendBars: 8 }).beat!;
    expect(p.bEnd).toBeCloseTo(16 * 2);
  });
  it('reads a half-time track at double time', () => {
    const p = planTransition(local('a', { bpm: 140 }), local('b', { bpm: 70 }), { transition: 'auto', blendBars: 8 }).beat!;
    expect(p.fold).toBe(2); expect(p.bEnd - p.bStart).toBeCloseTo(4 * 4 * (60 / 70));
  });
});
