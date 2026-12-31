import type { ServerMessage } from '../../shared/protocol.ts';
import { resolveYouTube } from '../../server/resolve.ts';
import { Refusal, Room, type Connection } from '../../server/room.ts';
import type { Reply, Socket } from './net.ts';

/**
 * The room server, inside the browser. Only in the review copy, where there is no server to run it.
 * One tab holds the room and the others in the same browser reach it over a BroadcastChannel, so a
 * second tab can be a guest. A lock makes sure there's only ever one holder.
 */
const wire = new BroadcastChannel('jukebox-review'), me = crypto.randomUUID();
const rooms = new Map<string, Room>(), files = new Map<string, Blob>();
const slot = (id: string) => `jukebox:review:${id}`;
const deps = { signInAvailable: false, resolveYouTube: (l: any, max: number, read?: string[]) => resolveYouTube(l, '', max, (...a) => fetch(...a), read), dropUpload: (r: string, i: string) => { files.delete(`${r}/${i}`); } };
/** Shown inside another page, this one can be cut off from every other site. One small question to YouTube settles it. */
const walled = async () => self !== top && navigator.onLine && !await fetch('https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DM7lc1UVf-VE', { signal: AbortSignal.timeout(6000) }).then(() => true, () => false);
const save = (r: Room) => { try { localStorage.setItem(slot(r.state.id), JSON.stringify(r.save())); } catch { /* full or private */ } };

type Answer = { status: number; body?: unknown; blob?: Blob };
type Ask = { path: string; method: string; token: string; body?: string | Blob };
type Note = { to?: string; from: string } & (
  | { k: 'ask'; room: string; n: string; ask: Ask } | { k: 'answer'; n: string; answer: Answer }
  | { k: 'open'; room: string; c: string } | { k: 'up' | 'down'; c: string; data: string } | { k: 'shut'; c: string } | { k: 'gone'; room: string });
const post = (n: Note) => wire.postMessage(n);

/** Takes the lock on a room if nobody has it. Held until the tab closes. */
const hold = (id: string) => new Promise<boolean>((ok) => { void navigator.locks.request(`jukebox-${id}`, { ifAvailable: true }, (l) => { ok(!!l); return l ? new Promise(() => {}) : undefined; }); });
const taking = new Map<string, Promise<Room | null>>();
/** The room if this tab holds it, or can. Null means another tab does, or it doesn't exist. */
function own(id: string): Promise<Room | null> {
  if (rooms.has(id)) return Promise.resolve(rooms.get(id)!);
  const saved = localStorage.getItem(slot(id));
  if (!saved) return Promise.resolve(null);
  if (!taking.has(id)) taking.set(id, hold(id).then((mine) => { if (!mine) return null; const r = new Room('', deps, JSON.parse(localStorage.getItem(slot(id)) ?? saved)); rooms.set(id, r); return r; }).finally(() => taking.delete(id)));
  return taking.get(id)!;
}

function answer(r: Room, a: Ask): Answer {
  const file = /\/files\/([\w-]+)$/.exec(a.path)?.[1], id = r.state.id;
  if (!file) return { status: 200, body: { name: r.state.name, requireSignIn: false } };
  const who = r.memberByToken(a.token), item = r.state.items[file] ?? (r.state.now?.id === file ? r.state.now : undefined);
  if (!who || !item) return { status: 404, body: { error: 'That track is no longer in the queue.' } };
  if (a.method === 'PUT') { if (item.by !== who.id || !(a.body instanceof Blob)) return { status: 403, body: { error: 'That is not your track.' } }; files.set(`${id}/${file}`, a.body); r.fileReady(file); return { status: 200, body: { ok: true } }; }
  const blob = who.role === 'host' ? files.get(`${id}/${file}`) : undefined;
  return blob ? { status: 200, blob } : { status: 404, body: { error: 'That file has not arrived yet.' } };
}

const asked = new Map<string, (a: Answer) => void>(), far = new Map<string, Socket>(), near = new Map<string, { hear(d: string): void; drop(): void }>();
const reply = (a: Answer): Reply => ({ ok: a.status < 300, status: a.status, json: async () => a.body, blob: async () => a.blob! });

