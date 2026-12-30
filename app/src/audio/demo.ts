/** Original songs made from arithmetic, so the whole app can be tried with nobody's music. */
export interface DemoSong { title: string; artist: string; bpm: number; root: number; minor: boolean; feel: 'house' | 'broken' | 'half' }

export const DEMOS: DemoSong[] = [
  { title: 'Night Ferry', artist: 'Halden Pier', bpm: 124, root: 9, minor: true, feel: 'house' },
  { title: 'Copper Sun', artist: 'Marlo Vane', bpm: 126, root: 4, minor: true, feel: 'broken' },
  { title: 'Paper Lanterns', artist: 'Ottoline', bpm: 122, root: 0, minor: false, feel: 'house' },
  { title: 'Tidewater', artist: 'Halden Pier', bpm: 128, root: 11, minor: true, feel: 'house' },
  { title: 'Low Orbit', artist: 'Harbor Unit', bpm: 118, root: 2, minor: true, feel: 'broken' },
  { title: 'Quiet Machinery', artist: 'Edda Vance', bpm: 100, root: 5, minor: true, feel: 'half' },
];

function dice(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
}

const wavetables = new Map<number, Float32Array>();
/** One period of a tone with eight harmonics. Brighter tones keep more of the upper ones. */
function table(bright: number, harmonics: number) {
  const id = bright * 100 + harmonics;
  if (!wavetables.has(id)) wavetables.set(id, Float32Array.from({ length: 4097 }, (_, i) => { let v = 0; for (let h = 1; h <= harmonics; h++) v += Math.sin((2 * Math.PI * h * i) / 4096 + h) / h ** (2.2 - bright); return v; }));
  return wavetables.get(id)!;
}

/** Intro, verse, break, drop, outro. */
export function makeDemo(s: DemoSong, sr = 44100, bars = 56): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const r = dice(s.title), beat = 60 / s.bpm, n = Math.round((bars * 4 * beat + 2) * sr), L = new Float32Array(n), R = new Float32Array(n);
  const put = (length: number, t: number, gain: number, pan: number, f: (i: number) => number) => {
    const start = Math.round(t * sr), end = Math.min(length, n - start), l = gain * Math.cos(((pan + 1) * Math.PI) / 4), q = gain * Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < end; i++) { const v = f(i); L[start + i]! += v * l; R[start + i]! += v * q; }
  };
  const pluck = (i: number, attack: number, decay: number) => Math.min(1, i / sr / attack) * Math.exp(-i / sr / decay);
  const kick = Float32Array.from({ length: Math.round(0.32 * sr) }, (_, i) => { const t = i / sr; return Math.sin(2 * Math.PI * (48 * t + 110 * 0.028 * (1 - Math.exp(-t / 0.028)))) * Math.exp(-t / 0.1); });
  const noise = (length: number, decay: number, lo: number, hi: number) => {
    const kl = 1 - Math.exp((-2 * Math.PI * hi) / sr), kh = 1 - Math.exp((-2 * Math.PI * lo) / sr);
    let a = 0, b = 0;
    return Float32Array.from({ length }, (_, i) => { a += kl * ((r() * 2 - 1) * pluck(i, 0.0008, decay) - a); b += kh * (a - b); return (a - b) * 1.8; });
  };
  const hat = noise(2600, 0.02, 7000, 14000), snare = noise(9000, 0.055, 900, 8000);
  const tone = (hz: number, bright: number) => {
    const w = table(bright, Math.max(1, Math.min(8, Math.floor(9000 / hz)))), step = (hz * 4096) / sr;
    return (i: number) => { const p = (i * step) % 4096, k = Math.floor(p); return w[k]! + (w[k + 1]! - w[k]!) * (p - k); };
  };
  // i, VI, iv, v. The commoner i, VI, III, VII is just as much in the relative major, so nobody could say which key it's in.
  const prog = s.minor ? [0, 8, 5, 7] : [0, 9, 5, 7], minorChord = [0, 3, 7], majorChord = [0, 4, 7];
  const shapes = s.minor ? [minorChord, majorChord, minorChord, minorChord] : [majorChord, minorChord, majorChord, majorChord];
  const scale = s.minor ? [0, 3, 5, 7, 10, 12] : [0, 2, 4, 7, 9, 12], motif = Array.from({ length: 8 }, () => Math.floor(r() * scale.length));
  const hz = (semis: number) => 440 * 2 ** ((semis - 9) / 12);
  for (let bar = 0; bar < bars; bar++) {
    const t0 = bar * 4 * beat, chord = prog[bar % 4]!, low = s.root + chord > 9 ? 12 : 0;
    const verse = bar >= 8 && bar < 24, drop = bar >= 32 && bar < 48, length = Math.round(4 * beat * sr);
    if (bar >= 4 && bar < bars - 4) for (const semi of shapes[bar % 4]!) for (const [detune, pan] of [[-0.0025, -0.6], [0.0025, 0.6]] as const) {
      const f = tone(hz(s.root + chord + semi - low) * (1 + detune), 0.5);
      put(length, t0, 0.045, pan, (i) => f(i) * Math.min(1, i / (0.04 * sr), (length - 1 - i) / (0.04 * sr)));
    }
    for (let q = 0; q < 4; q++) {
      const t = t0 + q * beat, half = s.feel === 'half';
      if (bar < 24 || bar >= 32) {
        if (!half || q % 2 === 0) put(kick.length, t, 0.62, 0, (i) => kick[i]!);
        if (half ? q === 2 : q % 2 === 1) put(snare.length, t, 0.5, 0, (i) => snare[i]!);
        put(hat.length, t + beat / 2, 0.35, 0.3, (i) => hat[i]!);
        if (s.feel === 'broken') put(hat.length, t + beat * 0.75, 0.22, -0.3, (i) => hat[i]!);
      }
      if (verse || drop) for (const e of [0, 0.5]) { const f = tone(hz(s.root + chord - 24 - low), 0.3); put(Math.round(beat * 0.45 * sr), t + e * beat, 0.26, 0, (i) => f(i) * pluck(i, 0.004, 0.16)); }
      if (drop || (verse && bar >= 16)) { const f = tone(hz(s.root + scale[motif[(bar * 4 + q) % 8]!]!), 0.9); put(Math.round(beat * 0.8 * sr), t, 0.1, q % 2 ? -0.15 : 0.15, (i) => f(i) * pluck(i, 0.006, 0.22)); }
    }
  }
  let top = 0;
  for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(L[i]!), Math.abs(R[i]!));
  for (let i = 0; i < n; i++) { L[i]! *= 0.8 / top; R[i]! *= 0.8 / top; }
  return [L, R];
}
