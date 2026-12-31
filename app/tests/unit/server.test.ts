import { createHash, generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createRooms } from '../../server/app.ts';
import { verifySignIn } from '../../server/auth.ts';
import { headersFor } from '../../server/headers.ts';
import { parseDuration, resolveYouTube } from '../../server/resolve.ts';
import { sha256js } from '../../shared/sha256.ts';

let server: Server, base: string, data: string, app: ReturnType<typeof createRooms>;
beforeAll(async () => {
  data = mkdtempSync(join(tmpdir(), 'jukebox-'));
  app = createRooms({ data });
  server = createServer((q, s) => void app.http(q, s, () => s.writeHead(404).end()));
  app.attach(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { await app.close(); server.close(); rmSync(data, { recursive: true, force: true }); });

const create = async () => (await fetch(`http://${base}/api/rooms`, { method: 'POST', body: '{"name":"Test"}' })).json() as Promise<{ id: string; host: string }>;
async function join_(join: object, headers = {}) {
  const ws = new WebSocket(`ws://${base}/ws`, { headers }), inbox: any[] = [];
  let n = 0;
  ws.on('message', (d) => inbox.push(JSON.parse(String(d))));
  await new Promise((ok, no) => { ws.on('open', ok); ws.on('error', no); });
  ws.send(JSON.stringify({ join }));
  const until = async (f: (m: any) => boolean) => { for (let i = 0; i < 200; i++) { const m = inbox.find(f); if (m) return m; await new Promise((r) => setTimeout(r, 10)); } throw new Error('timed out'); };
  return { ws, inbox, until, ask: (intent: object) => { const id = ++n; ws.send(JSON.stringify({ id, intent })); return until((m) => m.m === 'ack' && m.id === id); } };
}

describe('over the wire', () => {
  it('relays a guest file to the host player only, then deletes it', async () => {
    const r = await create();
    const host = await join_({ room: r.id, name: 'H', host: r.host }), guest = await join_({ room: r.id, name: 'G' }), other = await join_({ room: r.id, name: 'O' });
    const [ht, gt, ot] = (await Promise.all([host, guest, other].map((c) => c.until((m) => m.m === 'hello')))).map((m) => m.token);
    const file = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(5000, 7)]), sha = createHash('sha256').update(file).digest('hex');
    expect(sha256js(file)).toBe(sha);
    await guest.ask({ t: 'addTracks', tracks: [{ key: `local:${sha}`, title: 'Mine', artist: '', duration: 100 }] });
    const id = (await host.until((m) => m.op?.t === 'add')).op.items[0].id, url = `http://${base}/api/rooms/${r.id}/files/${id}`;
    const as = (t: string, o: RequestInit = {}) => fetch(url, { ...o, headers: { Authorization: `Bearer ${t}` } });
    expect((await as(ot, { method: 'PUT', body: file })).status).toBe(403);
    expect((await as('nope')).status).toBe(401);
    expect((await as(gt, { method: 'PUT', body: file })).status).toBe(200);
    await host.until((m) => m.m === 'file' && m.id === id);
    expect((await as(gt)).status).toBe(403);
    expect(Buffer.from(await (await as(ht)).arrayBuffer()).equals(file)).toBe(true);
    await host.ask({ t: 'received', id });
    await new Promise((r2) => setTimeout(r2, 50));
    expect(existsSync(join(data, 'uploads', r.id, id))).toBe(false);
    for (const c of [host, guest, other]) c.ws.close();
  });
  it('rejects files that are not audio or not what was announced', async () => {
    const r = await create(), g = await join_({ room: r.id, name: 'G' }), { token } = await g.until((m) => m.m === 'hello');
    for (const [body, sha] of [[Buffer.from('<html>hello there</html>'), ''], [Buffer.from('ID3 something else'), 'f'.repeat(64)]] as const) {
      const key = sha || createHash('sha256').update(body).digest('hex');
      await g.ask({ t: 'addTracks', tracks: [{ key: `local:${key}`, title: 'x' }] });
      const item = (await g.until((m) => m.op?.t === 'add' && m.op.items[0].track.key === `local:${key}`)).op.items[0];
      expect((await fetch(`http://${base}/api/rooms/${r.id}/files/${item.id}`, { method: 'PUT', body, headers: { Authorization: `Bearer ${token}` } })).status).toBe(422);
      await g.until((m) => m.op?.t === 'remove' && m.op.ids[0] === item.id);
    }
    g.ws.close();
  });
  it('refuses other websites and unknown rooms', async () => {
    await expect(join_({ room: 'x' }, { Origin: 'https://evil.com' })).rejects.toThrow('403');
    expect((await fetch(`http://${base}/api/rooms`, { method: 'POST', headers: { Origin: 'https://evil.com' } })).status).toBe(403);
    const c = await join_({ room: 'aaaaaaaaaaaa' });
    expect((await c.until((m) => m.m === 'bye')).reason).toMatch('closed');
    expect((await fetch(`http://${base}/api/rooms/..%2f..%2fetc`)).status).toBe(404);
  });
});

