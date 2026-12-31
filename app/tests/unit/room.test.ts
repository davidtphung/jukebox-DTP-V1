import { beforeEach, describe, expect, it } from 'vitest';
import { EXPLORE, Room, type Connection, type RoomDeps } from '../../server/room.ts';
import type { Decision } from '../../server/telemetry.ts';
import type { Intent, ServerMessage } from '../../shared/protocol.ts';
import { apply } from '../../shared/room.ts';
import { queueOf } from '../../shared/sequencer.ts';
import type { RoomState, Track } from '../../shared/types.ts';
import { analysis } from './fixtures.ts';

const vid = (n: number) => `video${String(n).padStart(6, '0')}`;
const yt = (n: number): Track => ({ key: `youtube:${vid(n)}`, source: 'youtube', title: `V${n}`, artist: '', art: '', duration: 200, link: '' });
const loc = (n: number, o = {}): Track => ({ key: `local:${n.toString(16).padStart(64, '0')}`, source: 'local', title: `L${n}`, artist: '', art: '', duration: 180, link: '', ...o });

let clock = 0, logs: Decision[] = [], dropped: string[] = [], dice: number[] = [];
const deps = (): RoomDeps => ({
  resolveYouTube: async (l) => (l.kind === 'video' ? [yt(Number(l.id.slice(5)))] : [1, 2, 3, 4, 5, 6, 7].map(yt)),
  signInAvailable: true, log: (d) => logs.push(d), dropUpload: (_, i) => dropped.push(i), now: () => clock, random: () => dice.shift() ?? 0.99,
});
/** A client that keeps its own copy of the room by applying ops, like the real one. */
class Client {
  inbox: ServerMessage[] = []; state!: RoomState; conn!: Connection; token = ''; closed = false; room: Room;
  constructor(room: Room, o: { name?: string; host?: boolean; token?: string; account?: string } = {}) {
    this.room = room;
    this.conn = room.join({ name: o.name ?? 'Guest', token: o.token, host: o.host ? room.hostToken : undefined, account: o.account ?? null }, {
      send: (m) => {
        this.inbox.push(m);
        if (m.m === 'hello') { this.state = m.state; this.token = m.token; }
        if (m.m === 'op') { expect(m.seq).toBe(this.state.seq + 1); this.state = apply(this.state, m.op, m.seq); }
      }, close: () => { this.closed = true; },
    });
  }
  get id() { return this.conn.member; }
  do(i: Intent) { return this.room.handle(this.conn, i); }
  link(n: number) { return this.do({ t: 'addLink', url: `https://youtu.be/${vid(n)}` }); }
  got(m: string) { return this.inbox.filter((x) => x.m === m); }
}
let room: Room, host: Client, ana: Client, ben: Client;
beforeEach(() => {
  clock = 1e6; logs = []; dropped = []; dice = [];
  room = new Room('Party', deps());
  host = new Client(room, { name: 'Hana', host: true }); ana = new Client(room, { name: 'Ana' }); ben = new Client(room, { name: 'Ben' });
});
const titles = () => queueOf(room.state).map((i) => i.track.title);
const start = async () => { const q = queueOf(room.state)[0]!; await host.do({ t: 'advance', from: room.state.now?.id ?? null, to: q.id, reason: 'ended' }); return q; };

describe('ordering', () => {
  it('leaves every client with the same state, whoever clicks first', async () => {
    await Promise.all([ana.link(1), ben.link(2), ana.link(3), host.link(4), ben.link(5)]);
    await Promise.allSettled([ana.do({ t: 'remove', id: queueOf(room.state)[0]!.id }), host.do({ t: 'playNext', id: queueOf(room.state)[2]!.id })]);
    for (const c of [host, ana, ben]) expect(c.state).toEqual(room.state);
  });
  it('takes turns between people', async () => {
    for (const n of [1, 2, 3]) await ana.link(n);
    await ben.link(4);
    expect(titles()).toEqual(['V1', 'V4', 'V2', 'V3']);
  });
});

