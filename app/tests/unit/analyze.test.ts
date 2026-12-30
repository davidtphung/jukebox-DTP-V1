import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import Essentia from 'essentia.js/dist/essentia.js-core.es.js';
import { analyze, toCamelot } from '../../src/audio/analyze.ts';
import { DEMOS, makeDemo } from '../../src/audio/demo.ts';
import { makeListener } from '../../src/audio/listener.ts';

const listen = makeListener(new Essentia(createRequire(import.meta.url)('essentia.js/dist/essentia-wasm.umd.js')));
const mono = ([l, r]: [Float32Array, Float32Array]) => l.map((v, i) => (v + r[i]!) / 2);

it('names keys the way DJs do', () => {
  expect([['A', 'minor'], ['C', 'major'], ['E', 'minor'], ['F#', 'major'], ['Gb', 'major'], ['G#', 'minor'], ['B', 'major'], ['Db', 'minor']].map(([k, s]) => toCamelot(k!, s!))).toEqual(['8A', '8B', '9A', '2B', '2B', '1A', '1B', '12A']);
  expect(toCamelot('H', 'minor')).toBe('');
});

describe('analysis against songs whose tempo, key and first beat are known', () => {
  const keys = ['8A', '9A', '8B', '10A', '7A', '4A'];
  DEMOS.forEach((d, i) => it(d.title, () => {
    const a = analyze(mono(makeDemo(d)), 44100, listen, 0.8), fold = Math.round((a.bpm / d.bpm) * 2) / 2;
    expect(Math.abs(a.bpm / fold - d.bpm)).toBeLessThan(0.02);
    // The songs start on beat one, so every grid line should be a whole number of beats from zero.
    const beat = 60 / d.bpm / fold, off = ((a.firstBeat % beat) + beat) % beat;
    expect(Math.min(off, beat - off)).toBeLessThan(0.006);
    expect(a.beatConfidence).toBeGreaterThan(0.5);
    expect(a.camelot).toBe(keys[i]);
    if (fold === 1) expect((Math.round(a.firstBeat / beat) + a.downbeat) % 4).toBe(0);
  }, 60_000));
});

it('says so when there is no steady beat', () => {
  const sr = 44100, x = new Float32Array(sr * 60);
  let t = 0, seed = 1;
  while (t < 59) { const s = Math.floor(t * sr); for (let i = 0; i < 3000; i++) x[s + i]! += Math.sin((2 * Math.PI * 70 * i) / sr) * Math.exp(-i / 700); seed = (seed * 16807) % 2147483647; t += 0.25 + (seed / 2147483647) * 0.6; }
  expect(analyze(x, sr, listen).beatConfidence).toBeLessThan(0.35);
}, 60_000);

it('copes with silence', () => {
  const a = analyze(new Float32Array(44100 * 20), 44100, listen, 0);
  expect(a.beatConfidence).toBe(0); expect(a.camelot).toBe(''); expect(JSON.stringify(a)).not.toContain('null');
}, 60_000);
