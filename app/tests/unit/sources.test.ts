import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CAPABILITIES, planTransition } from '../../shared/transition.ts';
import { LocalSource } from '../../src/sources/local.ts';
import { challenge, resolveSpotify, SpotifyAuth, SpotifySource } from '../../src/sources/spotify.ts';
import { Trouble, VolumeFader } from '../../src/sources/source.ts';
import { volumeIsFixed, YouTubeSource } from '../../src/sources/youtube.ts';
import { DEFAULT_SETTINGS } from '../../shared/room.ts';
import { analysis, track } from './fixtures.ts';

const box = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
beforeEach(() => {
  vi.stubGlobal('sessionStorage', box());
  vi.stubGlobal('navigator', { userAgent: 'test', maxTouchPoints: 0 });
  vi.stubGlobal('location', { origin: 'http://127.0.0.1:5173', assign: vi.fn() });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const id = (c: string) => c.repeat(22);
const reply = (body: unknown, status = 200, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers });
const row = (c: string, o = {}) => ({ type: 'track', id: id(c), name: `Song ${c}`, artists: [{ name: 'A' }, { name: 'B' }], duration_ms: 200500, album: { images: [{ url: 'https://i.scdn.co/image/big', width: 640 }, { url: 'https://i.scdn.co/image/mid', width: 300 }, { url: 'https://i.scdn.co/image/small', width: 64 }] }, ...o });
const signedIn = (until = Date.now() + 1e6) => sessionStorage.setItem('jukebox:spotify', JSON.stringify({ access: 'old', refresh: 'r1', until }));

describe('capabilities', () => {
  it('says the same thing everywhere', () => {
    const auth = new SpotifyAuth('c');
    expect(new LocalSource({} as any).capabilities).toEqual({ analyze: true, blend: true, fade: true, prime: true });
    expect(new SpotifySource(auth).capabilities).toEqual({ analyze: false, blend: false, fade: true, prime: false });
    expect(new YouTubeSource({} as any).capabilities).toEqual({ analyze: false, blend: false, fade: true, prime: false });
  });
  it('only ever beat-matches two local files', () => {
    const with_ = (s: any) => track(s, s, { analysis: analysis() });
    for (const a of ['local', 'spotify', 'youtube']) for (const b of ['local', 'spotify', 'youtube'])
      expect(planTransition(with_(a), with_(b), DEFAULT_SETTINGS).mode, `${a} to ${b}`).toBe(a === 'local' && b === 'local' ? 'beatmatch' : 'fade');
  });
  it('knows that phones from Apple keep volume to themselves', () => {
    expect(volumeIsFixed('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0)', 5)).toBe(true);
    expect(volumeIsFixed('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 5)).toBe(true);
    expect(volumeIsFixed('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 0)).toBe(false);
    const look = () => ({ ...CAPABILITIES.youtube, fade: false });
    expect(planTransition(track('a', 'youtube'), track('b', 'youtube'), DEFAULT_SETTINGS, look).mode).toBe('cut');
  });
});

describe('rules the streaming services set', () => {
  // Read the code itself, so nobody can add one of these by accident.
  const code = (dir: string): string => readdirSync(dir, { withFileTypes: true }).map((e) => (e.isDirectory() ? code(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? readFileSync(join(dir, e.name), 'utf8') : '')).join('\n');
  const all = ['src', 'server', 'shared'].map((d) => code(join(import.meta.dirname, '../..', d))).join('\n');
  it('never asks Spotify for audio features or analysis', () => { expect(all).not.toMatch(/audio-(features|analysis)/); });
  it('never taps a media element or a tab for its sound', () => { expect(all).not.toMatch(/createMediaElementSource|MediaElementAudioSource|captureStream|getDisplayMedia|MediaRecorder/); });
  it('never downloads from YouTube', () => { expect(all).not.toMatch(/yt-?dlp|youtube-dl|ytdl|googlevideo/i); });
  it('keeps Spotify tokens out of anything that outlives the tab', () => { expect(readFileSync(join(import.meta.dirname, '../../src/sources/spotify.ts'), 'utf8')).not.toMatch(/localStorage|document\.cookie|indexedDB/); });
});

describe('Spotify sign-in', () => {
  it('makes the challenge the way the standard says', async () => {
    expect(await challenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
  it('refuses an answer it did not ask for', async () => {
    const auth = new SpotifyAuth('client');
    await auth.begin('/r/x');
    const url = new URL((location.assign as any).mock.calls[0][0]);
    expect(url.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:5173/callback');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    await expect(auth.finish(new URLSearchParams({ code: 'c', state: 'someone else' }))).rejects.toThrow('expired');
    expect(auth.signedIn).toBe(false);
  });
  it('trades the code for tokens without any secret', async () => {
    const get = vi.fn(async (_u: any, _i?: any) => reply({ access_token: 'a', refresh_token: 'r', expires_in: 3600 })), auth = new SpotifyAuth('client', get);
    await auth.begin('/r/x');
    const state = new URL((location.assign as any).mock.calls[0][0]).searchParams.get('state')!;
    expect(await auth.finish(new URLSearchParams({ code: 'c', state }))).toBe('/r/x');
    const body = get.mock.calls[0]![1].body as URLSearchParams;
    expect(body.get('code_verifier')).toMatch(/^[\w-]{64}$/);
    expect(body.has('client_secret')).toBe(false);
    expect(auth.signedIn).toBe(true);
  });
  it('refreshes once for many callers, then signs out when that stops working', async () => {
    signedIn(0);
    let tokens = 0;
    const get = vi.fn(async (u: any) => { if (String(u).includes('/api/token')) { tokens++; return reply({ access_token: 'new', refresh_token: 'r2', expires_in: 3600 }); } return reply({ ok: 1 }); });
    const auth = new SpotifyAuth('c', get as any);
    await Promise.all([auth.call('/me'), auth.call('/me'), auth.call('/me')]);
    expect(tokens).toBe(1);
    const dead = new SpotifyAuth('c', (async () => reply({}, 401)) as any);
    await expect(dead.call('/me')).rejects.toMatchObject({ kind: 'signed-out' });
    expect(dead.signedIn).toBe(false);
  });
  it('tells a free account what the matter is', async () => {
    signedIn();
    await expect(new SpotifyAuth('c', (async () => reply({ error: { reason: 'PREMIUM_REQUIRED' } }, 403)) as any).call('/x')).rejects.toMatchObject({ kind: 'premium' });
  });
});

describe('Spotify links', () => {
  it('reads playlists page by page, in the new shape and the old one', async () => {
    const call = vi.fn(async (p: string) => p.startsWith('/playlists') ? { items: [{ item: row('a') }, { item: null }, { item: row('b', { is_local: true }) }, { item: { ...row('e'), type: 'episode' } }], next: 'https://api.spotify.com/v1/playlists/x/items?offset=50' }
      : { items: [{ track: row('c') }, { track: row('d', { is_playable: false }) }], next: null });
    const got = await resolveSpotify({ call } as any, { kind: 'playlist', id: id('p') });
    expect(got.map((t) => t.title)).toEqual(['Song a', 'Song c']);
    expect(got[0]).toEqual({ key: `spotify:${id('a')}`, source: 'spotify', title: 'Song a', artist: 'A, B', art: 'https://i.scdn.co/image/mid', duration: 200.5, link: `https://open.spotify.com/track/${id('a')}` });
    expect(got[0]!.analysis).toBeUndefined();
  });
  it('never follows a page link to another site', async () => {
    const call = vi.fn(async (_: string) => ({ items: [{ item: row('a') }], next: 'https://evil.example/items' }));
    await resolveSpotify({ call } as any, { kind: 'playlist', id: id('p') });
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe('Spotify playing', () => {
  const setup = async () => {
    signedIn();
    const on: Record<string, (v?: any) => void> = {}, volumes: number[] = [];
    vi.stubGlobal('window', { Spotify: { Player: class { addListener(n: string, f: any) { on[n] = f; } connect() { queueMicrotask(() => on.ready!({ device_id: 'dev' })); } async setVolume(v: number) { volumes.push(v); } async pause() {} async activateElement() {} disconnect() {} } } });
    vi.stubGlobal('document', { createElement: () => { const s: any = {}; queueMicrotask(() => s.onload()); return s; }, head: { append() {} } });
    const calls: string[] = [], src = new SpotifySource(new SpotifyAuth('c', (async (u: any, i: any) => { calls.push(`${i.method ?? 'GET'} ${u} ${i.body ?? ''}`); return reply(null, 204); }) as any));
    return { src, on, volumes, calls };
  };
  const t = track(id('a'), 'spotify');
  it('plays on its own device, and notices the end', async () => {
    const { src, on, calls } = await setup(), ended = vi.fn();
    src.events = { ended, trouble() {} };
    await src.play(t, { fadeIn: 0 });
    expect(calls).toEqual([`PUT https://api.spotify.com/v1/me/player/play?device_id=dev {"uris":["spotify:track:${id('a')}"]}`]);
    // The state before the song starts looks just like the one after it ends.
    on.player_state_changed!({ position: 0, duration: 1000, paused: true });
    expect(ended).not.toHaveBeenCalled();
    on.player_state_changed!({ position: 500, duration: 1000, paused: false });
    on.player_state_changed!({ position: 700, duration: 1000, paused: true });
    expect(ended).not.toHaveBeenCalled();
    on.player_state_changed!({ position: 0, duration: 1000, paused: true });
    on.player_state_changed!({ position: 0, duration: 1000, paused: true });
    expect(ended).toHaveBeenCalledTimes(1);
  });
  it('fades with the volume setting alone', async () => {
    const { src, volumes } = await setup();
    await src.play(t, { fadeIn: 0 });
    vi.useFakeTimers();
    const done = src.fadeOut(1);
    await vi.advanceTimersByTimeAsync(1100); await done;
    expect(volumes.at(-1)).toBeLessThan(0.001);
    expect(volumes.length).toBeGreaterThan(6);
    for (let i = 1; i < volumes.length; i++) expect(volumes[i]!).toBeLessThanOrEqual(volumes[i - 1]!);
  });
  it('reports an account without Premium', async () => {
    const { src, on } = await setup();
    await src.connect(); on.account_error!();
    expect(src.value.status).toBe('premium');
  });
});

it('a slow volume setting still lands on the last value', async () => {
  vi.useFakeTimers();
  const seen: number[] = [], f = new VolumeFader(async (v) => { await new Promise((r) => setTimeout(r, 250)); seen.push(v); });
  f.set(0.8); const done = f.to(0, 1);
  await vi.advanceTimersByTimeAsync(2000); await done;
  expect(seen.at(-1)).toBe(0);
  expect(seen.length).toBeLessThan(8);
  expect(new Trouble('premium').kind).toBe('premium');
});