describe('moving your own tracks', () => {
  it("swaps two of your own, and never touches anyone else's turn", async () => {
    await ana.link(1); await ben.link(2); await ana.link(3); await ben.link(4);
    const order = () => queueOf(host.state).map((i) => i.track.title);
    const before = queueOf(host.state).map((i) => i.by), v3 = Object.values(host.state.items).find((i) => i.track.title === 'V3')!;
    await ana.do({ t: 'move', id: v3.id, by: -1 });
    expect(order().filter((t) => t === 'V1' || t === 'V3')).toEqual(['V3', 'V1']);
    expect(queueOf(host.state).map((i) => i.by)).toEqual(before);
    await expect(ana.do({ t: 'move', id: v3.id, by: -1 })).rejects.toThrow('already your first');
    await expect(ben.do({ t: 'move', id: v3.id, by: 1 })).rejects.toThrow('your own');
  });
});

describe('adding', () => {
  it('refuses duplicates, including the track playing now', async () => {
    await ana.link(1);
    await expect(ben.link(1)).rejects.toThrow('already in the queue');
    await start();
    await expect(ben.link(1)).rejects.toThrow('already in the queue');
  });
  it('holds guests, but not the host, to the add limit', async () => {
    const pl: Intent = { t: 'addLink', url: 'https://www.youtube.com/playlist?list=PL1234567890' };
    expect(await ana.do(pl)).toBe('2 left out because of the per-person limit.');
    await expect(ana.link(9)).rejects.toThrow('limit');
    await host.do({ t: 'settings', patch: { addLimit: 1 } });
    expect(await host.do(pl)).toBe('5 already in the queue.');
  });
  it('adds a playlist the browser read, and accounts for every video in it', async () => {
    const seen: string[][] = [];
    const r = new Room('P', { ...deps(), resolveYouTube: async (_, max, read = []) => { seen.push(read); return read.slice(0, max).filter((v) => v !== vid(3)).map((v) => yt(Number(v.slice(5)))); } });
    const h = new Client(r, { host: true }), g = new Client(r, { name: 'G' }), url = 'https://www.youtube.com/playlist?list=PL1234567890';
    await h.do({ t: 'settings', patch: { addLimit: 3 } });
    await h.do({ t: 'addLink', url, ids: [vid(1)] });
    expect(await g.do({ t: 'addLink', url, ids: [vid(1), vid(2), vid(3), vid(3), 'https://evil', vid(4), vid(5), vid(6)] })).toBe("1 already in the queue. 2 left out because of the per-person limit. 1 left out because YouTube won't play it here.");
    expect(seen[1]).toEqual([vid(2), vid(3), vid(4)]);
    expect(Object.values(r.state.items).filter((i) => i.by === g.id).map((i) => i.track.title)).toEqual(['V2', 'V4']);
    await expect(h.do({ t: 'addLink', url, ids: [vid(1), vid(2)] })).rejects.toThrow('already in the queue');
  });
  it('rate limits and refuses unsafe links', async () => {
    await expect(ana.do({ t: 'addLink', url: 'https://evil.com/x' })).rejects.toThrow('Only YouTube and Spotify');
    await host.do({ t: 'settings', patch: { addLimit: 50 } });
    for (let i = 0; i < 10; i++) await ana.link(i);
    await expect(ana.link(11)).rejects.toThrow('Wait a minute');
    clock += 60_000;
    await expect(ana.link(11)).resolves.toBeUndefined();
  });
  it('waits for approval when the host asks for it', async () => {
    await host.do({ t: 'settings', patch: { approval: true } });
    expect(await ana.link(1)).toMatch('approval');
    expect(titles()).toEqual([]);
    await expect(ana.do({ t: 'approve', id: Object.keys(room.state.items)[0]! })).rejects.toThrow('Only the host');
    await host.do({ t: 'approve', id: Object.keys(room.state.items)[0]! });
    expect(titles()).toEqual(['V1']);
  });
  it('rebuilds local tracks from known fields only', async () => {
    await ana.do({ t: 'addTracks', tracks: [{ ...loc(1), art: 'https://evil.com/pixel.gif', link: 'javascript:alert(1)', title: 'a\u202Eb\u0000' } as Track] });
    const t = queueOf(room.state)[0]!;
    expect(t.track).toMatchObject({ art: '', link: '', title: 'ab' });
    expect(t.upload).toBe(true);
    await expect(ana.do({ t: 'addTracks', tracks: [{ ...loc(2), key: 'local:../../etc' }] })).rejects.toThrow('could not be read');
  });
  it('asks the host device to resolve Spotify, and only when it is connected', async () => {
    const url = 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC';
    await expect(ana.do({ t: 'addLink', url })).rejects.toThrow("hasn't connected Spotify");
    await host.do({ t: 'spotify', ready: true });
    const p = ana.do({ t: 'addLink', url });
    const ask = host.got('resolve')[0] as Extract<ServerMessage, { m: 'resolve' }>;
    await expect(ben.do({ t: 'resolved', request: ask.request, tracks: [] })).rejects.toThrow('Another device');
    await host.do({ t: 'resolved', request: ask.request, tracks: [{ key: 'spotify:4uLU6hMCjMI75M1A2tKUQC', source: 'spotify', title: 'S', artist: 'X', art: 'https://i.scdn.co/image/ab67', duration: 200, link: '' }] });
    await p;
    expect(queueOf(room.state)[0]).toMatchObject({ by: ana.id, track: { source: 'spotify', art: 'https://i.scdn.co/image/ab67' } });
  });
});

