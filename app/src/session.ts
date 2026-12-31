import { parseLink } from '../shared/links.ts';
import type { Config } from '../shared/protocol.ts';
import { queueOf } from '../shared/sequencer.ts';
import { planTransition } from '../shared/transition.ts';
import type { QueueItem, Track } from '../shared/types.ts';
import { Library } from './library/library.ts';
import { Player } from './player/player.ts';
import { api, REVIEW } from './room/net.ts';
import { RoomClient, type Pass } from './room/client.ts';
import { LocalSource } from './sources/local.ts';
import { Trouble } from './sources/source.ts';
import { SpotifyAuth, SpotifySource } from './sources/spotify.ts';
import { readPlaylist, YouTubeSource } from './sources/youtube.ts';
import { Store } from './store.ts';

/** One per page: files stay open when you move from the start page into a room. */
export const library = new Library();

let asked: Promise<Config> | null = null;
export const config = () => (asked ??= api('/api/config').then((r) => r.json()).catch(() => { asked = null; return { shareBase: location.origin, reachable: true, youtubeKey: false, spotifyClientId: '', googleClientId: '' }; }));

/** Some pages that show this one keep every other site out, and no retry helps with that. */
export const WALLED = "This test page isn't allowed to open YouTube or Spotify. Your own files and the demo songs work here.";

export interface Upload { id: string; key: string; title: string; done: number; error: string }
export interface Work {
  /** Songs this device is listening to for tempo and key. */
  heard: number; toHear: number;
  uploads: Upload[];
}

const volume = { read: () => { const v = Number(localStorage.getItem('jukebox:volume') ?? NaN); return v >= 0 && v <= 1 ? v : 0.8; }, write: (v: number) => localStorage.setItem('jukebox:volume', String(v)) };

/** Everything one open room needs: the connection, and on the host's device the players too. */
export class Session {
  readonly client: RoomClient;
  readonly work = new Store<Work>({ heard: 0, toHear: 0, uploads: [] });
  readonly local: LocalSource;
  readonly spotify: SpotifySource;
  readonly youtube: YouTubeSource;
  readonly player: Player;
  private stage: { el: HTMLElement | null; waiting: ((e: HTMLElement) => void)[] } = { el: null, waiting: [] };
  private hearing = false;
  private unheard = new Set<string>();
  private fetching = new Set<string>();
  private sending = new Map<string, XMLHttpRequest>();
  private off: (() => void)[] = [];

  constructor(id: string, pass: Pass, spotifyClientId: string) {
    this.client = new RoomClient(id, pass);
    this.local = new LocalSource(library);
    this.spotify = new SpotifySource(new SpotifyAuth(spotifyClientId));
    this.youtube = new YouTubeSource({ get: () => this.stage.el ? Promise.resolve(this.stage.el) : new Promise((r) => this.stage.waiting.push(r)) });
    this.player = new Player({
      sources: { local: this.local, spotify: this.spotify, youtube: this.youtube }, blender: this.local,
      room: () => this.client.value.state, ask: (i) => this.client.ask(i),
      onLeave: (t) => { if (t.source === 'local') void library.forgetGuest(t.key); },
    }, volume.read());
    this.client.onMessage = (m) => {
      if (m.m === 'skip') void this.player.skip();
      if (m.m === 'file') void this.fetchFile(m.id);
      if (m.m === 'resolve') void this.resolve(m);
      if (m.m === 'player' || m.m === 'hello') this.role();
    };
    this.off.push(this.client.subscribe(() => this.look()), this.spotify.subscribe(() => this.tellSpotify()));
    this.client.open();
  }

  end() { this.off.forEach((f) => f()); this.player.halt(); this.client.close(); for (const x of this.sending.values()) x.abort(); }

  setStage = (el: HTMLElement | null) => { this.stage.el = el; if (el) for (const w of this.stage.waiting.splice(0)) w(el); };
  setVolume(v: number) { this.player.volume(v); volume.write(this.player.value.volume); }

