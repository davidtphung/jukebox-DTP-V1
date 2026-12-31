import '../root.ts';

/** The two ways to reach a room: the server, or the copy of it inside the browser in a review build. */
export const REVIEW = import.meta.env?.MODE === 'review';

export interface Socket { onopen: (() => void) | null; onmessage: ((e: { data: string }) => void) | null; onclose: (() => void) | null; send(d: string): void; close(): void }
export interface Reply { ok: boolean; status: number; json(): Promise<any>; blob(): Promise<Blob> }

export const asGuest = typeof sessionStorage !== 'undefined' && (() => {
  if (new URLSearchParams(globalThis.location?.search ?? '').has('guest')) sessionStorage.setItem('jukebox:guest', '1');
  return sessionStorage.getItem('jukebox:guest') === '1';
})();

export async function api(path: string, init: RequestInit = {}): Promise<Reply> { return REVIEW ? (await import('./inpage.ts')).api(path, init) : fetch(path, init); }

export function connect(): Socket {
  if (!REVIEW) return new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`) as unknown as Socket;
  const s: Socket & { real?: Socket; shut?: boolean } = { onopen: null, onmessage: null, onclose: null, send(d) { s.real?.send(d); }, close() { s.shut = true; s.real?.close(); } };
  void import('./inpage.ts').then((m) => { if (!s.shut) s.real = m.connect(s); });
  return s;
}
