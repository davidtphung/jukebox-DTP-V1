import { describe, expect, it } from 'vitest';
import { BASS_CUT_DB, bassSwap, curve, equalPower, fadeVolume, tempoGlide, trebleSwap } from '../../shared/crossfade.ts';

const steps = Array.from({ length: 101 }, (_, i) => i / 100);

describe('equal-power curve', () => {
  it('keeps total power at 1 the whole way', () => {
    for (const x of steps) { const g = equalPower(x); expect(g.in ** 2 + g.out ** 2).toBeCloseTo(1, 10); }
  });
  it('starts and ends on exactly one song', () => {
    expect(equalPower(0)).toEqual({ out: 1, in: 0 });
    expect(equalPower(1).out).toBeCloseTo(0, 12);
    expect(equalPower(1).in).toBe(1);
    expect(equalPower(0.5).in).toBeCloseTo(Math.SQRT1_2);
  });
  it('clamps outside the blend', () => { expect(equalPower(-1).out).toBe(1); expect(equalPower(2).in).toBe(1); });
});

describe('EQ swap', () => {
  it('never has both basslines up', () => {
    for (const x of steps) { const b = bassSwap(x, 32); expect(b.in + b.out).toBeCloseTo(BASS_CUT_DB); }
  });
  it('is flat on whichever song is alone, so the EQ is inaudible at both ends', () => {
    expect(bassSwap(0, 32).out).toBeCloseTo(0); expect(bassSwap(1, 32).in).toBeCloseTo(0);
    expect(trebleSwap(0).out).toBeCloseTo(0); expect(trebleSwap(1).in).toBeCloseTo(0);
  });
  it('swaps within two beats of the middle', () => { expect(bassSwap(0.46, 32).out).toBeCloseTo(0); expect(bassSwap(0.54, 32).in).toBeCloseTo(0); });
});

describe('tempo glide', () => {
  it('begins at A and ends at B', () => {
    const t = tempoGlide(0.5, 0.48, 32), len = t.slice(1).map((x, i) => x - t[i]!);
    expect(t).toHaveLength(33);
    expect(len[0]).toBeCloseTo(0.5, 3); expect(len.at(-1)).toBeCloseTo(0.48, 3);
    expect(len.every((v, i) => i === 0 || v <= len[i - 1]! + 1e-12)).toBe(true);
  });
  it('is a plain grid when tempos match', () => tempoGlide(0.5, 0.5, 4).forEach((t, i) => expect(t).toBeCloseTo(i / 2, 12)));
});

it('fades volume from full to silent', () => { expect(fadeVolume(0)).toBe(1); expect(fadeVolume(1)).toBe(0); expect(curve(fadeVolume, 5)).toHaveLength(5); });
