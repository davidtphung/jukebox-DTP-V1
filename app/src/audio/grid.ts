import { fft } from './fft.ts';

/** Rate of the onset curve, in steps per second at 44.1 kHz. */
export const HOP = 256;

/** How suddenly energy arrives, step by step. Bass counts double, because the kick is what people dance to. */
export interface Onsets { all: Float32Array; low: Float32Array }
export function onsets(x: Float32Array, sr: number): Onsets {
  const n = Math.floor(x.length / HOP), low = new Float32Array(n), high = new Float32Array(n);
  // Two one-pole low-passes give a rough kick band. What is left over is everything else.
  const k = 1 - Math.exp((-2 * Math.PI * 150) / sr);
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    let l = 0, h = 0;
    for (let j = i * HOP; j < (i + 1) * HOP; j++) { const v = x[j]!; a += k * (v - a); b += k * (a - b); l += b * b; h += (v - a) ** 2; }
    low[i] = Math.log1p(l * 100); high[i] = Math.log1p(h * 20);
  }
  const rise = (v: Float32Array) => {
    let sum = 0;
    const d = v.map((e, i) => { const r = Math.max(0, e - Math.max(v[i - 1] ?? e, v[i - 2] ?? e)); sum += r; return r; });
    return { d, mean: sum / Math.max(1, n) || 1 };
  };
  const l = rise(low), h = rise(high);
  return { all: l.d.map((v, i) => (2 * v) / l.mean + h.d[i]! / h.mean), low: l.d };
}

export interface Grid { firstBeat: number; beatLength: number; confidence: number }

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1] ?? NaN; };

/**
 * One tempo and one starting point for the whole song.
 *
 * A beat tracker wanders by 10 to 20 ms, which sounds like two drummers when songs overlap. So its ticks
 * are only a first guess: each stretch of sixteen beats is slid to where the hits really are, and a straight
 * line through those positions gives a grid good to about a millisecond. If the line fits badly, the tempo
 * isn't steady and the confidence says so.
 */
