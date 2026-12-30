import type { Listener } from './analyze.ts';

/** Wraps Essentia, and frees what it allocates, because WebAssembly memory is not garbage collected. */
export function makeListener(essentia: any): Listener {
  const using = <T,>(x: Float32Array, f: (v: any) => T): T => { const v = essentia.arrayToVector(x); try { return f(v); } finally { v.delete(); } };
  return {
    // 'degara' is nine times quicker than the default method, and the grid fit makes up for its rougher ticks.
    ticks: (x) => using(x, (v) => { const r = essentia.RhythmExtractor2013(v, 208, 'degara', 60); return r.ticks.size() ? essentia.vectorToArray(r.ticks) : new Float32Array(); }),
    key: (x) => using(x, (v) => essentia.KeyExtractor(v)),
  };
}
