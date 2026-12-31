import { queueOf } from '../../shared/sequencer.ts';
import { planTransition, type Transition } from '../../shared/transition.ts';
import type { QueueItem, RoomState, SourceId, Track } from '../../shared/types.ts';
import type { Intent } from '../../shared/protocol.ts';
import { Trouble, type Source } from '../sources/source.ts';
import { Store } from '../store.ts';

export interface PlayerView {
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'trouble';
  trouble: Trouble | null;
  /** The way out of this song is already set. */
  transition: Transition | null;
  volume: number;
}

/** The part of the local source that can overlap two songs. */
export interface Blender {
  blendInto(from: Track, to: Track, t: Transition, fadeSeconds: number): Promise<boolean>;
  cancelBlend(): void;
  readonly blending: boolean;
  onSwitched: (key: string) => void;
}

export interface PlayerDeps {
  sources: Record<SourceId, Source>;
  blender: Blender;
  room(): RoomState | null;
  ask(i: Intent): Promise<unknown>;
  /** Called when a song starts, for tidying up what the last one left. */
  onLeave?(track: Track): void;
}

/** What this device can play next. A file still on its way waits its turn without holding up the room. */
const upNext = (s: RoomState) => queueOf(s).find((i) => !i.upload) ?? null;

/** Work on the way out starts this long before it's heard. */
const LEAD = 14;

/**
 * Runs the music on the one device that makes sound. The room decides what comes next; this decides
 * when, and asks the sources to do it.
 */
export class Player extends Store<PlayerView> {
  private deps: PlayerDeps;
  /** The song this device is really on, which can be ahead of the room for a moment. */
  private on: QueueItem | null = null;
  private lined: { id: string; settings: string; ready: boolean } | null = null;
  private busy = false;
  private moving = false;
  private wanted = false;
  private timer = 0;
  private told = 0;
  private skipping: ReturnType<typeof setTimeout> | undefined;

  constructor(deps: PlayerDeps, volume = 0.8) {
    super({ status: 'idle', trouble: null, transition: null, volume });
    this.deps = deps;
    for (const s of Object.values(deps.sources)) {
      s.events = { ended: () => { if (this.on?.track.source === s.id) void this.move('ended'); }, trouble: (t) => { if (this.on?.track.source === s.id) this.fail(t); } };
      s.volume(volume);
    }
    deps.blender.onSwitched = (key) => void this.switched(key);
  }

  run() { clearInterval(this.timer); this.timer = setInterval(() => void this.tick(), 200) as unknown as number; }
  halt() { clearInterval(this.timer); clearTimeout(this.skipping); this.wanted = false; this.stopAll(); this.on = null; this.lined = null; this.set({ status: 'idle', trouble: null, transition: null }); }

  private stopAll(except?: SourceId) { for (const s of Object.values(this.deps.sources)) if (s.id !== except) s.stop(); }
  private source(t: Track): Source { return this.deps.sources[t.source]; }
  private can = (s: SourceId) => this.deps.sources[s].capabilities;

  get head() { return this.on ? this.source(this.on.track).head : { position: 0, duration: 0, playing: false }; }

  // ------------------------------------------------------------- buttons

  play() {
    this.wanted = true;
    if (this.value.status === 'paused' && this.on) { this.source(this.on.track).resume(); this.set({ status: 'playing' }); this.report(true); return; }
    void this.begin();
  }
  pause() {
    if (this.value.status !== 'playing' || !this.on) return;
    this.wanted = false;
    this.source(this.on.track).pause();
    this.set({ status: 'paused' }); this.report(true);
  }
  toggle() { if (this.value.status === 'playing') this.pause(); else this.play(); }
  seek(seconds: number) {
    if (!this.on || this.deps.blender.blending) return;
    this.unline();
    this.source(this.on.track).seek(Math.max(0, seconds)); this.report(true);
  }
  volume(v: number) { v = Math.min(1, Math.max(0, v)); this.set({ volume: v }); for (const s of Object.values(this.deps.sources)) s.volume(v); }
  async skip() {
    if (!this.on || this.moving) return this.begin();
    this.wanted = true;
    if (this.value.status === 'playing') { this.moving = true; await this.source(this.on.track).fadeOut(0.4); this.moving = false; }
    return this.move('skipped');
  }
  /** Tries the same song again, after someone fixed what was in the way. */
  retry() { clearTimeout(this.skipping); this.wanted = true; if (this.on) void this.start(this.on, 0); else void this.begin(); }

  // ------------------------------------------------------------- moving on

  private async begin() {
    const s = this.deps.room();
    if (!s) return;
    this.wanted = true;
    if (s.now) return this.start(s.now, 0);
    if (upNext(s)) return this.move('ended');
  }

  private async move(reason: 'ended' | 'skipped' | 'error') {
    if (this.moving) return;
    this.moving = true;
    clearTimeout(this.skipping);
    try {
      for (let n = 0; n < 4; n++) {
        const s = this.deps.room();
        if (!s) return;
        const to = upNext(s), from = s.now;
        const t = from && to ? planTransition(from.track, to.track, s.settings, this.can) : null;
        try { await this.deps.ask({ t: 'advance', from: from?.id ?? null, to: to?.id ?? null, reason }); } catch { await new Promise((r) => setTimeout(r, 150)); continue; }
        if (from) this.deps.onLeave?.(from.track);
        this.lined = null;
        if (!to) { this.stopAll(); this.on = null; this.set({ status: 'idle', transition: null, trouble: null }); return; }
        this.moving = false;
        return await this.start(this.deps.room()?.now ?? to, t?.mode === 'fade' ? 1 : 0);
      }
      this.set({ status: 'paused' });
    } finally { this.moving = false; }
  }

