import { useEffect, useMemo, useRef, useState } from 'react';
import type { TroubleKind } from '../sources/source.ts';
import { library, type Session } from '../session.ts';
import { useStore } from '../store.ts';
import { Art, attempt, clock, SourceBadge, spoken, State } from './bits.tsx';
import { DottedMarble } from './brand.tsx';
import { CoverFlow, type FlowSong } from './CoverFlow.tsx';
import { here, hostOf, useHead, useMe, useQueue, useRoom, useRoomState } from './hooks.ts';
import { Icon, type IconName } from './icons.tsx';
import { votesNeeded } from '../../shared/sequencer.ts';

/** Songs played, playing and waiting, in one row of covers. */
export function useFlow(s: Session): { songs: FlowSong[]; now: number } {
  const st = useRoomState(s), lines = useQueue(s);
  return useMemo(() => {
    const past = st.history.slice(-12).map((h, n) => ({ id: `past-${st.history.length - Math.min(12, st.history.length) + n}`, track: h.track }));
    const songs = [...past, ...(st.now ? [{ id: st.now.id, track: st.now.track, playing: true }] : []), ...lines.map((l) => ({ id: l.item.id, track: l.item.track }))];
    return { songs, now: Math.min(past.length, Math.max(0, songs.length - 1)) };
  }, [st.history, st.now, lines]);
}

export function Position({ s, disabled }: { s: Session; disabled?: boolean }) {
  const h = useHead(s), [draft, set] = useState<number | null>(null), at = draft ?? h.position, keyed = useRef(0);
  const commit = (v: number | null) => { if (v !== null) s.player.seek(v); set(null); };
  return <><span className="mono quiet time">{clock(at)}</span>
    <input type="range" className="range" aria-label="Position" min={0} max={Math.max(1, Math.round(h.duration))} step={1} value={Math.round(at)} disabled={disabled || !h.duration} style={{ '--at': `${h.duration ? (at / h.duration) * 100 : 0}%` } as React.CSSProperties}
      aria-valuetext={`${spoken(at)} of ${spoken(h.duration)}`} onChange={(e) => set(Number(e.target.value))} onPointerUp={() => commit(draft)} onBlur={() => commit(draft)}
      onKeyDown={(e) => { const d = { ArrowLeft: -5, ArrowRight: 5, ArrowDown: -5, ArrowUp: 5, PageDown: -30, PageUp: 30 }[e.key]; if (d === undefined || e.shiftKey) return; e.preventDefault(); const v = Math.max(0, Math.min(h.duration, at + d)); set(v); clearTimeout(keyed.current); keyed.current = window.setTimeout(() => commit(v), 300); }} />
    <span className="mono quiet time">-{clock(Math.max(0, h.duration - at))}</span></>;
}

export function Controls({ s }: { s: Session }) {
  const p = useStore(s.player, (v) => v.status), volume = useStore(s.player, (v) => v.volume), now = useRoomState(s).now, [was, setWas] = useState(0.8);
  const on = p === 'playing' || p === 'loading';
  return <div className="controls" role="group" aria-label="Player">
    <button className="icon-btn" aria-label="Back to the start" disabled={!now} onClick={() => s.player.seek(0)}><Icon name="skip-back" size={20} solid /></button>
    <button className="icon-btn solid pp" aria-label={on ? 'Pause' : 'Play'} onClick={() => { s.arm(); s.player.toggle(); }}><Icon name={p === 'loading' ? 'loader-circle' : on ? 'pause' : 'play'} size={20} solid={p !== 'loading'} /></button>
    <button className="icon-btn" aria-label="Next" disabled={!now} onClick={() => void s.player.skip()}><Icon name="skip-forward" size={20} solid /></button>
    <span className="row grow track" style={{ gap: 6 }}><Position s={s} disabled={p === 'idle' || p === 'trouble'} /></span>
    <span className="vol"><button className="icon-btn" aria-label={volume ? 'Mute' : 'Sound on'} onClick={() => { if (volume) setWas(volume); s.setVolume(volume ? 0 : was); }}><Icon name={volume ? 'volume-2' : 'volume-x'} /></button>
      <input type="range" className="range" aria-label="Volume" min={0} max={100} step={5} value={Math.round(volume * 100)} aria-valuetext={`${Math.round(volume * 100)} percent`} style={{ '--at': `${volume * 100}%` } as React.CSSProperties} onChange={(e) => s.setVolume(Number(e.target.value) / 100)} /></span>
  </div>;
}

