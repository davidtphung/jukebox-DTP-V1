import type { Job, Results } from './worker.ts';

/** Runs jobs in a worker. Listening to songs gets its own, so a long one never holds up a blend. */
function lane() {
  let worker: Worker | null = null, last = 0;
  const waiting = new Map<number, { ok(v: any): void; no(e: Error): void }>();
  const start = () => {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'audio-worker' });
    worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); if (data.error) w?.no(new Error(data.error)); else w?.ok(data.result); };
    worker.onerror = () => { worker?.terminate(); worker = null; for (const w of waiting.values()) w.no(new Error('The audio worker stopped.')); waiting.clear(); };
    return worker;
  };
  return <T extends Job['t']>(job: Extract<Job, { t: T }>, transfer: Transferable[] = []): Promise<Results[T]> => new Promise((ok, no) => {
    const id = ++last;
    waiting.set(id, { ok, no });
    (worker ?? start()).postMessage({ id, job }, transfer);
  });
}
export const slow = lane();
export const quick = lane();