  private wasPlayer = false;
  /** Starts or stops being the device that makes sound. */
  private role() {
    const { player } = this.client.value;
    if (player && !this.wasPlayer) {
      this.player.run();
      if (this.spotify.auth.signedIn) this.spotify.connect().catch(() => {});
      this.tellSpotify();
      for (const i of Object.values(this.client.value.state?.items ?? {})) if (i.upload) void this.fetchFile(i.id);
    } else if (!player && this.wasPlayer && this.client.value.status === 'live') this.player.halt();
    if (this.client.value.status === 'live') this.wasPlayer = player;
  }
  private tellSpotify() {
    const ready = this.spotify.value.status === 'ready', { player, state } = this.client.value;
    if (player && state && state.spotifyReady !== ready) this.client.tell({ t: 'spotify', ready });
  }

  // ------------------------------------------------------------- the host's device

  private look() {
    if (!this.client.value.player) return;
    void this.hear();
    // Once someone here has pressed play or added a song, the music picks up again by itself when more arrives.
    const s = this.client.value.state;
    if (this.armed && s && !s.now && this.player.value.status === 'idle') { if (queueOf(s).some((i) => !i.upload)) { this.armed = false; this.player.play(); setTimeout(() => { this.armed = true; }, 1000); } }
  }
  private armed = false;
  /** Has to come from a click, because browsers keep pages silent until then. */
  arm() { this.local.unlock(); this.armed = true; this.look(); }

  /** Listens to local songs one at a time, soonest first. */
  private async hear() {
    if (this.hearing) return;
    this.hearing = true;
    let heard = 0;
    try {
      for (;;) {
        const s = this.client.value.state;
        if (!s || !this.client.value.player) break;
        const songs = [s.now, ...queueOf(s)].filter((i): i is QueueItem => !!i && i.track.source === 'local' && !i.upload);
        const left = songs.filter((i) => !i.track.analysis && !this.unheard.has(i.track.key));
        if (this.work.value.toHear !== heard + left.length || this.work.value.heard !== heard) this.work.set({ heard, toHear: left.length ? heard + left.length : 0 });
        const next = left[0];
        if (!next) break;
        try {
          const { analysis: { waveform: _, ...analysis }, duration } = await this.local.analyze(next.track.key);
          await this.client.ask({ t: 'analysis', key: next.track.key, analysis, duration });
          heard++;
        } catch { this.unheard.add(next.track.key); }
      }
    } finally { this.hearing = false; this.work.set({ heard: 0, toHear: 0 }); }
  }
  /** After a folder was opened again. */
  hearAgain() { this.unheard.clear(); void this.hear(); }

  /** Collects a guest's file. The server deletes its copy as soon as we say it arrived. */
  private async fetchFile(id: string) {
    const { state, player, token } = this.client.value, item = state?.items[id];
    if (!item || !player || this.fetching.has(id)) return;
    this.fetching.add(id);
    try {
      if (library.isDemo(item.track.key) === undefined && !await library.has(item.track.key)) {
        const r = await api(`/api/rooms/${this.client.id}/files/${id}`, { headers: { Authorization: `Bearer ${token}` } });
        if (!r.ok) return;
        await library.addGuest(item.track.key, await r.blob());
      }
      await this.client.ask({ t: 'received', id });
      this.unheard.delete(item.track.key);
    } catch { /* The server still has it. We ask again after the next reconnect. */ } finally { this.fetching.delete(id); }
  }

  private async resolve(m: { request: string; kind: 'track' | 'playlist'; id: string }) {
    try { this.client.tell({ t: 'resolved', request: m.request, tracks: await this.spotify.list({ kind: m.kind, id: m.id }) }); } catch (e) {
      const error = !(e instanceof Trouble) ? "Spotify couldn't open that link." : e.kind === 'signed-out' || e.kind === 'not-connected' ? 'Spotify has signed the host out.' : e.message;
      this.client.tell({ t: 'resolved', request: m.request, tracks: [], error });
    }
  }

