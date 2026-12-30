import { CAPABILITIES, type Transition } from '../../shared/transition.ts';
import type { Analysis, SharedAnalysis, Track } from '../../shared/types.ts';
import { Mixer, type Song } from '../audio/mixer.ts';
import { beatBlend, plainBlend } from '../audio/prepare.ts';
import { slow } from '../audio/work.ts';
import { db } from '../library/db.ts';
import { MissingFile, type Library } from '../library/library.ts';
import { Trouble, type Source, type SourceEvents } from './source.ts';

const RATE = 44100;
/** Bump when the listening changes, so old results are measured again. */
const HEARD = 'v1:';

/** Files on this device and generated demo songs. The only source whose sound the app can touch, so the only one that blends. */
export class LocalSource implements Source {
  readonly id = 'local' as const;
  readonly capabilities = CAPABILITIES.local;
  events: SourceEvents = { ended() {}, trouble() {} };
  /** The incoming song took over in the middle of a blend. */
  onSwitched: (key: string) => void = () => {};
  readonly library: Library;
  private mixer: Mixer | null = null;
  private level = 1;
  private decoded = new Map<string, Promise<AudioBuffer>>();
  private planned = '';
  private paused = false;

  constructor(library: Library) { this.library = library; }

  /** Made on the first press of play, because browsers keep audio off until then. */
  private get deck(): Mixer {
    if (!this.mixer) {
      this.mixer = new Mixer({ switched: (id) => { this.planned = ''; this.onSwitched(id); }, ended: () => this.events.ended() });
      this.mixer.setVolume(this.level);
    }
    return this.mixer;
  }
  unlock() { void this.deck.resume(); }

  async list(input: unknown): Promise<Track[]> { return (await this.library.readFiles(input as File[])).tracks; }

  /** Decodes outside the page's own thread. Keeps three songs at most: a long one takes 100 MB. */
  buffer(key: string): Promise<AudioBuffer> {
    const had = this.decoded.get(key);
    if (had) { this.decoded.delete(key); this.decoded.set(key, had); return had; }
    const p = this.decode(key);
    this.decoded.set(key, p);
    p.catch(() => this.decoded.delete(key));
    for (const k of [...this.decoded.keys()].slice(0, -3)) this.decoded.delete(k);
    return p;
  }

  private async decode(key: string): Promise<AudioBuffer> {
    const ctx = new OfflineAudioContext(2, 1, RATE), demo = this.library.isDemo(key);
    if (demo !== undefined) {
      const ch = await slow({ t: 'demo', index: demo }), b = ctx.createBuffer(2, ch[0]!.length, RATE);
      ch.forEach((c, i) => b.copyToChannel(c, i));
      return b;
    }
    let blob: Blob;
    try { blob = await this.library.get(key); } catch (e) { throw new Trouble(e instanceof MissingFile ? e.kind : 'missing'); }
    try { return await ctx.decodeAudioData(await blob.arrayBuffer()); } catch { throw new Trouble('unreadable'); }
  }

  /** What the app hears in a song. Measured once per song, then remembered by its fingerprint. */
  async analyze(key: string): Promise<{ analysis: Analysis; duration: number }> {
    const had = await db.get<{ analysis: Analysis; duration: number }>('analysis', HEARD + key);
    if (had) return had;
    const b = await this.buffer(key), mono = new Float32Array(b.length);
    let peak = 0;
    for (let c = 0; c < b.numberOfChannels; c++) { const x = b.getChannelData(c); for (let i = 0; i < x.length; i++) { const v = x[i]!; mono[i]! += v / b.numberOfChannels; if (v > peak) peak = v; else if (-v > peak) peak = -v; } }
    const heard = { analysis: await slow({ t: 'analyze', mono, peak }, [mono.buffer]), duration: b.duration };
    void db.put('analysis', HEARD + key, heard);
    return heard;
  }

  async prepare(track: Track) { await this.buffer(track.key); }

  private async song(track: Track): Promise<Song> {
    const buffer = await this.buffer(track.key);
    return { id: track.key, buffer, gainDb: track.analysis?.gainDb ?? 0 };
  }

  async play(track: Track, { fadeIn }: { fadeIn: number }) {
    const song = await this.song(track);
    this.paused = false; this.planned = '';
    await this.deck.resume();
    this.deck.start(song, 0, Math.max(0.02, fadeIn));
  }

  /** Lines up a blend from what's playing into another local song. False if it's too late for it. */
  async blendInto(from: Track, to: Track, t: Transition, fadeSeconds: number): Promise<boolean> {
    const [a, song] = [await this.buffer(from.key), await this.song(to)];
    const blend = t.mode === 'beatmatch' && t.beat && from.analysis && to.analysis
      ? await beatBlend(this.deck.ctx, a, from.analysis as SharedAnalysis, song.buffer, to.analysis as SharedAnalysis, t.beat) : plainBlend(a, song.buffer, fadeSeconds);
    if (this.deck.current !== from.key || !this.deck.plan(song, blend)) return false;
    this.planned = to.key;
    return true;
  }
  cancelBlend() { if (this.planned) { this.mixer?.unplan(); this.planned = this.mixer?.blendIn == null ? '' : this.planned; } }
  get blending() { return this.mixer?.blending ?? false; }

  pause() { this.paused = true; void this.mixer?.pause(); }
  resume() { this.paused = false; void this.mixer?.resume(); }
  seek(s: number) { this.planned = ''; this.mixer?.seek(s); }
  volume(v: number) { this.level = v; this.mixer?.setVolume(v); }
  fadeOut(seconds: number) {
    if (!this.mixer?.playing) return Promise.resolve();
    this.mixer.fadeOut(seconds);
    return new Promise<void>((r) => setTimeout(r, seconds * 1000));
  }
  stop() { this.planned = ''; this.mixer?.stop(); }
  get head() { const m = this.mixer; return { position: m?.position ?? 0, duration: m?.length ?? 0, playing: !!m?.playing && !this.paused }; }
}
