import { parseLink } from '../shared/links.ts';
import type { Intent, Progress, ServerMessage } from '../shared/protocol.ts';
import { apply, DEFAULT_SETTINGS, emptyRoom, type Op } from '../shared/room.ts';
import { compatibility, pickBest, TUNING, type Fit } from '../shared/scoring.ts';
import { flowChoices, queueOf, votesNeeded } from '../shared/sequencer.ts';
import type { Member, QueueItem, RoomSettings, RoomState, Track } from '../shared/types.ts';
import { planTransition } from '../shared/transition.ts';
import { Bucket } from './limits.ts';
import { checkAnalysis, checkTrack, ResolveError } from './resolve.ts';
import type { Decision } from './telemetry.ts';

export const FADE_CHOICES = [2, 3, 5, 8];
/** How often flow mode tries something other than its favourite. Only while the host shares telemetry. */
export const EXPLORE = 0.12;
const MAX_ITEMS = 300;
const REPORTS_TO_HOLD = 3;
const EARLY = 30;

export interface Connection { member: string; send(m: ServerMessage): void; close(): void }

export interface RoomDeps {
  /** `read` is what the asking browser found in a playlist. Only used when there's no API key. */
  resolveYouTube(link: Extract<ReturnType<typeof parseLink>, { source: 'youtube' }>, max: number, read?: string[]): Promise<Track[]>;
  signInAvailable: boolean;
  log?(d: Decision): void;
  /** Deletes a guest's uploaded file. */
  dropUpload?(room: string, item: string): void;
  random?(): number;
  now?(): number;
}

