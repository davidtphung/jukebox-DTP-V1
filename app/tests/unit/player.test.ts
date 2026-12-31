import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Intent } from '../../shared/protocol.ts';
import { apply, emptyRoom, type Op } from '../../shared/room.ts';
import { CAPABILITIES } from '../../shared/transition.ts';
import type { RoomState, SourceId, Track } from '../../shared/types.ts';
import { Player } from '../../src/player/player.ts';
import { Trouble, type Source } from '../../src/sources/source.ts';
import { analysis, item } from './fixtures.ts';

/** A source with a clock instead of a loudspeaker. */
class Fake implements Source {
  capabilities; events = { ended() {}, trouble(_: Trouble) {} };
  log: string[] = []; at = 0; since = 0; on = false; length = 100; broken: Trouble | null = null;
  readonly id: SourceId;
  constructor(id: SourceId) { this.id = id; this.capabilities = CAPABILITIES[id]; }
  async list() { return []; }
  async prepare(t: Track) { this.log.push(`prepare ${t.title}`); }
  async play(t: Track, o: { fadeIn: number }) { if (this.broken) throw this.broken; this.log.push(`play ${t.title}${o.fadeIn ? ' softly' : ''}`); this.at = 0; this.since = Date.now(); this.on = true; }
  pause() { this.at = this.head.position; this.on = false; this.log.push('pause'); }
  resume() { this.since = Date.now(); this.on = true; this.log.push('resume'); }
  seek(s: number) { this.at = s; this.since = Date.now(); }
  volume() {}
  async fadeOut(s: number) { this.log.push(`fade ${s}`); await new Promise((r) => setTimeout(r, s * 1000)); }
  stop() { if (this.on) this.log.push('stop'); this.on = false; }
  get head() { return { position: this.at + (this.on ? (Date.now() - this.since) / 1000 : 0), duration: this.length, playing: this.on }; }
}

let state: RoomState, sources: Record<SourceId, Fake>, player: Player, asked: Intent[], blends: string[], takes: boolean, blender: any;
const emit = (op: Op) => { state = apply(state, op, state.seq + 1); };
const song = (id: string, source: SourceId, by = 'ana', extra = {}) => { const i = item(id, by); return { ...i, track: { ...i.track, title: id, source, key: `${source}:${id}`, duration: 100, ...extra } }; };
const add = (...items: ReturnType<typeof song>[]) => emit({ t: 'add', items: items.map((i, n) => ({ ...i, order: n + 1 + Object.keys(state.items).length })) });

beforeEach(() => {
  vi.useFakeTimers();
  state = emptyRoom('r', 'R'); asked = []; blends = []; takes = true;
  sources = { local: new Fake('local'), spotify: new Fake('spotify'), youtube: new Fake('youtube') };
  blender = { onSwitched() {}, blending: false, cancelBlend: () => blends.push('cancel'), blendInto: async (_: Track, to: Track, t: any) => { blends.push(`${t.mode} ${to.title}`); return takes; } };
  player = new Player({
    sources, blender, room: () => state,
    ask: async (i) => {
      asked.push(i);
      if (i.t === 'advance') { if ((state.now?.id ?? null) !== i.from) throw new Error('moved'); emit({ t: 'play', id: i.to }); }
      if (i.t === 'prepare') emit({ t: 'next', id: i.id });
    },
  });
  player.run();
});
afterEach(() => { player.halt(); vi.useRealTimers(); });
const wait = (s: number) => vi.advanceTimersByTimeAsync(s * 1000);

describe('one after another', () => {
  it('fades Spotify all the way out before YouTube starts, and never overlaps them', async () => {
    add(song('one', 'spotify'), song('two', 'youtube'));
    player.play(); await wait(1);
    expect(sources.spotify.log).toEqual(['play one']);
    await wait(95.5);
    expect(sources.youtube.log).toEqual(['prepare two']);
    await wait(2);
    expect(sources.spotify.log).toEqual(['play one', expect.stringMatching(/^fade 2\./)]);
    expect(sources.youtube.log).toEqual(['prepare two']);
    await wait(2);
    expect(sources.spotify.log.at(-1)).toBe('stop');
    expect(sources.youtube.log).toEqual(['prepare two', 'play two softly']);
    expect(blends).toEqual([]);
    expect(state.now?.track.title).toBe('two');
  });
  it('stops quietly when the queue runs out', async () => {
    add(song('one', 'local'));
    player.play(); await wait(1);
    sources.local.events.ended(); await wait(1);
    expect(state.now).toBeNull(); expect(player.value.status).toBe('idle');
  });
});