/** What a guest can do about the song that's on. */
export function Votes({ s }: { s: Session }) {
  const st = useRoomState(s), me = useMe(s), guests = Object.values(st.members).filter((m) => m.online && m.role === 'guest').length, voted = st.votes.includes(me.id), mine = st.thumbs[me.id];
  if (!st.now) return null;
  return <div className="controls" role="group" aria-label="Your say">
    <button className="btn line grow" style={{ maxWidth: 240 }} aria-pressed={voted} onClick={() => void attempt(s.client.ask({ t: 'voteSkip' }))}><Icon name="vote" />{voted ? 'Voted' : 'Vote to skip'}, {st.votes.length} of {votesNeeded(guests, st.settings.skipShare)}</button>
    <button className="icon-btn" aria-label="I liked that change" aria-pressed={mine === 1} onClick={() => void attempt(s.client.ask({ t: 'thumb', up: 1 }))}><Icon name="thumbs-up" /></button>
    <button className="icon-btn" aria-label="I didn't like that change" aria-pressed={mine === -1} onClick={() => void attempt(s.client.ask({ t: 'thumb', up: -1 }))}><Icon name="thumbs-down" /></button>
  </div>;
}

type Act = { label: string; run?(): void; href?: string };
/** What went wrong with the song that's on, and what can be done about it. */
function TroubleCard({ s }: { s: Session }) {
  const trouble = useStore(s.player, (v) => v.trouble), now = useRoomState(s).now, soon = useQueue(s).some((l) => !l.item.upload) ? ' The next song starts in a moment.' : '';
  if (!trouble || !now) return null;
  const title = now.track.title, skip: Act = { label: 'Skip it', run: () => void s.player.skip() }, retry = () => s.player.retry();
  const connect = () => void s.spotify.auth.begin(here());
  const all: Record<TroubleKind, [IconName, string, string, Act[]]> = {
    permission: ['folder-open', 'Open your music folder again?', `Your browser asks each time you come back. ${title} is in a folder on this device.`, [{ label: 'Open folder', run: () => void library.unlock().then((ok) => { if (ok) { s.hearAgain(); retry(); } }) }, skip]],
    denied: ['lock', 'Folder access is off', 'Your browser said no to that folder. You can still pick files one at a time.', [skip]],
    missing: ['file-headphone', 'This file has gone', `${title} was moved, or was picked before this page was reloaded.${soon}`, [skip]],
    unreadable: ['file-headphone', "This file won't play", `${title} isn't a kind this browser can open. MP3, M4A, FLAC, OGG and WAV work.`, [skip]],
    'not-connected': ['disc-3', 'Connect Spotify to play this', `${title} is on Spotify. It plays through your own account, on this device.`, [{ label: 'Connect Spotify', run: connect }, skip]],
    'signed-out': ['triangle-alert', 'Spotify signed you out', 'Sign in again and this song carries on.', [{ label: 'Sign in again', run: connect }, skip]],
    premium: ['lock', 'This needs Spotify Premium', 'Spotify only lets Premium accounts play in other apps. Your other songs still work.', [skip, { label: 'Switch account', run: () => { s.spotify.disconnect(); connect(); } }]],
    unplayable: ['triangle-alert', "That song wouldn't play", `${title} isn't available right now.${soon}`, [skip]],
    // YouTube gives one answer for both, so this can't say which it was.
    'youtube-blocked': ['square-play', "YouTube won't play this here", `Its owner may keep it on YouTube, or YouTube wants you to sign in there first.${soon}`, [{ label: 'Try again', run: retry }, skip, { label: 'Open on YouTube', href: now.track.link }]],
    'youtube-gone': ['square-play', 'This video is gone', `It was removed or made private.${soon}`, [skip]],
    offline: ['wifi-off', "Can't reach the player", 'The connection dropped before this song could load.', [{ label: 'Try again', run: retry }, skip]],
  };
  const [icon, head, text, acts] = all[trouble.kind];
  return <State icon={icon} title={head} acts={acts} focus>{text}</State>;
}

