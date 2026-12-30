import { describe, expect, it } from 'vitest';
import { camelotDistance, compatibility, energyScore, keyScore, rankNext, slope, tempoRatio, tempoScore } from '../../shared/scoring.ts';
import { analysis } from './fixtures.ts';

describe('Camelot distance', () => {
  it.each([['8A', '8A', 0], ['8A', '9A', 1], ['8A', '8B', 1], ['12A', '1A', 1], ['1B', '12B', 1], ['8A', '2A', 6], ['8A', '9B', 2]])(
    '%s to %s is %i', (a, b, d) => { expect(camelotDistance(a, b)).toBe(d); expect(camelotDistance(b, a)).toBe(d); });
  it('knows when it does not know', () => {
    expect(camelotDistance('8A', '')).toBeNull();
    expect(camelotDistance('13A', '8A')).toBeNull();
    expect(keyScore('', '8A')).toBe(0.5);
  });
  it('never scores a farther key higher', () => {
    const s = ['8A', '9A', '10A', '11A', '12A', '1A', '2A'].map((k) => keyScore('8A', k));
    expect(s).toEqual([...s].sort((a, b) => b - a));
  });
});

describe('tempo', () => {
  it('folds half and double time', () => {
    expect(tempoRatio(140, 70)).toEqual({ fold: 2, ratio: 1 });
    expect(tempoRatio(87, 174)).toEqual({ fold: 0.5, ratio: 1 });
    expect(tempoRatio(120, 126).fold).toBe(1);
  });
  it('drops as the gap grows and is neutral when unknown', () => {
    expect(tempoScore(120, 120)).toBe(1);
    expect(tempoScore(120, 124)).toBeGreaterThan(tempoScore(120, 130));
    expect(tempoScore(120, 0)).toBe(0.5);
  });
});

describe('energy', () => {
  it('measures slope in dB per bar', () => expect(slope([-20, -19, -18, -17])).toBeCloseTo(1));
  it('prefers a next track that continues the climb', () => {
    const rising = analysis({ barEnergy: Array.from({ length: 64 }, (_, i) => -20 + i * 0.1) });
    const at = (db: number) => analysis({ barEnergy: Array(64).fill(db) });
    expect(energyScore(rising, at(-13))).toBeGreaterThan(energyScore(rising, at(-22)));
  });
  it('compares levels after loudness matching', () => {
    const quiet = analysis({ barEnergy: Array(64).fill(-24), gainDb: 10 });
    expect(energyScore(analysis(), quiet)).toBeCloseTo(1);
  });
});

describe('ranking', () => {
  it('puts the best follow-up first and unknown tracks last', () => {
    const list = [{ n: 'unknown' }, { n: 'clash', analysis: analysis({ camelot: '2A', bpm: 150 }) }, { n: 'good', analysis: analysis({ camelot: '9A', bpm: 122 }) }];
    expect(rankNext(analysis(), list).map((r) => r.track.n)).toEqual(['good', 'clash', 'unknown']);
  });
  it('is perfect for a twin and null without data', () => {
    expect(compatibility(analysis(), analysis())!.total).toBeCloseTo(1);
    expect(compatibility(analysis(), undefined)).toBeNull();
  });
});