  // ------------------------------------------------------------- adding

  async addLink(url: string) {
    this.arm();
    const c = await config(), l = parseLink(url);
    if ('error' in l) throw new Error(l.error);
    if (c.walled) throw new Error(WALLED);
    // With a key the server reads playlists itself. Without one, YouTube's player in this browser does.
    const ids = l.source === 'youtube' && l.kind === 'playlist' && !c.youtubeKey ? await readPlaylist(l.id).catch((e) => {
      throw new Error(e instanceof Trouble && e.kind === 'youtube-gone' ? "YouTube wouldn't open that playlist. It may be private or empty." : "Couldn't reach YouTube. Try again in a moment.");
    }) : undefined;
    return this.client.ask({ t: 'addLink', url, ...(ids ? { ids } : {}) });
  }

  /** Adds songs from this device. A guest's files then travel to the host's player. */
  async addTracks(tracks: Track[]): Promise<string | undefined> {
    this.arm();
    const had = new Set(Object.keys(this.client.value.state?.items ?? {}));
    const note = await this.client.ask({ t: 'addTracks', tracks });
    const { you, state, role } = this.client.value, keys = new Set(tracks.map((t) => t.key));
    if (role === 'guest') for (const i of Object.values(state?.items ?? {})) {
      if (i.by === you && i.upload && keys.has(i.track.key) && !had.has(i.id) && library.isDemo(i.track.key) === undefined) void this.send(i);
    }
    return note;
  }

  private change(id: string, patch: Partial<Upload>) { this.work.set({ uploads: this.work.value.uploads.map((u) => (u.id === id ? { ...u, ...patch } : u)) }); }
  private async send(i: QueueItem) {
    this.work.set({ uploads: [...this.work.value.uploads, { id: i.id, key: i.track.key, title: i.track.title, done: 0, error: '' }] });
    const blob = await library.get(i.track.key).catch(() => null);
    if (!blob) return this.change(i.id, { error: "That file can't be opened any more." });
    if (REVIEW) {
      const r = await api(`/api/rooms/${this.client.id}/files/${i.id}`, { method: 'PUT', headers: { Authorization: `Bearer ${this.client.value.token}` }, body: blob }).catch(() => null);
      return r?.ok ? this.work.set({ uploads: this.work.value.uploads.filter((u) => u.id !== i.id) }) : this.change(i.id, { error: 'The upload was interrupted.' });
    }
    // fetch() still can't report upload progress.
    const x = new XMLHttpRequest();
    this.sending.set(i.id, x);
    x.open('PUT', `/api/rooms/${this.client.id}/files/${i.id}`);
    x.setRequestHeader('Authorization', `Bearer ${this.client.value.token}`);
    x.upload.onprogress = (e) => { if (e.lengthComputable) this.change(i.id, { done: e.loaded / e.total }); };
    x.onloadend = () => {
      this.sending.delete(i.id);
      if (x.status === 200) return this.work.set({ uploads: this.work.value.uploads.filter((u) => u.id !== i.id) });
      let error = 'The upload was interrupted.';
      try { error = JSON.parse(x.responseText).error ?? error; } catch { /* no answer */ }
      this.change(i.id, { error });
      this.client.tell({ t: 'remove', id: i.id });
    };
    x.send(blob);
  }
  cancelUpload(id: string) {
    const x = this.sending.get(id);
    this.client.tell({ t: 'remove', id });
    if (x) { x.onloadend = null; x.abort(); this.sending.delete(id); }
    this.work.set({ uploads: this.work.value.uploads.filter((u) => u.id !== id) });
  }

  /** How the song that's on leads into the first one waiting, and so on down the queue. */
  transitions() {
    const s = this.client.value.state;
    if (!s) return [];
    const q = queueOf(s);
    return q.map((to, i) => { const from = i ? q[i - 1]! : s.now; return from ? planTransition(from.track, to.track, s.settings) : null; });
  }
}