describe('YouTube lookups', () => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  it('reads metadata, drops videos that cannot be embedded, and never puts the key in a URL', async () => {
    const seen: string[] = [];
    const get = (async (u: string, o: RequestInit) => {
      seen.push(u); expect((o.headers as any)['X-Goog-Api-Key']).toBe('KEY');
      return u.includes('playlistItems') ? reply({ items: ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'].map((v) => ({ contentDetails: { videoId: v } })) })
        : reply({ items: [{ id: 'ccccccccccc', snippet: { title: 'C', channelTitle: 'Cee - Topic' }, contentDetails: { duration: 'PT3M20S' }, status: { embeddable: true } }, { id: 'aaaaaaaaaaa', snippet: { title: 'A' }, contentDetails: { duration: 'PT1H' }, status: { embeddable: true } }, { id: 'bbbbbbbbbbb', status: { embeddable: false } }] });
    }) as typeof fetch;
    const t = await resolveYouTube({ source: 'youtube', kind: 'playlist', id: 'PL1234567890' }, 'KEY', 200, get);
    expect(t.map((x) => [x.title, x.artist, x.duration])).toEqual([['A', '', 3600], ['C', 'Cee', 200]]);
    expect(seen.join()).not.toContain('KEY');
  });
  it('explains what went wrong', async () => {
    const pl = { source: 'youtube', kind: 'playlist', id: 'PL1234567890' } as const;
    await expect(resolveYouTube(pl, '', 10)).rejects.toThrow('private or empty');
    await expect(resolveYouTube(pl, 'k', 10, async () => reply({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403))).rejects.toThrow('used up');
    await expect(resolveYouTube(pl, 'k', 10, async () => reply({}, 404))).rejects.toThrow('private');
    expect((await resolveYouTube({ source: 'youtube', kind: 'video', id: 'aaaaaaaaaaa' }, '', 1, async () => reply({ title: 'T', author_name: 'N' })))[0]).toMatchObject({ title: 'T', artist: 'N', duration: 0 });
  });
  it('looks up a playlist without a key, keeping its order and dropping what cannot be embedded', async () => {
    const pl = { source: 'youtube', kind: 'playlist', id: 'PL1234567890' } as const, ids = 'abcdefgh'.split('').map((c) => c.repeat(11));
    const get = (async (u: string) => { const v = /v%3D(\w{11})/.exec(u)![1]!; await new Promise((r) => setTimeout(r, Math.random() * 5)); return v[0] === 'c' ? reply('Unauthorized', 401) : reply({ title: v[0], author_name: 'N' }); }) as typeof fetch;
    expect((await resolveYouTube(pl, '', 200, get, ids)).map((t) => t.title).join('')).toBe('abdefgh');
    expect(await resolveYouTube(pl, '', 2, get, ids)).toHaveLength(2);
    await expect(resolveYouTube(pl, '', 200, async () => reply('', 401), ids)).rejects.toThrow('played outside YouTube');
    let asked = 0;
    await expect(resolveYouTube(pl, '', 200, async () => { asked++; throw new TypeError('blocked'); }, [...ids, ...ids, ...ids])).rejects.toThrow("Couldn't reach YouTube");
    expect(asked).toBeLessThan(16);
  });
  it('parses durations', () => expect(['PT4M5S', 'PT1H2S', 'P1DT1S', 'PT0S', 'x'].map(parseDuration)).toEqual([245, 3602, 86401, 0, 0]));
});

it('accepts only sign-in tokens issued for this app', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }), get = async () => publicKey as any;
  const sign = (aud: string, iss = 'https://accounts.google.com', exp = '5m') => new SignJWT({ email: 'x@example.com' }).setProtectedHeader({ alg: 'RS256' }).setSubject('42').setAudience(aud).setIssuer(iss).setIssuedAt().setExpirationTime(exp).sign(privateKey);
  expect(await verifySignIn(await sign('app'), 'app', get)).toBe('google:42');
  expect(await verifySignIn(await sign('other'), 'app', get)).toBeNull();
  expect(await verifySignIn(await sign('app', 'https://evil.com'), 'app', get)).toBeNull();
  expect(await verifySignIn(await sign('app', undefined, '-5m'), 'app', get)).toBeNull();
});

it('never allows unsafe-eval, in the page or the worker', () => {
  expect(headersFor('/index.html')['Content-Security-Policy']).not.toContain('unsafe-eval');
  const worker = headersFor('/assets/analysis.worker-abc.js')['Content-Security-Policy'];
  expect(worker).toContain("'wasm-unsafe-eval'");
  expect(worker).not.toContain("'unsafe-eval'");
});
