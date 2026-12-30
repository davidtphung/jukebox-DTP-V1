import type { Capabilities, SourceId, Track } from '../../shared/types.ts';

/** What can go wrong, in terms the screen has something helpful to say about. */
export type TroubleKind =
  | 'permission' | 'denied' | 'missing' | 'unreadable'
  | 'not-connected' | 'signed-out' | 'premium' | 'unplayable'
  | 'youtube-blocked' | 'youtube-gone' | 'offline';

export class Trouble extends Error {
  kind: TroubleKind;
  constructor(kind: TroubleKind, message = kind as string) { super(message); this.kind = kind; }
}

export interface SourceEvents { ended(): void; trouble(e: Trouble): void }
export interface Playhead { position: number; duration: number; playing: boolean }

/**
 * One place music comes from. The player only ever talks to this, and reads `capabilities` before it
 * plans a transition, so a source that can't overlap is never asked to.
 */
export interface Source {
  readonly id: SourceId;
  readonly capabilities: Capabilities;
  /** Turns a link or a pick into tracks. */
  list(input: unknown): Promise<Track[]>;
  /** Gets ready, so that play starts at once. */
  prepare(track: Track): Promise<void>;
  /** Starts a track. `fadeIn` is in seconds. */
  play(track: Track, opts: { fadeIn: number }): Promise<void>;
  pause(): void;
  resume(): void;
  seek(seconds: number): void;
  /** 0 to 1, as the listener set it. */
  volume(v: number): void;
  /** Turns the current track down over some seconds. Resolves when it's silent. */
  fadeOut(seconds: number): Promise<void>;
  stop(): void;
  readonly head: Playhead;
  events: SourceEvents;
}

/**
 * Volume for players that only offer a volume setting. Steps ten times a second, one request at a time,
 * and always lands on the last value asked for.
 */
export class VolumeFader {
  private listener = 1;
  private level = 1;
  private timer: ReturnType<typeof setInterval> | undefined;
  private sending = false;
  private sent = -1;
  private send: (v: number) => unknown;
  constructor(send: (v: number) => unknown) { this.send = send; }

  set(v: number) { this.listener = v; void this.push(); }
  jump(level: number) { clearInterval(this.timer); this.level = level; void this.push(); }
  to(level: number, seconds: number, shape: (x: number) => number = (x) => x): Promise<void> {
    clearInterval(this.timer);
    const from = this.level, began = Date.now();
    if (seconds <= 0) { this.jump(level); return Promise.resolve(); }
    return new Promise((done) => {
      this.timer = setInterval(() => {
        const x = Math.min(1, (Date.now() - began) / 1000 / seconds);
        this.level = from + (level - from) * shape(x);
        void this.push();
        if (x >= 1) { clearInterval(this.timer); done(); }
      }, 100);
    });
  }
  private async push() {
    if (this.sending) return;
    this.sending = true;
    try {
      for (let v = this.now(); v !== this.sent; v = this.now()) { this.sent = v; await this.send(v); }
    } catch { this.sent = -1; } finally { this.sending = false; }
  }
  private now() { return Math.round(this.listener * this.level * 1000) / 1000; }
}

const loading = new Map<string, Promise<void>>();
/** Third-party players are fetched only once someone actually plays something that needs them. */
export function loadScript(src: string): Promise<void> {
  if (!loading.has(src)) loading.set(src, new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = src; s.async = true; s.onload = () => ok();
    s.onerror = () => { loading.delete(src); s.remove(); no(new Trouble('offline')); };
    document.head.append(s);
  }));
  return loading.get(src)!;
}
