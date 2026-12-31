import { CAPABILITIES } from '../../shared/transition.ts';
import type { Capabilities, Track } from '../../shared/types.ts';
import { loadScript, Trouble, VolumeFader, type Source, type SourceEvents } from './source.ts';

/** iPhones and iPads leave volume to the buttons on the side, so a fade can't be done from code there. */
export const volumeIsFixed = (ua = navigator.userAgent, touch = navigator.maxTouchPoints) => /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1);

const ready = async (): Promise<any> => {
  const w = window as any;
  if (w.YT?.Player) return w.YT;
  const up = new Promise<void>((ok) => { const was = w.onYouTubeIframeAPIReady; w.onYouTubeIframeAPIReady = () => { was?.(); ok(); }; });
  await loadScript('https://www.youtube.com/iframe_api');
  await up;
  return w.YT;
};

/**
 * The videos in a playlist, in order, 200 at most. YouTube's player lists them once it has the playlist lined up,
 * with no API key. The player has to be on screen to be used, so it shows for the second this takes. Nothing plays.
 */
export async function readPlaylist(list: string): Promise<string[]> {
  const card = document.createElement('div'), mount = document.createElement('div'), text = document.createElement('p');
  card.className = 'reader'; card.popover = 'manual'; card.setAttribute('role', 'status');
  text.textContent = 'Reading the playlist'; card.append(text, mount); document.body.append(card);
  // Above everything, including an open sheet.
  card.showPopover?.();
  let player: any, timer = 0;
  const late = new Promise<never>((_, no) => { timer = window.setTimeout(() => no(new Trouble('offline')), 20_000); });
  const read = async () => {
    const YT = await ready();
    return new Promise<string[]>((ok, no) => {
      const look = () => { const ids: unknown = player.getPlaylist?.(); if (Array.isArray(ids) && ids.length) ok(ids.map(String)); return Array.isArray(ids) && ids.length > 0; };
      player = new YT.Player(mount, {
        width: 320, height: 200, playerVars: { listType: 'playlist', list, playsinline: 1, origin: location.origin },
        events: {
          onReady: () => { if (!look()) player.cuePlaylist({ listType: 'playlist', list }); },
          onStateChange: look,
          // Also said about a first video that can't be embedded, when the rest of the list is fine.
          onError: () => { if (!look()) no(new Trouble('youtube-gone')); },
        },
      });
      const frame = card.querySelector('iframe'); if (frame) frame.title = 'YouTube player, reading the playlist';
    });
  };
  try { return await Promise.race([read(), late]); } finally { clearTimeout(timer); try { player?.destroy?.(); } catch { /* already gone */ } card.remove(); }
}

/**
 * YouTube's own player, on screen the whole time it plays, with nothing on top of it. The app asks it to
 * play, pause and change volume, and never touches the sound itself.
 */
export class YouTubeSource implements Source {
  readonly id = 'youtube' as const;
  readonly capabilities: Capabilities = { ...CAPABILITIES.youtube, fade: !volumeIsFixed() };
  events: SourceEvents = { ended() {}, trouble() {} };
  /** The screen puts an element here whenever a video is on. */
  private stage: { get(): Promise<HTMLElement> };
  private player: any = null;
  private host: HTMLElement | null = null;
  private fader = new VolumeFader((v) => this.player?.setVolume?.(Math.round(v * 100)));

  constructor(stage: { get(): Promise<HTMLElement> }) { this.stage = stage; }

  /** Links are looked up by the room. See readPlaylist for the part only a browser can do. */
  async list(): Promise<Track[]> { return []; }
  async prepare() { await ready(); }

  async play(track: Track, { fadeIn }: { fadeIn: number }) {
    const YT = await ready(), stage = await this.stage.get(), videoId = track.key.slice(8);
    this.fader.jump(fadeIn && this.capabilities.fade ? 0 : 1);
    if (this.player && this.host?.isConnected && stage.contains(this.host)) this.player.loadVideoById(videoId);
    else {
      this.player?.destroy?.();
      this.host = document.createElement('div');
      stage.replaceChildren(this.host);
      const mount = document.createElement('div');
      this.host.append(mount);
      await new Promise<void>((ok) => {
        this.player = new YT.Player(mount, {
          videoId, width: '100%', height: '100%', playerVars: { autoplay: 1, playsinline: 1, rel: 0, origin: location.origin },
          events: {
            onReady: () => ok(),
            onStateChange: (e: { data: number }) => { if (e.data === 0) this.events.ended(); },
            onError: (e: { data: number }) => { ok(); this.events.trouble(new Trouble(e.data === 101 || e.data === 150 ? 'youtube-blocked' : e.data === 100 ? 'youtube-gone' : 'unplayable')); },
          },
        });
      });
      const frame = this.player.getIframe?.() as HTMLIFrameElement | undefined;
      if (frame) frame.title = `YouTube player, ${track.title}`;
      this.player.playVideo?.();
    }
    if (fadeIn && this.capabilities.fade) void this.fader.to(1, fadeIn);
  }

  pause() { this.player?.pauseVideo?.(); }
  resume() { this.player?.playVideo?.(); }
  seek(s: number) { this.player?.seekTo?.(s, true); }
  volume(v: number) { this.fader.set(v); }
  fadeOut(seconds: number) { return this.capabilities.fade ? this.fader.to(0, seconds, (x) => 1 - (1 - x) ** 1.6) : Promise.resolve(); }
  stop() { try { this.player?.destroy?.(); } catch { /* already gone */ } this.player = null; this.host?.remove(); this.host = null; }
  get head() {
    const p = this.player;
    return { position: p?.getCurrentTime?.() ?? 0, duration: p?.getDuration?.() ?? 0, playing: [1, 3].includes(p?.getPlayerState?.()) };
  }
}
