import { EXPLORE, FADE_CHOICES } from '../server/room.ts';
import type { Decision } from '../server/telemetry.ts';
import { pickBest, type Weights } from '../shared/scoring.ts';
import { flowScore } from './score.ts';

/**
 * Offline replay. Asks: had these sessions run with other settings, how would they have scored?
 *
 * Only choices whose odds were logged can answer that. Each one is reweighted by how likely the
 * other settings were to make the same choice, divided by how likely it really was (self-normalised
 * inverse propensity scoring). Whole sessions are resampled for the interval, because songs in one
 * evening share the same people and the same mood.
 */
export interface Policy { weights: Weights; fadeSeconds: number }

/** Chance that a policy makes the logged choice. It explores exactly as much as the live one does. */
export function chance(d: Decision, p: Policy): number {
  let c = 1;
  if (d.next) c *= EXPLORE / d.next.fits.length + (d.next.chosen === pickBest(d.next.fits, p.weights) ? 1 - EXPLORE : 0);
  if (d.fade) c *= EXPLORE / FADE_CHOICES.length + (d.fade.seconds === p.fadeSeconds ? 1 - EXPLORE : 0);
  return c;
}

const logged = (d: Decision) => (d.next?.propensity ?? 1) * (d.fade?.propensity ?? 1);

/** Weighted sums for one session: enough to rebuild any average after resampling. */
interface Sums { w: number; w2: number; score: number; skip: number }
const NONE: Sums = { w: 0, w2: 0, score: 0, skip: 0 };
const plus = (a: Sums, b: Sums): Sums => ({ w: a.w + b.w, w2: a.w2 + b.w2, score: a.score + b.score, skip: a.skip + b.skip });

export type Sessions = Decision[][];

/** Groups lines into sessions and drops the ones no setting could have changed. */
export function sessionsOf(lines: Decision[]): Sessions {
  const by = new Map<string, Decision[]>();
  for (const d of lines) if (d.next || d.fade) by.set(d.session, [...(by.get(d.session) ?? []), d]);
  return [...by.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v);
}

function sums(session: Decision[], p: Policy): Sums {
  return session.reduce((acc, d) => {
    const w = chance(d, p) / logged(d);
    return plus(acc, { w, w2: w * w, score: w * flowScore(d.outcome), skip: w * Number(d.outcome.earlySkip) });
  }, NONE);
}

export interface Value { score: number; skipRate: number; effective: number }
const value = (s: Sums): Value => ({ score: s.w ? s.score / s.w : NaN, skipRate: s.w ? s.skip / s.w : NaN, effective: s.w2 ? (s.w * s.w) / s.w2 : 0 });
export const evaluate = (sessions: Sessions, p: Policy): Value => value(sessions.map((s) => sums(s, p)).reduce(plus, NONE));

export function seeded(seed: number) {
  let h = seed >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export interface Comparison { base: Value; next: Value; gain: number; low: number; high: number; skipHigh: number; alpha: number; sessions: number }

/** Paired bootstrap: both policies are scored on the same resampled evenings. */
export function compare(sessions: Sessions, base: Policy, next: Policy, alpha = 0.05, rounds = 4000, seed = 1): Comparison {
  const a = sessions.map((s) => sums(s, base)), b = sessions.map((s) => sums(s, next)), random = seeded(seed);
  const gains: number[] = [], skips: number[] = [];
  for (let r = 0; r < rounds; r++) {
    let x = NONE, y = NONE;
    for (let i = 0; i < sessions.length; i++) { const k = Math.floor(random() * sessions.length); x = plus(x, a[k]!); y = plus(y, b[k]!); }
    const vx = value(x), vy = value(y);
    gains.push(vy.score - vx.score); skips.push(vy.skipRate - vx.skipRate);
  }
  gains.sort((p, q) => p - q); skips.sort((p, q) => p - q);
  const at = (v: number[], q: number) => v[Math.min(v.length - 1, Math.max(0, Math.floor(q * v.length)))] ?? NaN;
  const vb = value(a.reduce(plus, NONE)), vn = value(b.reduce(plus, NONE));
  return { base: vb, next: vn, gain: vn.score - vb.score, low: at(gains, alpha / 2), high: at(gains, 1 - alpha / 2), skipHigh: at(skips, 1 - alpha / 2), alpha, sessions: sessions.length };
}
