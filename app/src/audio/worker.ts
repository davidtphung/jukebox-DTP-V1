import { sha256js } from '../../shared/sha256.ts';
import type { Analysis } from '../../shared/types.ts';
import { analyze, type Listener } from './analyze.ts';
import { DEMOS, makeDemo } from './demo.ts';
import { makeListener } from './listener.ts';
import { stretch, type TimeMap } from './stretch.ts';

/** Everything slow happens here, so the page never stutters. */
export type Job =
  | { t: 'hash'; data: ArrayBuffer }
  | { t: 'analyze'; mono: Float32Array<ArrayBuffer>; peak: number }
  | { t: 'demo'; index: number }
  | { t: 'stretch'; channels: Float32Array<ArrayBuffer>[]; map: TimeMap; anchorEnd: boolean };
export interface Results { hash: string; analyze: Analysis; demo: Float32Array<ArrayBuffer>[]; stretch: Float32Array<ArrayBuffer>[] }

const RATE = 44100;
let listener: Listener | undefined;

/** Loaded on first use, so a guest who only needs a file fingerprint doesn't download it. */
async function listen(): Promise<Listener> {
  if (listener) return listener;
  const [{ EssentiaWASM }, { default: Essentia }] = await Promise.all([import('essentia.js/dist/essentia-wasm.es.js'), import('essentia.js/dist/essentia.js-core.es.js')]);
  return (listener = makeListener(new Essentia(EssentiaWASM)));
}

async function run(job: Job) {
  switch (job.t) {
    case 'hash': return sha256js(new Uint8Array(job.data));
    case 'analyze': return analyze(job.mono, RATE, await listen(), job.peak);
    case 'demo': return makeDemo(DEMOS[job.index]!, RATE);
    case 'stretch': return stretch(job.channels, RATE, job.map, job.anchorEnd);
  }
}

const scope = self as unknown as { onmessage: ((e: MessageEvent<{ id: number; job: Job }>) => void) | null; postMessage(m: unknown, t?: Transferable[]): void };
scope.onmessage = async ({ data: { id, job } }) => {
  try {
    const result = await run(job);
    scope.postMessage({ id, result }, Array.isArray(result) ? result.map((c) => c.buffer) : []);
  } catch (e) {
    scope.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
  }
};
