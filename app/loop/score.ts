import type { Outcome } from '../server/telemetry.ts';

/**
 * Flow Score: how well one change of song went, from 0 to 1.
 *
 *   0.40  completion   how much of the new song was played
 *   0.30  no early skip in the first 30 seconds, which is where a bad change shows
 *   0.20  thumbs       from -1..1 to 0..1. When nobody voted, its share goes to the others
 *   0.10  wait         1 up to 20 minutes in the queue, then falling, half gone after 40 more
 *
 * The weights are a judgement, not a measurement, and the loop is not allowed to change them:
 * something that can redefine success always succeeds.
 */
export const PARTS = { completion: 0.4, stayed: 0.3, thumbs: 0.2, wait: 0.1 } as const;

export function flowScore(o: Outcome): number {
  const wait = o.wait <= 20 ? 1 : 0.5 ** ((o.wait - 20) / 40);
  let sum = PARTS.completion * o.completion + PARTS.stayed * (o.earlySkip ? 0 : 1) + PARTS.wait * wait;
  let of: number = PARTS.completion + PARTS.stayed + PARTS.wait;
  if (o.thumbs !== null) { sum += PARTS.thumbs * ((o.thumbs + 1) / 2); of += PARTS.thumbs; }
  return sum / of;
}