export class Refusal extends Error {}
const refuse = (why: string): never => { throw new Refusal(why); };
/** Control characters and direction overrides out, so a name can't disguise itself or break a line. */
const tidy = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max);
// The Web Crypto names, so this file also runs inside the review copy, which has no server.
const random = (bytes: number) => crypto.getRandomValues(new Uint8Array(bytes));
const token = (bytes = 9) => btoa(String.fromCharCode(...random(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

interface Offer { fits: (Fit | null)[]; ids: string[] }

interface Secret { token: string; account: string | null }

/** One room. The only place where state changes, one operation at a time. */
export class Room {
  state: RoomState;
  readonly hostToken: string;
  readonly conns = new Set<Connection>();
  /** The one device that makes sound. */
  player: Connection | null = null;
  touched: number;
  private secrets = new Map<string, Secret>();
  private blocked = new Set<string>();
  private adds = new Bucket(10, 60);
  private intents = new Bucket(40, 10);
  private counter = 0;
  private addedAt = new Map<string, number>();
  private waiting = new Map<string, { by: string; timer: NodeJS.Timeout; settle(tracks: Track[], error?: string): void }>();
  private progress: Progress = { position: 0, duration: 0, playing: false };
  private session = [...random(8)].map((b) => b.toString(16).padStart(2, '0')).join('');
  private logged = 0;
  private decision: Pick<Decision, 'next' | 'fade'> & { wait: number } = { next: null, fade: null, wait: 0 };
  private offered: Offer | null = null;
  private explored = false;
  private deps: RoomDeps;
  private random: () => number;
  private now: () => number;

  constructor(name: string, deps: RoomDeps, saved?: { state: RoomState; hostToken: string; secrets: [string, Secret][]; blocked: string[]; counter: number }) {
    this.deps = deps;
    this.random = deps.random ?? Math.random;
    this.now = deps.now ?? Date.now;
    this.touched = this.now();
    this.hostToken = saved?.hostToken ?? token(24);
    this.state = saved
      ? { ...saved.state, settings: { ...DEFAULT_SETTINGS, ...saved.state.settings }, members: Object.fromEntries(Object.entries(saved.state.members).map(([k, m]) => [k, { ...m, online: false }])), weights: TUNING.weights, fade: TUNING.fadeSeconds, trial: null, spotifyReady: false, history: saved.state.history.filter((h) => h.track) }
      : emptyRoom(token(), tidy(name, 60) || 'Jukebox');
    if (saved) {
      this.secrets = new Map(saved.secrets);
      this.blocked = new Set(saved.blocked);
      this.counter = saved.counter;
    }
  }

  save() {
    return { state: this.state, hostToken: this.hostToken, secrets: [...this.secrets], blocked: [...this.blocked], counter: this.counter };
  }

  private emit(...ops: Op[]) {
    for (const op of ops) {
      this.state = apply(this.state, op, this.state.seq + 1);
      for (const c of this.conns) c.send({ m: 'op', seq: this.state.seq, op });
    }
    this.touched = this.now();
  }

  // ------------------------------------------------------------- joining

  join(opts: { name: string; token?: string; host?: string; account?: string | null; address?: string }, link: Omit<Connection, 'member'>): Connection {
    const isHost = !!opts.host && opts.host === this.hostToken;
    if (opts.host && !isHost) refuse('That host link is not valid for this room.');
    const known = [...this.secrets].find(([, s]) => s.token === opts.token)?.[0];
    const account = opts.account ?? (known ? this.secrets.get(known)!.account : null);
    if (!isHost) {
      if ((known && this.blocked.has(known)) || (account && this.blocked.has(account)) || (opts.address && this.blocked.has(`ip:${opts.address}`))) refuse('The host has removed you from this room.');
      if (this.state.settings.requireSignIn && !account) refuse('SIGN_IN');
    }
    const role = isHost ? 'host' : 'guest';
    // A host's second device is the same member, so ownership and limits stay in one place.
    const id = known ?? (isHost ? Object.values(this.state.members).find((m) => m.role === 'host')?.id : undefined) ?? token(6);
    const secret = this.secrets.get(id) ?? { token: token(24), account };
    secret.account = account;
    this.secrets.set(id, secret);
    const old = this.state.members[id];
    const member: Member = { id, name: tidy(opts.name, 30) || old?.name || (isHost ? 'Host' : 'Guest'), role: old?.role ?? role, online: true, verified: !!account };
    if (isHost) member.role = 'host';
    const conn: Connection = { member: id, ...link };
    this.emit({ t: 'member', member });
    if (member.role === 'host' && !this.player) this.player = conn;
    this.conns.add(conn);
    conn.send({ m: 'hello', you: id, token: secret.token, role: member.role, player: this.player === conn, state: this.state });
    conn.send({ m: 'progress', progress: this.progress });
    this.announcePlayer();
    return conn;
  }

  leave(conn: Connection) {
    if (!this.conns.delete(conn)) return;
    if (this.player === conn) {
      this.player = null;
      if (this.state.spotifyReady) this.emit({ t: 'spotify', ready: false });
      this.setProgress({ ...this.progress, playing: false });
      this.announcePlayer();
    }
    const m = this.state.members[conn.member];
    if (m && ![...this.conns].some((c) => c.member === m.id)) {
      this.emit({ t: 'member', member: { ...m, online: false } });
      this.countVotes(this.state.votes);
    }
  }

  private announcePlayer() {
    for (const c of this.conns) c.send({ m: 'player', you: c === this.player, online: !!this.player });
  }

  private setProgress(p: Progress) {
    this.progress = p;
    for (const c of this.conns) if (c !== this.player) c.send({ m: 'progress', progress: p });
  }

  memberByToken(t: string): Member | null {
    const id = [...this.secrets].find(([, s]) => s.token === t)?.[0];
    return id && !this.blocked.has(id) ? this.state.members[id] ?? null : null;
  }

  /** The guest's file has landed. The player fetches it when it sees this. */
  fileReady(id: string) {
    this.player?.send({ m: 'file', id });
  }

  /** An upload that failed takes its queue entry with it, without offering an undo that couldn't work. */
  withdraw(id: string) {
    if (!this.state.items[id]) return;
    this.emit({ t: 'remove', ids: [id] });
  }

  /** Drops idle guests who own nothing, and is told when nobody has used the room for a while. */
  prune() {
    const owners = new Set(Object.values(this.state.items).map((i) => i.by));
    const gone = Object.values(this.state.members).filter((m) => !m.online && m.role === 'guest' && !owners.has(m.id));
    if (gone.length > 50) this.emit(...gone.map((m): Op => ({ t: 'memberGone', id: m.id })));
  }

  // ------------------------------------------------------------- intents

  /** Returns a note for the person who asked, if there is something worth saying. */
  async handle(conn: Connection, intent: Intent): Promise<string | undefined> {
    const me = this.state.members[conn.member];
    if (!me || !this.conns.has(conn)) return refuse('You are no longer in this room.');
    if (intent.t !== 'progress' && !this.intents.take(me.id, this.now())) return refuse('Slow down a little, then try again.');
    const host = me.role === 'host';
    const hostOnly = () => { if (!host) refuse('Only the host can do that.'); };
    const playerOnly = () => { if (conn !== this.player) refuse('Another device is playing this room.'); };
    const item = (id: string): QueueItem => this.state.items[id] ?? refuse('That track is no longer in the queue.');

    switch (intent.t) {
      case 'addLink': return this.addLink(me, String(intent.url), intent.ids);
      case 'addTracks': {
        if (!Array.isArray(intent.tracks)) return refuse('Nothing to add.');
        this.allowed(me, 'local');
        const tracks = intent.tracks.slice(0, 200).map((t) => checkTrack(t, 'local')).filter((t): t is Track => !!t);
        if (!tracks.length) refuse('Those files could not be read.');
        this.throttle(me);
        return this.add(me, tracks, !host);
      }
      case 'remove': {
        const i = item(intent.id);
        if (!host && i.by !== me.id) refuse('You can only remove your own tracks.');
        return this.emit({ t: 'remove', ids: [i.id] }) as undefined;
      }
      case 'restore': {
        const i = this.state.removed.find((r) => r.id === intent.id) ?? refuse('That can no longer be undone.');
        if (!host && i.by !== me.id) refuse('Only the host can bring that back.');
        if (Object.values(this.state.items).some((x) => x.track.key === i.track.key)) refuse('That track is already back in the queue.');
        return this.emit({ t: 'restore', id: i.id }) as undefined;
      }
      case 'approve': hostOnly(); return this.emit({ t: 'status', id: item(intent.id).id, status: 'queued' }) as undefined;
      case 'playNext': {
        hostOnly();
        const i = item(intent.id);
        if (i.status !== 'queued') this.emit({ t: 'status', id: i.id, status: 'queued' });
        const front = Math.min(0, ...Object.values(this.state.items).map((x) => x.pin ?? 0)) - 1;
        // If the player has already prepared another track, take that back: the host's word goes first.
        return this.emit({ t: 'pin', id: i.id, pin: front }, { t: 'next', id: null }) as undefined;
      }
      case 'move': {
        const i = item(intent.id);
        if (i.by !== me.id) refuse('You can only move your own tracks.');
        // Swapping with yourself keeps everyone else's turn exactly where it was.
        const mine = Object.values(this.state.items).filter((x) => x.by === me.id && x.pin === null && x.status === i.status).sort((a, b) => a.order - b.order);
        const other = mine[mine.indexOf(i) + (intent.by === 1 ? 1 : -1)] ?? refuse(intent.by === 1 ? 'That is already your last track.' : 'That is already your first track.');
        if (i.pin !== null) refuse('The host has already moved that one to the front.');
        return this.emit({ t: 'swap', a: i.id, b: other.id }) as undefined;
      }
      case 'unpin': hostOnly(); return this.emit({ t: 'pin', id: item(intent.id).id, pin: null }) as undefined;
      case 'report': {
        const i = item(intent.id);
        if (i.by === me.id) refuse('That one is yours. You can remove it instead.');
        this.emit({ t: 'report', id: i.id, by: me.id, held: i.reports.length + 1 >= REPORTS_TO_HOLD });
        return 'Reported to the host.';
      }
      case 'block': {
        hostOnly();
        const m = this.state.members[intent.member];
        if (!m || m.role === 'host') return refuse("That person can't be removed.");
        this.blocked.add(m.id);
        const account = this.secrets.get(m.id)?.account;
        if (account) this.blocked.add(account);
        this.emit({ t: 'remove', ids: Object.values(this.state.items).filter((i) => i.by === m.id).map((i) => i.id) }, { t: 'memberGone', id: m.id });
        for (const c of [...this.conns]) if (c.member === m.id) { c.send({ m: 'bye', reason: 'The host has removed you from this room.' }); this.conns.delete(c); c.close(); }
        return `${m.name} was removed.`;
      }
      case 'voteSkip': {
        if (!this.state.now) refuse('Nothing is playing.');
        if (host) { this.player?.send({ m: 'skip' }); return this.player ? undefined : refuse('The player is offline.'); }
        this.countVotes(this.state.votes.includes(me.id) ? this.state.votes.filter((v) => v !== me.id) : [...this.state.votes, me.id]);
        return;
      }
      case 'thumb':
        if (!this.state.now || (intent.up !== 1 && intent.up !== -1)) refuse('Nothing to rate yet.');
        return this.emit({ t: 'thumb', by: me.id, up: intent.up }) as undefined;
      case 'settings': hostOnly(); return this.emit({ t: 'settings', settings: this.checkSettings(intent.patch) }) as undefined;

      case 'rename': {
        const name = tidy(intent.name, intent.what === 'room' ? 60 : 30) || refuse('It needs a name.');
        if (intent.what !== 'room') return this.emit({ t: 'member', member: { ...me, name } }) as undefined;
        hostOnly();
        return this.emit({ t: 'name', name }) as undefined;
      }
      case 'claimPlayer': hostOnly(); this.player = conn; this.announcePlayer(); if (this.state.next) this.emit({ t: 'next', id: null }); return;
      case 'advance': playerOnly(); return this.advance(intent) as undefined;
      case 'prepare':
        playerOnly();
        if (intent.id !== null && queueOf(this.state).find((i) => !i.upload)?.id !== intent.id) refuse('The queue changed.');
        if (this.state.next !== intent.id) {
          this.checkOffer();
          this.emit({ t: 'next', id: intent.id });
        }
        return;
      case 'progress': {
        playerOnly();
        const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
        this.setProgress({ position: n(intent.position), duration: n(intent.duration), playing: !!intent.playing });
        return;
      }
      case 'analysis': {
        playerOnly();
        const a = checkAnalysis(intent.analysis);
        if (!a || !/^local:/.test(intent.key)) return refuse('That analysis could not be read.');
        return this.emit({ t: 'analysis', key: intent.key, analysis: a, duration: Number(intent.duration) || 0 }) as undefined;
      }
      case 'spotify': playerOnly(); if (this.state.spotifyReady !== !!intent.ready) this.emit({ t: 'spotify', ready: !!intent.ready }); return;
      case 'received': playerOnly(); this.deps.dropUpload?.(this.state.id, item(intent.id).id); return this.emit({ t: 'uploaded', id: intent.id }) as undefined;
      case 'resolved': {
        playerOnly();
        const w = this.waiting.get(intent.request);
        if (!w) return;
        const tracks = Array.isArray(intent.tracks) ? intent.tracks.slice(0, 200).map((t) => checkTrack(t, 'spotify')).filter((t): t is Track => !!t) : [];
        return w.settle(tracks, intent.error ? String(intent.error).slice(0, 200) : undefined) as undefined;
      }
      default: return refuse('Unknown request.');
    }
  }

  private checkSettings(patch: Partial<RoomSettings>): RoomSettings {
    const s = { ...this.state.settings, allow: { ...this.state.settings.allow } };
    const one = <T,>(v: unknown, of: readonly T[]) => of.includes(v as T);
    for (const [k, v] of Object.entries(patch ?? {})) {
      if (k === 'mode' && one(v, ['fair', 'flow'])) s.mode = v as RoomSettings['mode'];
      else if (k === 'transition' && one(v, ['auto', 'fade', 'cut'])) s.transition = v as RoomSettings['transition'];
      else if (k === 'blendBars' && one(v, ['auto', 4, 8, 16])) s.blendBars = v as RoomSettings['blendBars'];
      else if (k === 'addLimit' && Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 50) s.addLimit = Number(v);
      else if (k === 'skipShare' && typeof v === 'number' && v >= 0.25 && v <= 1) s.skipShare = v;
      else if ((k === 'approval' || k === 'telemetry') && typeof v === 'boolean') s[k] = v;
      else if (k === 'requireSignIn' && typeof v === 'boolean') {
        if (v && !this.deps.signInAvailable) refuse('Sign-in needs a Google client ID on the server.');
        s.requireSignIn = v;
      } else if (k === 'allow' && v && typeof v === 'object') {
        for (const src of ['local', 'spotify', 'youtube'] as const) if (typeof (v as any)[src] === 'boolean') s.allow[src] = (v as any)[src];
      } else refuse('That setting is not valid.');
    }
    return s;
  }

  // ------------------------------------------------------------- adding

  private allowed(me: Member, source: Track['source']) {
    if (me.role !== 'host' && !this.state.settings.allow[source]) {
      refuse(source === 'local' ? 'The host has turned off file uploads.' : `The host has turned off ${source === 'spotify' ? 'Spotify' : 'YouTube'} links.`);
    }
  }

  private throttle(me: Member) {
    if (!this.adds.take(me.id, this.now())) refuse("That's a lot of tracks at once. Wait a minute, then add more.");
  }

  private room(me: Member): number {
    const mine = Object.values(this.state.items).filter((i) => i.by === me.id).length;
    const limit = me.role === 'host' ? MAX_ITEMS : this.state.settings.addLimit;
    return Math.min(limit - mine, MAX_ITEMS - Object.keys(this.state.items).length);
  }

  private async addLink(me: Member, url: string, ids?: unknown): Promise<string | undefined> {
    const link = parseLink(url);
    if ('error' in link) return refuse(link.error);
    this.allowed(me, link.source);
    if (this.room(me) <= 0) refuse(`You have ${this.state.settings.addLimit} tracks waiting, which is the limit. Add more once one has played.`);
    this.throttle(me);
    if (link.source === 'youtube') {
      try {
        const had = new Set([this.state.now, ...Object.values(this.state.items)].map((i) => i?.track.key));
        const sent = link.kind === 'playlist' && Array.isArray(ids) ? [...new Set(ids.slice(0, 200).map(String))].filter((v) => /^[\w-]{11}$/.test(v)) : [];
        const fresh = sent.filter((v) => !had.has(`youtube:${v}`)), read = fresh.slice(0, this.room(me));
        if (sent.length && !fresh.length) refuse('All of those are already in the queue.');
        const tracks = await this.deps.resolveYouTube(link, 200, read);
        // Counted against what was asked for, so nothing goes missing without a word.
        const skipped = read.length && !tracks.some((t) => !read.includes(t.key.slice(8))) ? { dupes: sent.length - fresh.length, over: fresh.length - read.length, lost: read.length - tracks.length } : undefined;
        return this.add(me, tracks, false, skipped);
      } catch (e) {
        if (e instanceof ResolveError) return refuse(e.message);
        throw e;
      }
    }
    const player = this.player;
    if (!player || !this.state.spotifyReady) return refuse("The host hasn't connected Spotify, so Spotify links can't play here.");
    const request = token();
    const tracks = await new Promise<Track[]>((ok, no) => {
      const done = () => { clearTimeout(w.timer); this.waiting.delete(request); };
      const w = {
        by: me.id,
        timer: setTimeout(() => { done(); no(new Refusal("The host's player didn't answer. Try again.")); }, 15_000),
        settle: (t: Track[], error?: string) => { done(); if (error || !t.length) no(new Refusal(error || 'Spotify had nothing playable at that link.')); else ok(t); },
      };
      this.waiting.set(request, w);
      player.send({ m: 'resolve', request, kind: link.kind, id: link.id });
    });
    return this.add(me, tracks, false);
  }

  private add(me: Member, tracks: Track[], upload: boolean, skipped = { dupes: 0, over: 0, lost: 0 }): string | undefined {
    if (!this.state.members[me.id]) return refuse('You are no longer in this room.');
    const taken = new Set(Object.values(this.state.items).map((i) => i.track.key));
    if (this.state.now) taken.add(this.state.now.track.key);
    const fresh = tracks.filter((t) => !taken.has(t.key) && taken.add(t.key));
    if (!fresh.length) return refuse(tracks.length === 1 ? 'That track is already in the queue.' : 'All of those are already in the queue.');
    const space = this.room(me);
    if (space <= 0) return refuse(`You have ${this.state.settings.addLimit} tracks waiting, which is the limit. Add more once one has played.`);
    const items = fresh.slice(0, space).map((track): QueueItem => {
      const id = token(6);
      this.addedAt.set(id, this.now());
      return { id, track, by: me.id, order: ++this.counter, status: this.state.settings.approval && me.role !== 'host' ? 'pending' : 'queued', pin: null, reports: [], upload };
    });
    this.emit({ t: 'add', items });
    const dupes = tracks.length - fresh.length + skipped.dupes, over = fresh.length - items.length + skipped.over;
    const notes = [
      items[0]!.status === 'pending' ? 'Sent to the host for approval.' : '',
      dupes ? `${dupes} already in the queue.` : '',
      over ? `${over} left out because of the ${me.role === 'host' ? 'room size' : 'per-person'} limit.` : '',
      skipped.lost ? `${skipped.lost} left out because YouTube won't play ${skipped.lost === 1 ? 'it' : 'them'} here.` : '',
    ].filter(Boolean);
    return notes.length ? notes.join(' ') : undefined;
  }

  // ------------------------------------------------------------- playing

  private countVotes(votes: string[]) {
    const guests = Object.values(this.state.members).filter((m) => m.online && m.role === 'guest').map((m) => m.id);
    votes = votes.filter((v) => guests.includes(v));
    if (votes.length !== this.state.votes.length || votes.some((v, i) => v !== this.state.votes[i])) this.emit({ t: 'votes', votes });
    if (votes.length && votes.length >= votesNeeded(guests.length, this.state.settings.skipShare)) this.player?.send({ m: 'skip' });
  }

  private advance(i: Extract<Intent, { t: 'advance' }>) {
    // Naming the track we're leaving makes a repeated or late message harmless.
    if ((this.state.now?.id ?? null) !== i.from) refuse('Already moved on.');
    const to = i.to === null ? null : queueOf(this.state)[0]?.id === i.to ? this.state.items[i.to]! : refuse('The queue changed.');
    if (!this.state.next) this.checkOffer();
    this.record(i.reason);
    const from = this.state.now;
    const offered = this.offered;
    this.offered = null;
    if (to) {
      const chosen = offered?.ids.indexOf(to.id) ?? -1;
      const mode = from ? planTransition(from.track, to.track, this.state.settings).mode : 'cut';
      const n = offered?.ids.length ?? 0;
      this.decision = {
        next: offered && chosen >= 0 && n > 1 && this.explored
          ? { fits: offered.fits, chosen, propensity: EXPLORE / n + (chosen === pickBest(offered.fits) ? 1 - EXPLORE : 0) } : null,
        fade: mode === 'fade' && this.explored
          ? { seconds: this.state.fade, propensity: EXPLORE / FADE_CHOICES.length + (this.state.fade === TUNING.fadeSeconds ? 1 - EXPLORE : 0) } : null,
        wait: (this.now() - (this.addedAt.get(to.id) ?? this.now())) / 60_000,
      };
      this.addedAt.delete(to.id);
    }
    this.progress = { position: 0, duration: to?.track.duration ?? 0, playing: !!to };
    this.emit({ t: 'play', id: to?.id ?? null });
    this.explore();
    this.setProgress(this.progress);
  }

  /** Rolls the dice once per track, before anyone can see the result as the "next" choice. */
  private explore() {
    this.explored = this.state.settings.telemetry;
    if (!this.explored) {
      if (this.state.fade !== TUNING.fadeSeconds) this.emit({ t: 'trial', id: null, fade: TUNING.fadeSeconds });
      return;
    }
    const pick = <T,>(v: T[]) => v[Math.floor(this.random() * v.length)]!;
    const fade = this.random() < EXPLORE ? pick(FADE_CHOICES) : TUNING.fadeSeconds;
    const choices = flowChoices(this.state);
    const trial = choices.length > 1 && this.random() < EXPLORE ? pick(choices).id : null;
    this.emit({ t: 'trial', id: trial, fade });
    this.offered = this.currentOffer();
  }

  private currentOffer(): Offer | null {
    const choices = flowChoices(this.state);
    if (choices.length < 2) return null;
    return {
      ids: choices.map((c) => c.id),
      fits: choices.map((c) => {
        const f = compatibility(this.state.now!.track.analysis, c.track.analysis);
        return f && { key: round(f.key), tempo: round(f.tempo), energy: round(f.energy) };
      }),
    };
  }

  /** The logged odds only hold if nothing changed since the dice were rolled. If it did, log no choice. */
  private checkOffer() {
    if (this.offered && JSON.stringify(this.offered) !== JSON.stringify(this.currentOffer())) this.offered = null;
  }

  private record(reason: string) {
    if (!this.state.now || !this.state.settings.telemetry || !this.deps.log || reason === 'error') return;
    const { position } = this.progress, duration = this.progress.duration || this.state.now.track.duration;
    if (!duration) return;
    const thumbs = Object.values(this.state.thumbs);
    const skipped = reason === 'skipped';
    this.deps.log({
      v: 1, session: this.session, n: this.logged++, next: this.decision.next, fade: this.decision.fade, tuning: TUNING.version,
      outcome: {
        // Reaching the transition counts as finishing: a blend always leaves before the last second.
        completion: skipped ? round(Math.min(1, position / duration)) : 1, earlySkip: skipped && position < EARLY,
        thumbs: thumbs.length ? round(thumbs.reduce((s: number, t) => s + t, 0) / thumbs.length) : null, wait: round(this.decision.wait),
      },
    });
  }
}

const round = (v: number) => Math.round(v * 1000) / 1000;