describe('blending', () => {
  const beat = { analysis: analysis({}) };
  it('lines up a beat-matched blend ahead of time, and lets the mixer make the change', async () => {
    add(song('one', 'local', 'ana', beat), song('two', 'local', 'ana', beat));
    sources.local.length = state.items.one!.track.duration;
    player.play(); await wait(99);
    expect(blends).toEqual(['beatmatch two']);
    expect(player.value.transition?.mode).toBe('beatmatch');
    expect(state.next).toBe('two');
    blender.onSwitched('local:two'); await wait(1);
    expect(state.now?.track.title).toBe('two');
    expect(sources.local.log.filter((l) => l.startsWith('play'))).toEqual(['play one']);
  });
  it('drops the plan when the host moves something else to the front', async () => {
    add(song('one', 'local', 'ana', beat), song('two', 'local', 'ana', beat), song('three', 'local', 'ben', beat));
    player.play(); await wait(98);
    const first = blends[0]!.split(' ')[1];
    const other = first === 'two' ? 'three' : 'two';
    emit({ t: 'pin', id: other, pin: -1 }); emit({ t: 'next', id: null }); await wait(1);
    expect(blends[1]).toBe('cancel');
    expect(blends[2]).toContain(other);
  });
  it('falls back to a short crossfade when it is too late for the beat', async () => {
    takes = false;
    add(song('one', 'local', 'ana', beat), song('two', 'local', 'ana', beat));
    player.play(); await wait(99);
    expect(blends).toEqual(['beatmatch two', 'fade two']);
    expect(player.value.transition?.mode).toBe('fade');
  });
});

describe('trouble', () => {
  it('moves past a song that cannot play', async () => {
    sources.youtube.broken = new Trouble('youtube-blocked');
    add(song('one', 'youtube'), song('two', 'local'));
    player.play(); await wait(1);
    expect(player.value.trouble?.kind).toBe('youtube-blocked');
    await wait(7);
    expect(state.now?.track.title).toBe('two');
    expect(asked.find((i) => i.t === 'advance' && i.reason === 'error')).toBeTruthy();
  });
  it('keeps a song that cannot play while nothing else is waiting, so it can be tried again', async () => {
    sources.youtube.broken = new Trouble('youtube-blocked');
    add(song('one', 'youtube'));
    player.play(); await wait(30);
    expect([state.now?.track.title, player.value.status]).toEqual(['one', 'trouble']);
    sources.youtube.broken = null; player.retry(); await wait(10);
    expect([state.now?.track.title, player.value.status]).toEqual(['one', 'playing']);
    sources.youtube.broken = new Trouble('youtube-blocked'); player.retry(); await wait(10);
    add(song('two', 'local')); await wait(2);
    expect([state.now?.track.title, player.value.status]).toEqual(['two', 'playing']);
  });
  it('waits for a person when only a person can fix it', async () => {
    sources.local.broken = new Trouble('permission');
    add(song('one', 'local'), song('two', 'local'));
    player.play(); await wait(60);
    expect(state.now?.track.title).toBe('one');
    sources.local.broken = null; player.retry(); await wait(1);
    expect(player.value.status).toBe('playing');
  });
});

it('pauses, resumes and skips', async () => {
  add(song('one', 'local'), song('two', 'spotify'));
  player.play(); await wait(5); player.pause(); await wait(60);
  expect(player.head.position).toBeCloseTo(5, 0);
  player.toggle(); await wait(1); void player.skip(); await wait(2);
  expect(state.now?.track.title).toBe('two');
  expect(asked.find((i) => i.t === 'advance' && i.reason === 'skipped')).toBeTruthy();
});
