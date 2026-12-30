import { FADE_CHOICES } from '../server/room.ts';
import { compare, evaluate, type Comparison, type Policy, type Sessions } from './replay.ts';

export const NEEDS = { sessions: 40, effective: 150, skipMargin: 0.01 } as const;

export interface Verdict { ok: boolean; why: string; candidate: Policy | null; result: Comparison | null }

/** Every split of ten points of weight between key, tempo and energy, each getting at least one. */
export function candidates(): Policy[] {
  const out: Policy[] = [];
  for (let k = 1; k <= 8; k++) for (let t = 1; t <= 9 - k; t++) {
    for (const fadeSeconds of FADE_CHOICES) out.push({ weights: { key: k / 10, tempo: t / 10, energy: (10 - k - t) / 10 }, fadeSeconds });
  }
  return out;
}

/**
 * The confidence asked of the n-th try. Testing again and again on the same kind of data would sooner or
 * later pass by luck, so each try spends less: over all tries together the chance of that stays under 5%.
 */
export const alphaFor = (n: number) => (0.05 * 6) / (Math.PI ** 2 * n * n);

/** Choose on one half of the sessions, judge on the other half, which the choice never saw. */
export function propose(sessions: Sessions, current: Policy, attempt: number, given?: Policy): Verdict {
  const no = (why: string, candidate: Policy | null = null, result: Comparison | null = null): Verdict => ({ ok: false, why, candidate, result });
  if (sessions.length < NEEDS.sessions * 2) return no(`Only ${sessions.length} usable sessions. It needs ${NEEDS.sessions * 2} before a comparison means anything.`);
  const train = sessions.filter((_, i) => i % 2 === 0), held = sessions.filter((_, i) => i % 2 === 1);
  const same = (p: Policy) => p.fadeSeconds === current.fadeSeconds && (['key', 'tempo', 'energy'] as const).every((k) => Math.abs(p.weights[k] - current.weights[k]) < 1e-6);
  let best: Policy | null = given ?? null, top = evaluate(train, current).score;
  if (!given) for (const p of candidates()) {
    const v = evaluate(train, p);
    if (!same(p) && v.effective >= NEEDS.effective / 2 && v.score > top) { top = v.score; best = p; }
  }
  if (!best || same(best)) return no('Nothing beat the current settings on the first half of the sessions.');
  const r = compare(held, current, best, alphaFor(attempt));
  if (r.next.effective < NEEDS.effective) return no(`Too few of the logged choices match these settings (${Math.round(r.next.effective)} effective, ${NEEDS.effective} needed).`, best, r);
  if (!(r.low > 0)) return no('The gain on unseen sessions could be zero or less.', best, r);
  if (r.skipHigh > NEEDS.skipMargin) return no('Early skips might go up by more than one in a hundred.', best, r);
  return { ok: true, why: 'Better on sessions it never saw, and early skips hold steady.', candidate: best, result: r };
}