  private async start(item: QueueItem, fadeIn: number) {
    this.on = item; this.lined = null;
    const src = this.source(item.track);
    this.stopAll(src.id);
    if (src.id !== 'youtube') src.stop();
    this.set({ status: 'loading', trouble: null, transition: null });
    try {
      await src.play(item.track, { fadeIn });
      if (this.on !== item) return;
      if (this.value.status !== 'loading') return;
      if (!this.wanted) { src.pause(); this.set({ status: 'paused' }); } else this.set({ status: 'playing' });
      this.report(true);
    } catch (e) { if (this.on === item) this.fail(e instanceof Trouble ? e : new Trouble('unplayable', (e as Error).message)); }
  }

  /** Halfway through a blend the incoming song becomes the one that's on. */
  private async switched(key: string) {
    const s = this.deps.room(), from = this.on, to = s && Object.values(s.items).find((i) => i.track.key === key);
    this.lined = null;
    if (!s || !to) return;
    this.on = to;
    this.set({ transition: null });
    try { await this.deps.ask({ t: 'advance', from: s.now?.id ?? null, to: to.id, reason: 'ended' }); if (from) this.deps.onLeave?.(from.track); } catch {
      // The room moved on without us. Follow it.
      this.on = null; void this.begin();
    }
  }

  private fail(t: Trouble) {
    if (this.on && t.kind !== 'premium') this.source(this.on.track).stop();
    this.set({ status: 'trouble', trouble: t });
    this.report(true);
    // Things only a person can fix wait for them. A song that can't play doesn't hold up the room.
    if (['unplayable', 'unreadable', 'missing', 'youtube-blocked', 'youtube-gone'].includes(t.kind)) this.skipping = setTimeout(() => this.leave(), 6000);
  }
  /** Moves past a song that can't play once there's something to move on to. Until then it stays, so it can be tried again. */
  private leave() { const s = this.deps.room(); if (s && upNext(s)) void this.move('error'); else this.skipping = setTimeout(() => this.leave(), 1000); }

  // ------------------------------------------------------------- the way out

  private unline() { if (this.lined) { this.deps.blender.cancelBlend(); this.lined = null; this.set({ transition: null }); if (this.deps.room()?.next) void this.deps.ask({ t: 'prepare', id: null }).catch(() => {}); } }

  async tick() {
    const s = this.deps.room();
    this.report();
    if (!s || !this.on || this.busy || this.moving || this.value.status !== 'playing') return;
    const now = s.now;
    if (!now || now.id !== this.on.id) return;
    const { position, duration } = this.head;
    if (!duration) return;
    const to = upNext(s), settings = JSON.stringify([s.settings.transition, s.settings.blendBars]);
    if (this.lined && (this.lined.id !== to?.id || this.lined.settings !== settings) && !this.deps.blender.blending) this.unline();
    if (!to) return;
    const t = planTransition(now.track, to.track, s.settings, this.can);
    const overlap = t.mode !== 'cut' && now.track.source === 'local' && to.track.source === 'local';
    const out = t.mode === 'beatmatch' ? t.beat!.aStart : t.mode === 'fade' ? duration - s.fade : duration;

    if (!this.lined && position >= out - LEAD) {
      this.busy = true;
      const line = { id: to.id, settings, ready: false };
      try {
        if (s.next !== to.id) await this.deps.ask({ t: 'prepare', id: to.id });
        this.lined = line;
        await this.source(to.track).prepare(to.track);
        if (overlap && this.lined === line) {
          let mode = t;
          // Too late for the planned blend, for instance after a seek. A short crossfade at the end still works.
          if (position > out - 1 || !await this.deps.blender.blendInto(now.track, to.track, t, s.fade)) {
            mode = { mode: 'fade', reason: 'There was no time left to line up the beats.' };
            await this.deps.blender.blendInto(now.track, to.track, mode, Math.max(0.5, Math.min(s.fade, duration - this.head.position - 1)));
          }
          this.set({ transition: mode });
        } else this.set({ transition: t });
        line.ready = true;
      } catch { /* The queue changed, or the next song has trouble that will be shown when it's its turn. */ } finally { this.busy = false; }
      return;
    }
    if (!overlap && t.mode === 'fade' && position >= out && position > 1) {
      this.moving = true;
      await this.source(now.track).fadeOut(Math.min(s.fade, Math.max(0.3, duration - position - 0.2)));
      this.moving = false;
      if (this.on === null || this.on.id !== now.id) return;
      await this.move('ended');
    }
  }

  private report(force = false) {
    const now = Date.now();
    if (!this.on || !force && now - this.told < 2000) return;
    this.told = now;
    const h = this.head;
    void this.deps.ask({ t: 'progress', position: h.position, duration: h.duration, playing: this.value.status === 'playing' }).catch(() => {});
  }
}
