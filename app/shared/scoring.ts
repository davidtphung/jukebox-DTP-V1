import tuning from './tuning.json' with { type: 'json' };
import type { SharedAnalysis } from './types.ts';

export interface Weights { key: number; tempo: number; energy: number }
/** Tuned values live in tuning.json, the one runtime file the improvement loop may propose changes to. */
export const TUNING: { version: number; weights: Weights; fadeSeconds: number } = tuning;

/** How well track B follows track A. All scores are 0..1. */
/** Widest tempo change a beat-matched blend may ask of either track. */
export const MAX_BEND = 0.08;
export const MIN_BEAT_CONFIDENCE = 0.35;
const NEUTRAL = 0.5;

export function parseCamelot(code: string): { n: number; mode: 'A' | 'B' } | null {
  const m = /^(1[0-2]|[1-9])([AB])$/.exec(code);
  return m ? { n: Number(m[1]), mode: m[2] as 'A' | 'B' } : null;
}

/** Steps around the Camelot wheel, counting a change between the A and B rings as one step. */
export function camelotDistance(a: string, b: string): number | null {
  const x = parseCamelot(a), y = parseCamelot(b);
  if (!x || !y) return null;
  const around = Math.min((x.n - y.n + 12) % 12, (y.n - x.n + 12) % 12);
  return around + (x.mode === y.mode ? 0 : 1);
}

export function keyScore(a: string, b: string): number {
  const d = camelotDistance(a, b);
  return d === null ? NEUTRAL : [1, 0.9, 0.55, 0.25][d] ?? 0.1;
}

/** Reads B at half, normal or double time, whichever lands nearest A. */
export function tempoRatio(a: number, b: number): { fold: 0.5 | 1 | 2; ratio: number } {
  if (!(a > 0) || !(b > 0)) return { fold: 1, ratio: 1 };
  const folds = [1, 0.5, 2] as const;
  const cost = (f: number) => Math.abs(Math.log2((b * f) / a)) + (f === 1 ? 0 : 0.02);
  const fold = folds.reduce((best, f) => (cost(f) < cost(best) ? f : best));
  return { fold, ratio: (b * fold) / a };
}

export function tempoScore(a: number, b: number): number {
  if (!(a > 0) || !(b > 0)) return NEUTRAL;
  return Math.exp(-(((tempoRatio(a, b).ratio - 1) / 0.06) ** 2));
}

const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;

/** Least-squares slope in dB per bar. */
export function slope(v: number[]): number {
  if (v.length < 2) return 0;
  const mx = (v.length - 1) / 2, my = mean(v);
  let num = 0, den = 0;
  v.forEach((y, x) => { num += (x - mx) * (y - my); den += (x - mx) ** 2; });
  return num / den;
}

/** Does B pick up where A's energy is heading? Extends A's closing slope and compares levels. */
export function energyScore(a: SharedAnalysis, b: SharedAnalysis): number {
  // A long fade-out is an ending rather than a direction, so ignore bars far below A's own level.
  const loud = (t: SharedAnalysis) => {
    const top = Math.max(...t.barEnergy);
    return t.barEnergy.filter((e) => e > top - 15).map((e) => e + t.gainDb);
  };
  if (!a.barEnergy.length || !b.barEnergy.length) return NEUTRAL;
  const out = loud(a).slice(-16), into = loud(b).slice(0, 16);
  const heading = mean(out.slice(-8)) + Math.max(-3, Math.min(3, slope(out) * 4));
  return Math.exp(-(((mean(into) - heading) / 6) ** 2));
}

export interface Fit { key: number; tempo: number; energy: number }
export interface Compatibility extends Fit { total: number }

export const weigh = (f: Fit, w: Weights) => (w.key * f.key + w.tempo * f.tempo + w.energy * f.energy) / (w.key + w.tempo + w.energy);

/** Index of the best fit. Unknown fits lose to any known one, and ties go to whoever has waited longest. */
export function pickBest(fits: (Fit | null)[], w: Weights = TUNING.weights): number {
  let best = 0, top = -Infinity;
  fits.forEach((f, i) => {
    const s = f ? weigh(f, w) : -1;
    if (s > top) { top = s; best = i; }
  });
  return best;
}

export function compatibility(a?: SharedAnalysis, b?: SharedAnalysis, w: Weights = TUNING.weights): Compatibility | null {
  if (!a || !b) return null;
  const key = keyScore(a.camelot, b.camelot), tempo = tempoScore(a.bpm, b.bpm), energy = energyScore(a, b);
  return { key, tempo, energy, total: weigh({ key, tempo, energy }, w) };
}

/** Best follow-ups first. Tracks without an analysis sort last, in their original order. */
export function rankNext<T extends { analysis?: SharedAnalysis }>(current: SharedAnalysis | undefined, tracks: T[]) {
  return tracks
    .map((track, i) => ({ track, i, score: compatibility(current, track.analysis) }))
    .sort((x, y) => (y.score?.total ?? -1) - (x.score?.total ?? -1) || x.i - y.i)
    .map(({ track, score }) => ({ track, score }));
}