describe('moderation', () => {
  it('lets people remove only their own tracks, and undo it', async () => {
    await ana.link(1);
    const id = queueOf(room.state)[0]!.id;
    await expect(ben.do({ t: 'remove', id })).rejects.toThrow('your own');
    await ana.do({ t: 'remove', id });
    expect(titles()).toEqual([]);
    await ana.do({ t: 'restore', id });
    expect(titles()).toEqual(['V1']);
  });
  it('holds a track after three different people report it', async () => {
    await ana.link(1);
    const id = queueOf(room.state)[0]!.id;
    const c = new Client(room), d = new Client(room);
    await ben.do({ t: 'report', id }); await ben.do({ t: 'report', id }); await c.do({ t: 'report', id });
    expect(titles()).toEqual(['V1']);
    await d.do({ t: 'report', id });
    expect(titles()).toEqual([]);
    await host.do({ t: 'approve', id });
    expect(titles()).toEqual(['V1']);
  });
  it('blocks a person, their tracks and their way back in', async () => {
    const eve = new Client(room, { name: 'Eve', account: 'google:1' });
    await eve.link(1);
    await expect(ana.do({ t: 'block', member: eve.id })).rejects.toThrow('Only the host');
    await host.do({ t: 'block', member: eve.id });
    expect(eve.closed).toBe(true); expect(titles()).toEqual([]);
    await expect(eve.link(2)).rejects.toThrow('no longer');
    expect(() => new Client(room, { token: eve.token })).toThrow('removed you');
    expect(() => new Client(room, { account: 'google:1' })).toThrow('removed you');
  });
  it('can require sign-in', async () => {
    await host.do({ t: 'settings', patch: { requireSignIn: true } });
    expect(() => new Client(room)).toThrow('SIGN_IN');
    expect(new Client(room, { account: 'google:2' }).state.members).toBeDefined();
  });
  it('refuses a wrong host token and settings that make no sense', async () => {
    expect(() => room.join({ name: 'x', host: 'nope' }, { send() {}, close() {} })).toThrow('host link');
    for (const patch of [{ addLimit: 0 }, { mode: 'x' }, { nope: 1 }, { skipShare: 5 }]) await expect(host.do({ t: 'settings', patch: patch as any })).rejects.toThrow();
    await expect(ana.do({ t: 'settings', patch: { approval: true } })).rejects.toThrow('Only the host');
  });
});

