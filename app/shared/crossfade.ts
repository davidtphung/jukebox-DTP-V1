/** Crossfade math. Pure functions so the curves can be tested without an AudioContext. */

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Raised cosine from 0 to 1 while x goes from a to b. */
export function ramp(x: number, a = 0, b = 1): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * clamp01((x - a) / (b - a)));
}

/** Gains whose squares always sum to 1, so two unrelated songs keep a steady loudness. */
export function equalPower(x: number): { out: number; in: number } {
  const t = ramp(x) * (Math.PI / 2);
  return { out: Math.cos(t), in: Math.sin(t) };
}

/** Lowest a shelf goes when one song hands its bass over to the other. */
export const BASS_CUT_DB = -30;
export const TREBLE_CUT_DB = -10;

/** Basslines trade places over two beats around the middle, so they never fight. */
export function bassSwap(x: number, beats: number): { out: number; in: number } {
  const half = 1 / Math.max(4, beats);
  const t = ramp(x, 0.5 - half, 0.5 + half);
  return { out: BASS_CUT_DB * t, in: BASS_CUT_DB * (1 - t) };
}

/** The new song's hi-hats arrive slightly ahead of its body. */
export function trebleSwap(x: number): { out: number; in: number } {
  return { out: TREBLE_CUT_DB * ramp(x, 0.4, 1), in: TREBLE_CUT_DB * (1 - ramp(x, 0, 0.6)) };
}

export function curve(fn: (x: number) => number, points = 129): Float32Array<ArrayBuffer> {
  return Float32Array.from({ length: points }, (_, i) => fn(i / (points - 1)));
}

/**
 * Beat lengths across the blend, gliding from A's to B's. Neither song is stretched
 * outside the blend, so there is no tempo step where the blend begins or ends.
 */
export function tempoGlide(beatA: number, beatB: number, beats: number): number[] {
  const times = [0];
  for (let i = 0; i < beats; i++) {
    const t = ramp((i + 0.5) / beats);
    times.push(times[i]! + beatA ** (1 - t) * beatB ** t);
  }
  return times;
}

/** Volume for a sequential fade. Perceptual, so it sounds even rather than dropping off at the end. */
export function fadeVolume(x: number): number {
  return (1 - clamp01(x)) ** 1.6;
}
