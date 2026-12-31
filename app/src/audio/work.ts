import type { Job, Results } from './worker.ts';
import file from './worker.ts?worker&url';

/** Browsers only start a worker from the page's own site. When the app's files are somewhere else, a one-line worker made here loads the real one. */
function begin(): Worker {
  const url = new URL(file, location.href), how = { type: 'module', name: 'audio-worker' } as const;
  return new Worker(url.origin === location.origin ? url : URL.createObjectURL(new Blob([`import ${JSON.stringify(url.href)};`], { type: 'text/javascript' })), how);
}

/** Runs jobs in a worker. Listening to songs gets its own, so a long one never holds up a blend. */
function lane() {
  let worker: Worker | null = null, last = 0;
  const waiting = new Map<number, { ok(v: any): void; no(e: Error): void }>();
  const start = () => {
    worker = begin();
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
