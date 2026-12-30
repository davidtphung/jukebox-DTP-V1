import { expect, test } from 'vitest';
import { rescale } from '../../shared/retime.ts';
import type { SharedAnalysis } from '../../shared/types.ts';

const a: SharedAnalysis = { bpm: 140, beatConfidence: 1, firstBeat: 0.1, beatLength: 60 / 140, downbeat: 3, camelot: '8A', keyName: 'A minor', keyConfidence: 1, barEnergy: [-10, -12, -14], gainDb: 0 };
const barStart = (x: SharedAnalysis) => x.firstBeat + x.downbeat * x.beatLength;

test('halving and doubling the tempo leaves the first bar where it was', () => {
  for (const downbeat of [0, 1, 2, 3]) {
    const x = { ...a, downbeat }, half = rescale(x, 0.5);
    expect(half.bpm).toBe(70);
    expect(barStart(half)).toBeCloseTo(barStart(x), 9);
    if (downbeat < 2) expect(barStart(rescale(x, 2))).toBeCloseTo(barStart(x), 9);
    // A later first bar wraps round to an earlier one, a whole number of new bars before.
    else expect(((barStart(x) - barStart(rescale(x, 2))) / (rescale(x, 2).beatLength * 4)) % 1).toBeCloseTo(0, 9);
  }
  expect(rescale(a, 0.5).barEnergy).toEqual([-11, -14]);
  expect(rescale(a, 2).barEnergy).toHaveLength(6);
});
