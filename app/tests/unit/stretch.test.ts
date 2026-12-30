import { describe, expect, it } from 'vitest';
import { stretch } from '../../src/audio/stretch.ts';
import { tempoGlide } from '../../shared/crossfade.ts';

const sr = 44100;
const clicks = (beat: number, beats: number) => {
  const x = new Float32Array(Math.round(beat * beats * sr) + sr);
  for (let b = 0; b < beats; b++) for (let i = 0; i < 1500; i++) x[Math.round(b * beat * sr) + i]! += Math.sin((2 * Math.PI * 60 * i) / sr) * Math.exp(-i / 400);
  return x;
};
/** Where the sound first gets going near a time, in seconds. */
const hit = (x: Float32Array, t: number) => { for (let i = Math.round((t - 0.03) * sr); i < (t + 0.05) * sr; i++) if (Math.abs(x[i] ?? 0) > 0.15) return i / sr; return NaN; };

describe('stretching', () => {
  const beatA = 60 / 124, beatB = 60 / 128, glide = tempoGlide(beatA, beatB, 32), src = glide.map((_, i) => i * beatA);
  it('keeps every beat within a few milliseconds of where it should be', () => {
    const [y] = stretch([clicks(beatA, 34)], sr, { src, out: glide }), lead = hit(clicks(beatA, 34), beatA) - beatA;
    expect(y!.length).toBe(Math.round(glide[32]! * sr));
    for (let b = 1; b < 32; b++) expect(Math.abs(hit(y!, glide[b]!) - glide[b]! - lead), `beat ${b}`).toBeLessThan(0.011);
  });
  it('keeps the pitch', () => {
    const x = Float32Array.from({ length: sr * 20 }, (_, i) => Math.sin((2 * Math.PI * 220 * i) / sr));
    const [y] = stretch([x], sr, { src: [0, 10], out: [0, 10.8] });
    let crossings = 0;
    for (let i = sr; i < sr * 9; i++) if (y![i - 1]! < 0 && y![i]! >= 0) crossings++;
    expect(crossings / 8).toBeCloseTo(220, -0.5);
    // No dips where windows meet.
    for (let t = 1; t < 10; t += 0.05) { let top = 0; for (let i = 0; i < 400; i++) top = Math.max(top, Math.abs(y![Math.round(t * sr) + i]!)); expect(top).toBeGreaterThan(0.9); }
  });
  it('joins the recording exactly at the anchored end', () => {
    const x = clicks(beatB, 40).map((v, i) => v + 0.2 * Math.sin((2 * Math.PI * 333 * i) / sr));
    const [a] = stretch([x], sr, { src: src.map((t) => t + 1), out: glide });
    for (let i = 0; i < 900; i++) expect(a![i]).toBeCloseTo(x[sr + i]!, 4);
    const end = 1 + 32 * beatB, [b] = stretch([x], sr, { src: glide.map((_, i) => 1 + i * beatB), out: glide }, true);
    const e = Math.round(end * sr);
    for (let i = 1; i < 900; i++) expect(Math.abs(b![b!.length - i]! - x[e - i]!)).toBeLessThan(0.05);
  });
  it('is quick enough for a 30 second blend', () => {
    const t = performance.now();
    stretch([clicks(0.5, 70), clicks(0.5, 70)], sr, { src: [0, 32], out: [0, 31] });
    expect(performance.now() - t).toBeLessThan(4000);
  });
});