export async function api(path: string, init: RequestInit): Promise<Reply> {
  if (path === '/api/config') return reply({ status: 200, body: { shareBase: location.origin, reachable: false, youtubeKey: false, spotifyClientId: '', googleClientId: '', preview: true, walled: await walled() } });
  if (path === '/api/rooms') {
    const r = new Room(String(JSON.parse(String(init.body ?? '{}')).name ?? ''), deps);
    rooms.set(r.state.id, r); save(r); await hold(r.state.id);
    return reply({ status: 201, body: { id: r.state.id, host: r.hostToken } });
  }
  const id = path.split('/')[3] ?? '', ask: Ask = { path, method: init.method ?? 'GET', token: String((init.headers as Record<string, string> | undefined)?.Authorization ?? '').replace(/^Bearer /, ''), ...(init.body ? { body: init.body as Blob } : {}) };
  const r = await own(id);
  if (r) return reply(answer(r, ask));
  if (!localStorage.getItem(slot(id))) return reply({ status: 404, body: { error: 'That room has closed, or the link is wrong.' } });
  const n = crypto.randomUUID();
  return reply(await new Promise<Answer>((ok) => { asked.set(n, ok); post({ k: 'ask', room: id, n, ask, from: me }); setTimeout(() => ok({ status: 503, body: { error: 'The other tab did not answer.' } }), 4000); }).finally(() => asked.delete(n)));
}

/** One person's line into a room this tab holds. */
function serve(r: Room, down: (d: string) => void, shut: () => void) {
  let conn: Connection | null = null;
  const send = (m: ServerMessage) => down(JSON.stringify(m));
  return {
    hear(d: string) {
      const msg = JSON.parse(d);
      if (!conn) {
        try { conn = r.join({ name: msg.join.name ?? '', token: msg.join.token, host: msg.join.host }, { send, close: shut }); save(r); } catch (e) { send({ m: 'bye', reason: e instanceof Refusal ? e.message : 'Could not join.' }); shut(); }
        return;
      }
      r.handle(conn, msg.intent).then((note) => { send({ m: 'ack', id: msg.id, ok: true, note }); if (msg.intent.t !== 'progress') save(r); }, (e) => { if (!(e instanceof Refusal)) console.error(e); send({ m: 'ack', id: msg.id, ok: false, note: e instanceof Refusal ? e.message : 'Something went wrong. Try again.' }); });
    },
    drop() { if (conn) { r.leave(conn); conn = null; save(r); } },
  };
}

export function connect(s: Socket): Socket {
  let line: { hear(d: string): void; drop(): void } | null = null, shut = false;
  const c = crypto.randomUUID();
  const end = () => { if (shut) return; shut = true; line?.drop(); if (far.delete(c)) post({ k: 'shut', c, from: me }); queueMicrotask(() => s.onclose?.()); };
  // The room's name is in the first message, so that decides which way this line goes.
  const first = async (d: string) => {
    const id = JSON.parse(d).join.room, r = await own(id);
    if (shut) return;
    if (r) { line = serve(r, (x) => queueMicrotask(() => { if (!shut) s.onmessage?.({ data: x }); }), end); line.hear(d); return; }
    far.set(c, { ...s, onmessage: (e) => s.onmessage?.(e), onclose: () => { far.delete(c); end(); } } as Socket);
    post({ k: 'open', room: id, c, from: me }); post({ k: 'up', c, data: d, from: me });
  };
  let begun = false;
  setTimeout(() => { if (!shut) s.onopen?.(); }, 0);
  return { onopen: null, onmessage: null, onclose: null, send(d) { if (!begun) { begun = true; void first(d); } else if (line) line.hear(d); else post({ k: 'up', c, data: d, from: me }); }, close: end };
}

wire.onmessage = (e: MessageEvent<Note>) => {
  const n = e.data;
  if (n.to && n.to !== me) return;
  if (n.k === 'ask') { const r = rooms.get(n.room); if (r) post({ k: 'answer', n: n.n, answer: answer(r, n.ask), from: me, to: n.from }); }
  else if (n.k === 'answer') asked.get(n.n)?.(n.answer);
  else if (n.k === 'open') { const r = rooms.get(n.room); if (r) near.set(n.c, serve(r, (data) => post({ k: 'down', c: n.c, data, from: me, to: n.from }), () => { post({ k: 'shut', c: n.c, from: me, to: n.from }); near.delete(n.c); })); }
  else if (n.k === 'up') near.get(n.c)?.hear(n.data);
  else if (n.k === 'down') far.get(n.c)?.onmessage?.({ data: n.data });
  else if (n.k === 'shut') { near.get(n.c)?.drop(); near.delete(n.c); far.get(n.c)?.onclose?.(); }
  else if (n.k === 'gone') for (const s of [...far.values()]) s.onclose?.();
};
addEventListener('pagehide', () => { for (const id of rooms.keys()) post({ k: 'gone', room: id, from: me }); for (const c of far.keys()) post({ k: 'shut', c, from: me }); });