describe('playing', () => {
  it('needs a majority of guests to skip, and only one word from the host', async () => {
    await ana.link(1); await ben.link(2); await start();
    await ana.do({ t: 'voteSkip' }); expect(host.got('skip')).toHaveLength(0);
    await ana.do({ t: 'voteSkip' }); await ben.do({ t: 'voteSkip' }); expect(host.got('skip')).toHaveLength(0);
    await ana.do({ t: 'voteSkip' }); expect(host.got('skip')).toHaveLength(1);
    await host.do({ t: 'voteSkip' }); expect(host.got('skip')).toHaveLength(2);
  });
  it('recounts votes when someone leaves', async () => {
    await ana.link(1); await start(); await ana.do({ t: 'voteSkip' });
    room.leave(ben.conn);
    expect(host.got('skip')).toHaveLength(1);
  });
  it('lets only one device play, and ignores a repeated advance', async () => {
    await ana.link(1); await ana.link(2);
    const q = await start();
    await expect(host.do({ t: 'advance', from: null, to: q.id, reason: 'ended' })).rejects.toThrow('Already moved on');
    await expect(ana.do({ t: 'advance', from: q.id, to: null, reason: 'ended' })).rejects.toThrow('Another device');
    const second = new Client(room, { host: true, token: host.token });
    expect(second.id).toBe(host.id);
    await expect(second.do({ t: 'prepare', id: null })).rejects.toThrow('Another device');
    await second.do({ t: 'claimPlayer' });
    await expect(host.do({ t: 'prepare', id: null })).rejects.toThrow('Another device');
  });
  it('keeps a prepared track next, unless the host overrides it', async () => {
    await ana.link(1); await ana.link(2); await start();
    await host.do({ t: 'prepare', id: queueOf(room.state)[0]!.id });
    await ben.link(3);
    expect(titles()).toEqual(['V2', 'V3']);
    await host.do({ t: 'playNext', id: queueOf(room.state)[1]!.id });
    expect(titles()).toEqual(['V3', 'V2']);
    expect(room.state.next).toBeNull();
  });
  it('survives a restart', async () => {
    await ana.link(1); await start();
    const again = new Room('', deps(), JSON.parse(JSON.stringify(room.save())));
    expect(again.state.now?.track.title).toBe('V1');
    expect(new Client(again, { token: ana.token }).id).toBe(ana.id);
  });
});

describe('telemetry', () => {
  const play = async (o = {}) => { await host.do({ t: 'settings', patch: { telemetry: true, mode: 'flow', ...o } }); };
  const add = (n: number, bpm: number) => ana.do({ t: 'addTracks', tracks: [loc(n, { analysis: analysis({ bpm }) })] });
  it('is off until the host turns it on', async () => { await add(1, 120); await start(); await add(2, 120); await start(); expect(logs).toEqual([]); });
  it('logs scores, odds and outcomes, and nothing that names anyone or anything', async () => {
    await play(); await add(1, 120); await add(2, 121); await add(3, 150); await start();
    await start();
    await ben.do({ t: 'thumb', up: 1 });
    clock += 1000;
    await host.do({ t: 'progress', position: 12, duration: 180, playing: true });
    await host.do({ t: 'advance', from: room.state.now!.id, to: null, reason: 'skipped' });
    expect(logs).toHaveLength(2);
    expect(logs[1]).toMatchObject({ next: { chosen: 0, propensity: 1 - EXPLORE + EXPLORE / 2 }, outcome: { completion: 0.067, earlySkip: true, thumbs: 1 } });
    const text = JSON.stringify(logs);
    for (const secret of ['Ana', 'Ben', 'L1', 'L2', ana.id, 'local:', room.state.id]) expect(text).not.toContain(secret);
  });
  it('sometimes tries another track, and records how unlikely that was', async () => {
    await play(); await add(1, 120); await add(2, 121); await add(3, 150);
    dice = [0.99, 0.01, 0.9];                       // fade: no trial; next: trial, second choice
    await start();
    expect(titles()[0]).toBe('L3');
    await start(); await host.do({ t: 'advance', from: room.state.now!.id, to: null, reason: 'ended' });
    expect(logs[1]!.next).toMatchObject({ chosen: 1, propensity: EXPLORE / 2 });
  });
  it('logs no choice when the options changed after the dice were rolled', async () => {
    await play(); await add(1, 120); await add(2, 121); await add(3, 150); await start(); await add(4, 122);
    await start(); await host.do({ t: 'advance', from: room.state.now!.id, to: null, reason: 'ended' });
    expect(logs[1]!.next).toBeNull();
  });
});
