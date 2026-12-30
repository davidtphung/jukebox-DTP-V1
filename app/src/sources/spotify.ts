import { CAPABILITIES } from '../../shared/transition.ts';
import type { Track } from '../../shared/types.ts';
import { Store } from '../store.ts';
import { loadScript, Trouble, VolumeFader, type Source, type SourceEvents } from './source.ts';

const ACCOUNTS = 'https://accounts.spotify.com', API = 'https://api.spotify.com/v1';
const SCOPES = 'streaming user-read-email user-read-private user-modify-playback-state user-read-playback-state playlist-read-private playlist-read-collaborative';
const VERIFIER = 'jukebox:spotify:verifier', TOKENS = 'jukebox:spotify';

interface Tokens { access: string; refresh: string; until: number }
type Fetch = typeof fetch;

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const verifier = () => b64(crypto.getRandomValues(new Uint8Array(48)));
export async function challenge(v: string) { return b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)))); }

/** Sign-in with PKCE. No secret anywhere, and tokens last only as long as this tab. */
export class SpotifyAuth {
  private clientId: string;
  private get: Fetch;
  private refreshing: Promise<string> | null = null;
  constructor(clientId: string, get: Fetch = (...a) => fetch(...a)) { this.clientId = clientId; this.get = get; }

  get signedIn() { return !!this.tokens; }
  private get tokens(): Tokens | null { try { return JSON.parse(sessionStorage.getItem(TOKENS) ?? 'null'); } catch { return null; } }
  private keep(d: any, before?: Tokens) {
    const t: Tokens = { access: d.access_token, refresh: d.refresh_token ?? before?.refresh ?? '', until: Date.now() + (d.expires_in - 60) * 1000 };
    sessionStorage.setItem(TOKENS, JSON.stringify(t));
    return t.access;
  }
  forget() { sessionStorage.removeItem(TOKENS); }

  redirect = () => `${location.origin}/callback`;
  async begin(back: string) {
    const v = verifier(), state = verifier();
    sessionStorage.setItem(VERIFIER, JSON.stringify({ v, state, back }));
    location.assign(`${ACCOUNTS}/authorize?${new URLSearchParams({ client_id: this.clientId, response_type: 'code', redirect_uri: this.redirect(), scope: SCOPES, state, code_challenge_method: 'S256', code_challenge: await challenge(v) })}`);
  }
  /** Finishes sign-in on /callback. Returns the page to go back to. */
  async finish(query: URLSearchParams): Promise<string> {
    const saved = JSON.parse(sessionStorage.getItem(VERIFIER) ?? 'null') as { v: string; state: string; back: string } | null;
    sessionStorage.removeItem(VERIFIER);
    if (!saved || query.get('state') !== saved.state) throw new Error('That sign-in link has expired. Try again from the room.');
    if (query.has('code')) this.keep(await this.token({ grant_type: 'authorization_code', code: query.get('code')!, redirect_uri: this.redirect(), code_verifier: saved.v }));
    return saved.back;
  }
  private async token(body: Record<string, string>) {
    const r = await this.get(`${ACCOUNTS}/api/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: this.clientId, ...body }) }).catch(() => { throw new Trouble('offline'); });
    if (!r.ok) { this.forget(); throw new Trouble('signed-out'); }
    return r.json();
  }
  async access(force = false): Promise<string> {
    const t = this.tokens;
    if (!t) throw new Trouble('not-connected');
    if (!force && Date.now() < t.until) return t.access;
    // A refresh token works once, so two callers have to share the answer.
    this.refreshing ??= this.token({ grant_type: 'refresh_token', refresh_token: t.refresh }).then((d) => this.keep(d, t)).finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  async call(path: string, init: RequestInit = {}): Promise<any> {
    for (let n = 0; ; n++) {
      const r = await this.get(path.startsWith('https:') ? path : API + path, { ...init, headers: { Authorization: `Bearer ${await this.access(n === 1)}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) } }).catch((e) => { throw e instanceof Trouble ? e : new Trouble('offline'); });
      if (r.ok) { const text = await r.text(); return text ? JSON.parse(text) : null; }
      if (r.status === 401 && n === 0) continue;
      if (r.status === 401) { this.forget(); throw new Trouble('signed-out'); }
      if (r.status === 429 && n < 3) { await new Promise((ok) => setTimeout(ok, Math.min(10, Number(r.headers.get('Retry-After')) || 1) * 1000)); continue; }
      const reason = JSON.parse(await r.text().catch(() => '') || '{}')?.error?.reason;
      if (r.status === 403 && reason === 'PREMIUM_REQUIRED') throw new Trouble('premium');
      if (r.status === 404) throw new Trouble('unplayable', "Spotify has nothing at that link that this account can open. Playlists made by Spotify itself aren't available to small apps.");
      throw new Trouble('unplayable', `Spotify said no (${r.status}).`);
    }
  }
}

export function toTrack(t: any): Track | null {
  if (!t || t.type !== 'track' || t.is_local || t.is_playable === false || !/^[A-Za-z0-9]{22}$/.test(t.id)) return null;
  const images: { url: string; width: number }[] = t.album?.images ?? [];
  return {
    key: `spotify:${t.id}`, source: 'spotify', title: t.name, artist: (t.artists ?? []).map((a: any) => a.name).join(', '),
    art: [...images].sort((a, b) => a.width - b.width).find((i) => i.width >= 300)?.url ?? images[0]?.url ?? '', duration: (t.duration_ms ?? 0) / 1000, link: `https://open.spotify.com/track/${t.id}`,
  };
}

