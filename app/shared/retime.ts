import type { SharedAnalysis } from './types.ts';

/** The same song counted twice as fast or half as fast. Beats stay where they were, so blends stay in time. */
export function rescale(a: SharedAnalysis, by: 2 | 0.5): SharedAnalysis {
  const e = a.barEnergy;
  if (by === 2) return { ...a, bpm: a.bpm * 2, beatLength: a.beatLength / 2, downbeat: (a.downbeat * 2) % 4, firstBeat: a.firstBeat, barEnergy: e.flatMap((x) => [x, x]) };
  // Keep the beats that fall together with the start of a bar.
  const odd = a.downbeat % 2;
  return { ...a, bpm: a.bpm / 2, beatLength: a.beatLength * 2, firstBeat: a.firstBeat + odd * a.beatLength, downbeat: (a.downbeat - odd) / 2, barEnergy: e.filter((_, i) => i % 2 === 0).map((x, i) => (e[i * 2 + 1] === undefined ? x : (x + e[i * 2 + 1]!) / 2)) };
}
