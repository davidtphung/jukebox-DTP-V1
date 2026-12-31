import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '../shared/protocol.ts';
import { verifySignIn } from './auth.ts';
import { env, publicConfig } from './env.ts';
import { Bucket } from './limits.ts';
import { resolveYouTube } from './resolve.ts';
import { Refusal, Room, type Connection } from './room.ts';
import { TelemetryLog } from './telemetry.ts';
import { Uploads } from './uploads.ts';

const DAY = 86_400_000;
const ROOM_ID = /^[\w-]{12}$/;

export interface AppOptions { data?: string; googleClientId?: string; youtubeKey?: string; fetch?: typeof fetch }

/** The room service. Attaches to any Node http server, so dev and production run the same code. */
export function createRooms(opts: AppOptions = {}) {
  const data = opts.data ?? env.data, googleId = opts.googleClientId ?? env.googleClientId, key = opts.youtubeKey ?? env.youtubeKey;
  const rooms = new Map<string, Room>(), saves = new Map<string, NodeJS.Timeout>();
  const uploads = new Uploads(data), telemetry = new TelemetryLog(data);
  const creates = new Bucket(5, 60), joins = new Bucket(20, 60), puts = new Bucket(20, 60);
  const folder = join(data, 'rooms');

  const deps = {
    resolveYouTube: (link: any, max: number, read?: string[]) => resolveYouTube(link, key, max, opts.fetch, read),
    signInAvailable: !!googleId,
    log: (d: any) => void telemetry.write(d).catch((e) => console.error('telemetry:', e.message)),
    dropUpload: (room: string, item: string) => void uploads.drop(room, item),
  };

  const save = (room: Room) => {
    const id = room.state.id;
    if (saves.has(id)) return;
    saves.set(id, setTimeout(async () => {
      saves.delete(id);
      try {
        await mkdir(folder, { recursive: true });
        const p = join(folder, `${id}.json`);
        await writeFile(`${p}.tmp`, JSON.stringify(room.save()), { mode: 0o600 });
        await rename(`${p}.tmp`, p);
      } catch (e) { console.error('save:', (e as Error).message); }
    }, 500));
  };

  const loading = new Map<string, Promise<Room | null>>();
  const find = (id: string): Promise<Room | null> => {
    if (!ROOM_ID.test(id)) return Promise.resolve(null);
    if (rooms.has(id)) return Promise.resolve(rooms.get(id)!);
    // Two people opening a sleeping room at once must end up in the same one.
    if (!loading.has(id)) loading.set(id, readFile(join(folder, `${id}.json`), 'utf8').then((t) => {
      const room = new Room('', deps, JSON.parse(t));
      rooms.set(id, room);
      return room;
    }).catch(() => null).finally(() => loading.delete(id)));
    return loading.get(id)!;
  };

  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(JSON.stringify(body));
  };
  const address = (req: IncomingMessage) => req.socket.remoteAddress ?? '';

  /** Same-origin check. Browsers always send Origin on writes and on WebSocket handshakes. */
  const foreign = (req: IncomingMessage) => {
    const o = req.headers.origin;
    if (!o) return false;
    if (env.publicUrl && o === new URL(env.publicUrl).origin) return false;
    try { return new URL(o).host !== req.headers.host; } catch { return true; }
  };

  async function http(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (!path.startsWith('/api/')) return next();
    try {
      if (req.method !== 'GET' && foreign(req)) return json(res, 403, { error: 'Cross-site request refused.' });
      if (path === '/api/config') return json(res, 200, { ...publicConfig(), youtubeKey: !!key, googleClientId: googleId });
      if (path === '/api/rooms' && req.method === 'POST') {
        if (!creates.take(address(req))) return json(res, 429, { error: 'Too many new rooms. Wait a minute.' });
        let body = '';
        for await (const c of req) { body += c; if (body.length > 2000) return json(res, 413, { error: 'Too large.' }); }
        let name = '';
        try { name = String(JSON.parse(body || '{}').name ?? ''); } catch { return json(res, 400, { error: 'Bad request.' }); }
        const room = new Room(name, deps);
        rooms.set(room.state.id, room);
        save(room);
        return json(res, 201, { id: room.state.id, host: room.hostToken });
      }
      const m = /^\/api\/rooms\/([\w-]{12})(?:\/files\/([\w-]{4,32}))?$/.exec(path);
      const room = m && await find(m[1]!);
      if (!m || !room) return json(res, 404, { error: 'That room has closed, or the link is wrong.' });
      if (!m[2]) return req.method === 'GET' ? json(res, 200, { name: room.state.name, requireSignIn: room.state.settings.requireSignIn }) : json(res, 405, { error: 'Not allowed.' });

      const me = room.memberByToken((req.headers.authorization ?? '').replace(/^Bearer /, ''));
      if (!me) return json(res, 401, { error: 'You are not in this room.' });
      const item = room.state.items[m[2]] ?? (room.state.now?.id === m[2] ? room.state.now : undefined);
      if (!item || !item.track.key.startsWith('local:')) return json(res, 404, { error: 'That track is no longer in the queue.' });
      if (req.method === 'PUT') {
        if (item.by !== me.id || !item.upload) return json(res, 403, { error: 'That is not your track.' });
        if (!puts.take(me.id)) return json(res, 429, { error: 'Too many uploads at once. Wait a minute.' });
        const error = await uploads.receive(req, m[1]!, m[2], item.track.key.slice(6));
        if (error) { room.withdraw(item.id); return json(res, 422, { error }); }
        room.fileReady(item.id);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'GET') {
        // Only the host's player gets the audio. Other guests can see the queue, never the files.
        if (me.role !== 'host') return json(res, 403, { error: 'Only the host’s player can fetch files.' });
        if (!uploads.has(m[1]!, m[2])) return json(res, 404, { error: 'That file has not arrived yet.' });
        return await uploads.send(res, m[1]!, m[2]);
      }
      return json(res, 405, { error: 'Not allowed.' });
    } catch (e) {
      console.error('http:', (e as Error).message);
      if (!res.headersSent) json(res, 500, { error: 'Something went wrong on the server.' });
    }
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

  function socket(ws: WebSocket, req: IncomingMessage) {
    let conn: Connection | null = null, room: Room | null = null, alive = true;
    const send = (m: ServerMessage) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };
    const close = () => ws.close();
    const greet = setTimeout(close, 10_000);
    const beat = setInterval(() => { if (!alive) return ws.terminate(); alive = false; ws.ping(); }, 20_000);
    ws.on('pong', () => { alive = true; });
    ws.on('error', () => {});
    ws.on('close', () => { clearTimeout(greet); clearInterval(beat); if (conn && room) { room.leave(conn); save(room); } });
    let busy: Promise<unknown> = Promise.resolve();
    ws.on('message', (raw) => {
      let msg: any;
      try { msg = JSON.parse(String(raw)); } catch { return close(); }
      if (!conn) {
        // The first message must be a join. Tokens travel here rather than in the URL, so they stay out of logs.
        busy = busy.then(async () => {
          if (conn) return;
          room = await find(String(msg?.join?.room ?? ''));
          if (!room) { send({ m: 'bye', reason: 'That room has closed, or the link is wrong.' }); return close(); }
          if (!joins.take(address(req))) { send({ m: 'bye', reason: 'Too many tries. Wait a minute.' }); return close(); }
          const j = msg.join, str = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 4000) : undefined);
          const account = str(j.idToken) ? await verifySignIn(j.idToken, googleId) : null;
          if (ws.readyState !== ws.OPEN) return;
          try {
            conn = room.join({ name: str(j.name) ?? '', token: str(j.token), host: str(j.host), account }, { send, close });
            clearTimeout(greet);
            save(room);
          } catch (e) {
            send({ m: 'bye', reason: e instanceof Refusal ? e.message : 'Could not join.' });
            close();
          }
        });
        return;
      }
      const { id, intent } = msg as ClientMessage, r = room!, c = conn;
      if (typeof id !== 'number' || !intent || typeof intent !== 'object') return;
      r.handle(c, intent).then(
        (note) => { send({ m: 'ack', id, ok: true, note }); if (intent.t !== 'progress') save(r); },
        (e) => {
          if (!(e instanceof Refusal)) console.error('intent:', e);
          send({ m: 'ack', id, ok: false, note: e instanceof Refusal ? e.message : 'Something went wrong. Try again.' });
        });
    });
  }

  async function sweep() {
    const now = Date.now();
    for (const [id, room] of rooms) {
      room.prune();
      if (!room.conns.size && now - room.touched > DAY) { rooms.delete(id); await uploads.dropRoom(id); }
    }
    for (const f of await readdir(folder).catch(() => [])) {
      const id = f.replace(/\.json$/, '');
      const t = await stat(join(folder, f)).catch(() => null);
      if (t && !rooms.has(id) && now - t.mtimeMs > 14 * DAY) { await rm(join(folder, f), { force: true }); await uploads.dropRoom(id); }
    }
  }
  const sweeper = setInterval(() => void sweep().catch(() => {}), 3_600_000);
  sweeper.unref();

  return {
    http, rooms,
    attach(server: Pick<Server, 'on'>) {
      server.on('upgrade', (req: IncomingMessage, sock: any, head: Buffer) => {
        if (new URL(req.url ?? '/', 'http://x').pathname !== '/ws') return;
        if (foreign(req)) { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
        wss.handleUpgrade(req, sock, head, (ws) => socket(ws, req));
      });
    },
    async close() {
      clearInterval(sweeper);
      for (const c of wss.clients) c.terminate();
      wss.close();
      for (const t of saves.values()) clearTimeout(t);
    },
  };
}
