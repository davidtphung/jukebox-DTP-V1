import { bassSwap, curve, equalPower, trebleSwap } from '../../shared/crossfade.ts';

export interface Song { id: string; buffer: AudioBuffer; gainDb: number }

/** How two songs overlap. `a` and `b` are the stretched overlap, or null to use the recordings as they are. */
export interface Blend {
  seconds: number;
  aStart: number; bStart: number; bEnd: number;
  a: AudioBuffer | null; b: AudioBuffer | null;
  /** Beats in the blend. 0 is a plain crossfade, with no bass swap. */
  beats: number;
}

/** Whole samples only. A join half a sample off would be heard as a faint click. */
export const whole = (t: number, sr = 44100) => Math.round(t * sr) / sr;
const amp = (dB: number) => 10 ** (dB / 20);

/** One song's way to the speakers: bass shelf, treble shelf, level. At 0 dB the shelves change nothing. */
class Deck {
  readonly song: Song;
  readonly level: GainNode;
  private low: BiquadFilterNode;
  private high: BiquadFilterNode;
  private playing: AudioBufferSourceNode[] = [];

  constructor(ctx: BaseAudioContext, song: Song, out: AudioNode) {
    this.song = song;
    this.low = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 220 });
    this.high = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 3500 });
    this.level = new GainNode(ctx);
    const trim = new GainNode(ctx, { gain: amp(song.gainDb) });
    this.low.connect(this.high).connect(trim).connect(this.level).connect(out);
  }
  /** Plays part of a buffer. `until` is an exact stop, so pieces can be joined to the sample. */
  piece(buffer: AudioBuffer, at: number, from: number, until?: number) {
    const s = new AudioBufferSourceNode(this.level.context, { buffer });
    s.connect(this.low);
    s.start(at, from);
    if (until !== undefined) s.stop(until);
    this.playing.push(s);
    return s;
  }
  /** Stops pieces that haven't begun, and any stop that was planned for the one that has. */
  hush() {
    for (const s of this.playing) { s.onended = null; try { s.stop(); } catch { /* never started */ } s.disconnect(); }
    this.playing = [];
    for (const p of [this.level.gain, this.low.gain, this.high.gain]) p.cancelScheduledValues(0);
    this.level.gain.value = 1; this.low.gain.value = 0; this.high.gain.value = 0;
  }
  get last() { return this.playing.at(-1); }
  close() { this.hush(); this.level.disconnect(); }

  /** Moves level, bass and treble through the blend. */
  shape(side: 'in' | 'out', at: number, seconds: number, beats: number) {
    const set = (p: AudioParam, f: (x: number) => number) => p.setValueCurveAtTime(curve(f), at, seconds);
    set(this.level.gain, (x) => equalPower(x)[side]);
    if (beats) { set(this.low.gain, (x) => bassSwap(x, beats)[side]); set(this.high.gain, (x) => trebleSwap(x)[side]); }
  }
}

/** Puts a blend on the clock. Works in a live or an offline context, so the result can be rendered and checked. */
export function scheduleBlend(a: Deck, b: Deck, blend: Blend, at: number) {
  const end = at + blend.seconds;
  a.piece(blend.a ?? a.song.buffer, at, blend.a ? 0 : blend.aStart, end);
  b.piece(blend.b ?? b.song.buffer, at, blend.b ? 0 : blend.bStart, end);
  a.shape('out', at, blend.seconds, blend.beats);
  b.shape('in', at, blend.seconds, blend.beats);
  return b.piece(b.song.buffer, end, blend.bEnd);
}

export const makeDeck = (ctx: BaseAudioContext, song: Song, out: AudioNode) => new Deck(ctx, song, out);

export interface MixerEvents {
  /** The incoming song has taken over: halfway through the blend. */
  switched(id: string): void;
  ended(id: string): void;
}

/** Plays local songs and blends them. Only ever holds the song that's on and the one that's next. */
export class Mixer {
  readonly ctx: AudioContext;
  private master: GainNode;
  private events: MixerEvents;
  private now: Deck | null = null;
  /** The recording's position `from` sounded at context time `at`. */
  private from = 0;
  private at = 0;
  private next: { deck: Deck; blend: Blend; at: number } | null = null;
  /** Set while the incoming song is still inside its blend, where time doesn't pass at its own rate. */
  private inside: { at: number; blend: Blend; out: Deck } | null = null;
  private timer = 0;