export function fitGrid(ticks: ArrayLike<number>, onset: Onsets, sr: number, duration: number): Grid | null {
  if (ticks.length < 16) return null;
  const step = HOP / sr, gaps: number[] = [];
  for (let i = 1; i < ticks.length; i++) gaps.push(ticks[i]! - ticks[i - 1]!);
  let beat = median(gaps);
  if (!(beat > 0.2 && beat < 2)) return null;
  // Trackers slip a beat now and then, so ticks can't simply be counted. Instead, look for the one tempo at
  // which most of them agree about the phase. A slip leaves that agreement alone.
  let first = 0, agree = 0;
  const middle = beat;
  for (let f = 0.97; f <= 1.03; f += (0.1 * middle) / duration) {
    let c = 0, s = 0;
    for (let i = 0; i < ticks.length; i++) { const p = (2 * Math.PI * ticks[i]!) / (middle / f); c += Math.cos(p); s += Math.sin(p); }
    const r = Math.hypot(c, s) / ticks.length;
    if (r > agree) { agree = r; beat = middle / f; first = (Math.atan2(s, c) / (2 * Math.PI)) * beat; }
  }
  let points = Array.from(ticks, (t) => ({ i: Math.round((t - first) / beat), t, w: 1 }));
  /** A straight line through the points, leaving out the strays. */
  const fit = () => {
    let keep = points;
    for (let round = 0; round < 6; round++) {
      let sw = 0, si = 0, st = 0, sii = 0, sit = 0;
      for (const p of keep) { sw += p.w; si += p.w * p.i; st += p.w * p.t; sii += p.w * p.i * p.i; sit += p.w * p.i * p.t; }
      const den = sw * sii - si * si;
      if (Math.abs(den) < 1e-9) return;
      beat = (sw * sit - si * st) / den; first = (st - beat * si) / sw;
      const off = (p: { i: number; t: number }) => Math.abs(p.t - first - beat * p.i);
      const next = points.filter((p) => off(p) <= Math.max(0.004, median(points.map(off)) * 3));
      if (next.length < 4) return;
      keep = next;
    }
  };
  fit();
  const at = (t: number, v = onset.all) => { const p = t / step, i = Math.floor(p), f = p - i; return (v[i] ?? 0) * (1 - f) + (v[i + 1] ?? 0) * f; };
  /** Slides stretches of sixteen beats to where their hits are, and says how much they stand out. */
  const slide = (reach: number) => {
    const blocks: typeof points = [], total = Math.floor((duration - first) / beat);
    let inside = 0, all = 0;
    for (let start = 0; start + 8 <= total; start += 8) {
      const span = Math.min(16, total - start);
      let best = 0, top = -1, sum = 0, n = 0;
      for (let d = -reach; d <= reach; d += step / 4) {
        let s = 0;
        for (let k = 0; k < span; k++) s += at(first + beat * (start + k) + d);
        sum += s; n++;
        if (s > top) { top = s; best = d; }
      }
      const i = start + (span - 1) / 2;
      if (top > 0) blocks.push({ i, t: first + beat * i + best, w: Math.max(0, top - sum / n) });
      for (let k = 0; k < span; k++) inside += at(first + beat * (start + k));
      for (let k = 0; k < span * 8; k++) all += at(first + beat * (start + k / 8)) / 8;
    }
    return { blocks, sharp: all ? inside / all : 0 };
  };
  for (const reach of [0.06, 0.025, 0.012]) {
    const { blocks } = slide(reach);
    if (blocks.length < 3) break;
    points = blocks;
    fit();
  }
  // Trackers sometimes lock to the hi-hats between the beats. The kick drum settles it.
  let onBeat = 0, between = 0;
  for (let t = first; t < duration; t += beat) for (const d of [-step, 0, step]) { onBeat += at(t + d, onset.low); between += at(t + beat / 2 + d, onset.low); }
  if (between > onBeat * 1.15) first += beat / 2;
  // Confidence: do hits land on the grid rather than between it, and in how much of the song?
  const { blocks, sharp } = slide(0.06);
  let on = 0, whole = 0;
  for (const b of blocks) { whole += b.w; if (Math.abs(b.t - first - beat * b.i) < 0.012) on += b.w; }
  const strength = Math.min(1, Math.max(0, (sharp - 1.3) / 1.7)), steady = whole ? Math.min(1, Math.max(0, (on / whole - 0.4) / 0.5)) : 0;
  // The curve marks the step in which a hit begins, so the hit itself is half a step later on average.
  first += step / 2;
  const back = Math.floor(first / beat);
  return { firstBeat: first - back * beat, beatLength: beat, confidence: strength * steady };
}

/** Which beat of four starts the bar: the one where harmony and bass tend to change. */
export function findDownbeat(x: Float32Array, sr: number, g: Grid): number {
  const size = 4096, power = new Float64Array(size / 2), spectrum = fft(size), beats = Math.floor((x.length / sr - g.firstBeat) / g.beatLength);
  const from = 24, chroma: Float64Array[] = [], level: number[] = [];
  for (let b = 0; b < beats; b++) {
    const v = new Float64Array(24), start = Math.round((g.firstBeat + b * g.beatLength) * sr);
    let e = 0;
    // Two looks per beat, both clear of the attack.
    for (const f of [0.3, 0.6]) {
      spectrum(x, start + Math.round(f * g.beatLength * sr) - size / 4, power);
      for (let k = 3; k < 240; k++) {
        const hz = (k * sr) / size, note = Math.round(12 * Math.log2(hz / 440) + 69);
        v[((note % 12) + 12) % 12 + (hz < 180 ? 12 : 0)]! += Math.sqrt(power[k]!);
        e += power[k]!;
      }
    }
    chroma.push(v); level.push(10 * Math.log10(e + 1e-9));
  }
  const cos = (a: Float64Array, b: Float64Array, lo: number, hi: number) => { let d = 0, p = 0, q = 0; for (let i = lo; i < hi; i++) { d += a[i]! * b[i]!; p += a[i]! ** 2; q += b[i]! ** 2; } return p && q ? d / Math.sqrt(p * q) : 1; };
  const score = [0, 0, 0, 0];
  for (let b = 1; b < beats; b++) score[b % 4]! += 1 - cos(chroma[b - 1]!, chroma[b]!, 0, 12) + 0.7 * (1 - cos(chroma[b - 1]!, chroma[b]!, 12, from)) + 0.02 * Math.min(12, Math.abs(level[b]! - level[b - 1]!));
  return score.indexOf(Math.max(...score));
}