export async function resolveSpotify(auth: Pick<SpotifyAuth, 'call'>, link: { kind: 'track' | 'playlist'; id: string }, max = 200): Promise<Track[]> {
  if (link.kind === 'track') return [toTrack(await auth.call(`/tracks/${link.id}`))].filter((t) => !!t);
  const out: Track[] = [];
  // Playlist contents moved from /tracks to /items in 2026, and each row's song from `track` to `item`.
  let next: string | null = `/playlists/${link.id}/items?limit=50`;
  while (next && out.length < max) {
    const page: any = await auth.call(next);
    for (const row of page.items ?? []) { const t = toTrack(row.item ?? row.track); if (t) out.push(t); }
    next = page.next && String(page.next).startsWith(API) ? page.next : null;
  }
  return out.slice(0, max);
}

export interface SpotifyView { status: 'off' | 'connecting' | 'ready' | 'premium' | 'signed-out' | 'unsupported' }

/**
 * Spotify's own player. Its sound is protected and never passes through the app's mixer: the app only
 * starts songs, stops them and turns the volume, one song after another.
 */
export class SpotifySource extends Store<SpotifyView> implements Source {
  readonly id = 'spotify' as const;
  readonly capabilities = CAPABILITIES.spotify;
  readonly auth: SpotifyAuth;
  events: SourceEvents = { ended() {}, trouble() {} };
  private player: any = null;
  private device = '';
  private connecting: Promise<void> | null = null;
  private state: { position: number; duration: number; paused: boolean; at: number } | null = null;
  private on = '';
  private began = false;
  private fader = new VolumeFader((v) => this.player?.setVolume(Math.max(0.0001, v)));

  constructor(auth: SpotifyAuth) { super({ status: 'off' }); this.auth = auth; }

  list(input: unknown) { return resolveSpotify(this.auth, input as { kind: 'track' | 'playlist'; id: string }); }

  /** Starts Spotify's player in this tab. */
  connect(): Promise<void> {
    if (!this.auth.signedIn) return Promise.reject(new Trouble('not-connected'));
    this.connecting ??= this.open().catch((e) => { this.connecting = null; throw e; });
    return this.connecting;
  }
  private async open() {
    this.set({ status: 'connecting' });
    const w = window as any;
    const up = w.Spotify ? Promise.resolve() : new Promise<void>((ok) => { w.onSpotifyWebPlaybackSDKReady = ok; });
    await loadScript('https://sdk.scdn.co/spotify-player.js');
    await up;
    await new Promise<void>((ok, no) => {
      const fail = (status: SpotifyView['status'], kind: ConstructorParameters<typeof Trouble>[0]) => () => { this.set({ status }); const t = new Trouble(kind); no(t); if (this.on) this.events.trouble(t); };
      const p = new w.Spotify.Player({ name: 'Jukebox DTP', volume: 0.8, getOAuthToken: (cb: (t: string) => void) => { this.auth.access().then(cb, fail('signed-out', 'signed-out')); } });
      this.player = p;
      p.addListener('ready', ({ device_id }: { device_id: string }) => { this.device = device_id; this.set({ status: 'ready' }); ok(); });
      p.addListener('not_ready', () => { this.device = ''; this.set({ status: 'connecting' }); });
      p.addListener('initialization_error', fail('unsupported', 'unplayable'));
      p.addListener('authentication_error', fail('signed-out', 'signed-out'));
      p.addListener('account_error', fail('premium', 'premium'));
      p.addListener('playback_error', () => { if (this.on) this.events.trouble(new Trouble('unplayable')); });
      p.addListener('player_state_changed', (s: any) => this.changed(s));
      p.connect();
    });
  }
  /** Ends this tab's use of Spotify. */
  disconnect() { this.player?.disconnect(); this.player = null; this.connecting = null; this.device = ''; this.auth.forget(); this.set({ status: 'off' }); }

  private changed(s: any) {
    if (!s) return;
    this.state = { position: s.position / 1000, duration: s.duration / 1000, paused: s.paused, at: performance.now() };
    if (!this.on) return;
    if (!s.paused && s.position > 0) this.began = true;
    // Spotify has no "ended" event. A song that had started and is now paused at zero has finished.
    if (this.began && s.paused && s.position === 0) { this.on = ''; this.began = false; this.events.ended(); }
  }

  async prepare() { await this.connect(); }

  async play(track: Track, { fadeIn }: { fadeIn: number }) {
    await this.connect();
    await this.player.activateElement?.();
    this.fader.jump(fadeIn ? 0 : 1);
    this.on = track.key; this.began = false; this.state = null;
    await this.auth.call(`/me/player/play?device_id=${encodeURIComponent(this.device)}`, { method: 'PUT', body: JSON.stringify({ uris: [`spotify:track:${track.key.slice(8)}`] }) });
    if (fadeIn) void this.fader.to(1, fadeIn);
  }
  pause() { void this.player?.pause(); }
  resume() { void this.player?.resume(); }
  seek(s: number) { void this.player?.seek(s * 1000); }
  volume(v: number) { this.fader.set(v); }
  fadeOut(seconds: number) { return this.fader.to(0, seconds, (x) => 1 - (1 - x) ** 1.6); }
  stop() { if (this.on) { this.on = ''; this.began = false; void this.player?.pause(); } }
  get head() {
    const s = this.state;
    if (!s) return { position: 0, duration: 0, playing: false };
    return { position: Math.min(s.duration, s.position + (s.paused ? 0 : (performance.now() - s.at) / 1000)), duration: s.duration, playing: !s.paused };
  }
}