export function NowPlaying({ s, files, demo }: { s: Session; files(): void; demo(): void }) {
  const st = useRoomState(s), me = useMe(s), player = useRoom(s, (v) => v.player), online = useRoom(s, (v) => v.playerOnline), { songs, now } = useFlow(s), trouble = useStore(s.player, (v) => v.trouble), playing = useHead(s).playing;
  const [at, set] = useState(now), idle = useRef(0), host = me.role === 'host', hostName = hostOf(st), left = useHead(s);
  useEffect(() => set(now), [now, st.now?.id]);
  const move = (i: number) => { set(i); clearTimeout(idle.current); idle.current = window.setTimeout(() => set(now), 8000); };
  useEffect(() => () => clearTimeout(idle.current), []);
  const song = songs[Math.min(at, songs.length - 1)], video = player && st.now?.track.source === 'youtube';

  if (!song) return <><div style={{ paddingTop: 20 }}><DottedMarble on={playing} /></div><State icon="list-music" title="Nothing playing yet" acts={[{ label: 'Try the demo songs', run: demo }, { label: 'Choose files', run: files }]}>Paste a link, choose files, or try the demo songs.</State></>;
  return <>
    {player && trouble ? <TroubleCard s={s} /> : <>
      {!host && st.now && <div className="phone-only" style={{ width: '100%', placeItems: 'stretch' }}><div className="row" style={{ padding: '8px 0 12px' }}><span style={{ width: 72, height: 72, flex: 'none' }}><Art track={st.now.track} className="small-art" /></span>
        <div className="clip"><p className="small quiet">{online ? `Playing on ${hostName}'s speaker` : `Waiting for ${hostName}`}</p><strong className="clip" style={{ fontSize: '1.0625rem', display: 'block' }}>{st.now.track.title}</strong><p className="small quiet clip">{st.now.track.artist}{left.duration ? `, ${clock(left.duration - left.position)} left` : ''}</p></div></div></div>}
      {!video && <div className={host ? '' : 'wide-only'}><CoverFlow songs={songs} at={Math.min(at, songs.length - 1)} move={move} open={(i) => document.querySelector<HTMLElement>(`[data-song="${songs[i]?.id}"]`)?.focus()} />
        <div className="title"><h2 className="clip">{song.track.title}</h2><div className="meta">{song.track.artist && <span>{song.track.artist}</span>}{song.track.analysis?.camelot && <span>Key {song.track.analysis.camelot}</span>}{!!song.track.analysis?.bpm && <span>{Math.round(song.track.analysis.bpm)} BPM</span>}<SourceBadge track={song.track} link />{st.now && !song.playing && <span>{st.now.track.title} is on now</span>}</div></div></div>}
      {video && <div className="title" style={{ minHeight: 0 }}><h2 className="clip">{st.now!.track.title}</h2><div className="meta"><span>{st.now!.track.artist}</span><SourceBadge track={st.now!.track} link /></div></div>}
    </>}
    {player ? <Controls s={s} /> : host ? <State icon="speaker" title={online ? 'Playing on another device' : 'No device is playing'} acts={[{ label: 'Play here instead', run: () => { s.local.unlock(); void attempt(s.client.ask({ t: 'claimPlayer' })); } }, ...(st.now && online ? [{ label: 'Skip this song', run: () => void attempt(s.client.ask({ t: 'voteSkip' })) }] : [])]}>One device at a time makes the sound.</State> : <Votes s={s} />}
  </>;
}