  constructor(events: MixerEvents) {
    this.events = events;
    this.ctx = new AudioContext({ sampleRate: 44100, latencyHint: 'playback' });
    // Two songs at once can peak above full scale. A little room and a fast limiter catch that.
    const limiter = new DynamicsCompressorNode(this.ctx, { threshold: -2, knee: 0, ratio: 20, attack: 0.002, release: 0.12 });
    this.master = new GainNode(this.ctx);
    this.master.connect(limiter).connect(this.ctx.destination);
  }

  get playing() { return !!this.now && this.ctx.state === 'running'; }
  get length() { return this.now?.song.buffer.duration ?? 0; }
  get current() { return this.now?.song.id ?? null; }
  get position() {
    if (!this.now) return 0;
    const t = this.ctx.currentTime;
    if (this.inside) {
      const { at, blend } = this.inside, x = (t - at) / blend.seconds;
      if (x < 1) return blend.bStart + x * (blend.bEnd - blend.bStart);
    }
    return Math.min(this.now.song.buffer.duration, Math.max(0, this.from + t - this.at));
  }
  /** Seconds until the planned blend begins, or null. */
  get blendIn() { return this.next ? this.next.at - this.ctx.currentTime : null; }
  get blending() { return !!this.next && this.next.at <= this.ctx.currentTime + 0.05; }

  setVolume(v: number) { this.master.gain.setTargetAtTime(v * v * 0.8, this.ctx.currentTime, 0.02); }
  resume() { return this.ctx.resume(); }
  /** Stops the clock, so a planned blend waits too. */
  pause() { return this.ctx.suspend(); }

  /** Starts a song by itself. */
  start(song: Song, from = 0, fadeIn = 0.02) {
    this.stop();
    this.now = makeDeck(this.ctx, song, this.master);
    this.run(from, fadeIn);
  }

  private run(from: number, fadeIn = 0.02) {
    const deck = this.now!, at = whole(this.ctx.currentTime + 0.04);
    this.from = from = whole(from); this.at = at; this.inside = null;
    const s = deck.piece(deck.song.buffer, at, from);
    deck.level.gain.setValueAtTime(0, at);
    deck.level.gain.linearRampToValueAtTime(1, at + fadeIn);
    s.onended = () => this.finish(deck);
    this.tick();
  }

  private finish(deck: Deck) {
    if (this.now !== deck || this.next) return;
    const id = deck.song.id;
    this.stop();
    this.events.ended(id);
  }

  /** Plans the way into the next song. False when it's already too late for this blend. */
  plan(song: Song, blend: Blend): boolean {
    this.unplan();
    const deck = this.now;
    if (!deck || this.inside && this.ctx.currentTime < this.inside.at + this.inside.blend.seconds) return false;
    const at = whole(this.at + blend.aStart - this.from);
    if (at < this.ctx.currentTime + 0.1) return false;
    // Hand over from the running recording to the prepared overlap on the exact sample.
    const incoming = makeDeck(this.ctx, song, this.master);
    deck.last!.stop(at);
    scheduleBlend(deck, incoming, blend, at).onended = () => this.finish(incoming);
    this.next = { deck: incoming, blend, at };
    return true;
  }

  /** Forgets the planned blend and lets the current song run on. */
  unplan() {
    if (!this.next || this.blending) return;
    const deck = this.now!, position = this.position;
    this.next.deck.close();
    this.next = null;
    deck.hush();
    this.run(position);
  }

  seek(position: number) {
    if (!this.now) return;
    if (this.next) { this.next.deck.close(); this.next = null; }
    if (this.inside) { this.inside.out.close(); this.inside = null; }
    this.now.hush();
    this.run(Math.max(0, Math.min(position, this.now.song.buffer.duration - 0.2)));
  }

  /** Ramps this song down, for a change to something that can't overlap. */
  fadeOut(seconds: number) {
    const g = this.now?.level.gain, t = this.ctx.currentTime;
    if (!g) return;
    g.cancelScheduledValues(t);
    g.setValueCurveAtTime(curve((x) => (1 - x) ** 1.6), t, seconds);
  }

  stop() {
    clearInterval(this.timer);
    this.now?.close(); this.next?.deck.close(); this.inside?.out.close();
    this.now = this.next = this.inside = null;
  }

  private tick() {
    clearInterval(this.timer);
    this.timer = window.setInterval(() => {
      const t = this.ctx.currentTime;
      if (this.next && t >= this.next.at + this.next.blend.seconds / 2) {
        const { deck, blend, at } = this.next, out = this.now!;
        this.now = deck; this.next = null;
        this.inside = { at, blend, out };
        this.from = blend.bEnd; this.at = at + blend.seconds;
        this.events.switched(deck.song.id);
      }
      if (this.inside && t >= this.inside.at + this.inside.blend.seconds + 0.1) { this.inside.out.close(); this.inside = null; }
    }, 60);
  }
}
