/** A tiny key-value store on IndexedDB. Songs, folder permissions and what the app heard in each song stay on this device. */
type Store = 'folders' | 'files' | 'analysis' | 'guests';
const STORES: Store[] = ['folders', 'files', 'analysis', 'guests'];

let opening: Promise<IDBDatabase> | null = null;
const open = () => (opening ??= new Promise((ok, no) => {
  const r = indexedDB.open('jukebox-dtp', 1);
  r.onupgradeneeded = () => { for (const s of STORES) r.result.createObjectStore(s); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { opening = null; no(r.error); };
}));

async function run<T>(store: Store, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((ok, no) => { const r = f(db.transaction(store, mode).objectStore(store)); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
}

/** Private windows can refuse storage. The app works without it, it just forgets. */
const soft = <T>(p: Promise<T>, otherwise: T) => p.catch(() => otherwise);

export const db = {
  get: <T>(store: Store, key: string) => soft(run<T | undefined>(store, 'readonly', (s) => s.get(key)), undefined),
  all: <T>(store: Store) => soft(run<T[]>(store, 'readonly', (s) => s.getAll()), []),
  put: (store: Store, key: string, value: unknown) => soft(run(store, 'readwrite', (s) => s.put(value, key)).then(() => true), false),
  drop: (store: Store, key: string) => soft(run(store, 'readwrite', (s) => s.delete(key)), undefined),
};
