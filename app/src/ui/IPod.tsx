import { useEffect, useRef, useState } from 'react';
import { queueOf } from '../../shared/sequencer.ts';
import type { Session } from '../session.ts';
import { useStore } from '../store.ts';
import { Art, attempt, calm, clock, count, facts, toast } from './bits.tsx';
import { CoverFlow } from './CoverFlow.tsx';
import { useHead, useMe, useQueue, useRoom, useRoomState } from './hooks.ts';
import { Icon } from './icons.tsx';
import { useFlow } from './NowPlaying.tsx';

type Screen = 'menu' | 'flow' | 'now' | 'queue' | 'options';
const DETENT = 24;

/** Click sound and vibration, one switch. Off when the device asks for less motion. */
export const feel = {
  get on() { const v = localStorage.getItem('jukebox:click'); return v ? v === '1' : !calm(); },
  set on(v: boolean) { localStorage.setItem('jukebox:click', v ? '1' : '0'); },
};
let ctx: AudioContext | null = null;
function tick() {
  if (!feel.on) return;
  navigator.vibrate?.(4);
  ctx ??= new AudioContext();
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
  o.type = 'square'; o.frequency.value = 1900; g.gain.setValueAtTime(0.03, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.015);
}

/** The click wheel. A finger going round scrolls, the four sides are buttons, and the same things work from a keyboard. */
export function Wheel({ turn, press, select, hold, at, max, text }: { turn(n: number): void; press(b: 'menu' | 'prev' | 'next' | 'play'): void; select(): void; hold(d: -1 | 1): void; at: number; max: number; text: string }) {
  const ref = useRef<HTMLDivElement>(null), drag = useRef<{ last: number; sum: number; moved: boolean } | null>(null), held = useRef<{ t: number; fired: boolean }>({ t: 0, fired: false });
  const angle = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return (Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180) / Math.PI; };
  const step = (n: number) => { tick(); turn(n); };
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    const a = angle(e), by = ((a - d.last + 540) % 360) - 180; d.last = a; d.sum += by;
    if (!d.moved && Math.abs(d.sum) > 10) { d.moved = true; clearInterval(held.current.t); ref.current!.setPointerCapture(e.pointerId); }
    if (d.moved) { const n = Math.trunc(d.sum / DETENT); if (n) { d.sum -= n * DETENT; step(n); } }
  };
  const guard = (f: () => void) => () => { if (drag.current?.moved || held.current.fired) { held.current.fired = false; return; } tick(); f(); };
  const start = (d: -1 | 1) => () => { held.current.fired = false; clearInterval(held.current.t); held.current.t = window.setInterval(() => { held.current.fired = true; hold(d); }, 400); };
  const stop = () => clearInterval(held.current.t);
  useEffect(() => stop, []);
  return <div className="wheel" ref={ref} role="group" aria-label="Click wheel"
    onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('.sel')) drag.current = { last: angle(e), sum: 0, moved: false }; }} onPointerMove={move} onPointerUp={() => { stop(); const d = drag.current; setTimeout(() => { if (drag.current === d) drag.current = null; }, 0); }} onPointerCancel={() => { stop(); drag.current = null; }}>
    <div role="slider" tabIndex={0} aria-label="Scroll" aria-valuemin={0} aria-valuemax={Math.max(0, max)} aria-valuenow={at} aria-valuetext={text}
      onKeyDown={(e) => { const n = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 5, PageUp: -5 }[e.key]; if (n) { e.preventDefault(); step(n); } else if (e.key === 'Enter') { e.preventDefault(); tick(); select(); } }} />
    <button className="m" onClick={guard(() => press('menu'))}>MENU</button>
    <button className="p" aria-label="Previous" onPointerDown={start(-1)} onPointerUp={stop} onPointerLeave={stop} onClick={guard(() => press('prev'))}><Icon name="skip-back" size={20} solid /></button>
    <button className="n" aria-label="Next" onPointerDown={start(1)} onPointerUp={stop} onPointerLeave={stop} onClick={guard(() => press('next'))}><Icon name="skip-forward" size={20} solid /></button>
    <button className="pp" aria-label="Play or pause" onClick={guard(() => press('play'))}><Icon name="play" size={16} solid /><Icon name="pause" size={16} solid /></button>
    <button className="sel" aria-label="Select" onClick={() => { tick(); select(); }} />
  </div>;
}

export function IPod({ s, leave, add }: { s: Session; leave(): void; add(): void }) {
  const st = useRoomState(s), me = useMe(s), player = useRoom(s, (v) => v.player), status = useStore(s.player, (v) => v.status), volume = useStore(s.player, (v) => v.volume), lines = useQueue(s), { songs, now } = useFlow(s), head = useHead(s);
  const [screen, setScreen] = useState<Screen>('menu'), [at, setAt] = useState<Record<Screen, number>>({ menu: 0, flow: now, now: 0, queue: 0, options: 0 }), [scrub, setScrub] = useState<number | null>(null), [, again] = useState(0), timer = useRef(0);
  const here = Object.values(st.members).filter((m) => m.online).length;
  useEffect(() => { if (screen === 'flow') setAt((a) => ({ ...a, flow: now })); }, [screen]);
  // Opens where the last wheel turn left off, so it can be used at once from the keyboard.
  useEffect(() => { document.querySelector<HTMLElement>('.wheel [role=slider]')?.focus({ preventScroll: true }); }, []);
  const go = (x: Screen) => { setScrub(null); setScreen(x); };
  const menu: [string, () => void][] = [['Now Playing', () => go('now')], ['Cover Flow', () => go('flow')], ['Up Next', () => go('queue')], ['Add Songs', add], ['Settings', () => go('options')], ['Room View', leave]];
  const options: [string, () => void][] = [[`Clicks: ${feel.on ? 'On' : 'Off'}`, () => { feel.on = !feel.on; again((n) => n + 1); }], ...(me.role === 'host' ? [[`Flow Mode: ${st.settings.mode === 'flow' ? 'On' : 'Off'}`, () => void attempt(s.client.ask({ t: 'settings', patch: { mode: st.settings.mode === 'flow' ? 'fair' : 'flow' } }))] as [string, () => void]] : [])];
  const rows: string[] = screen === 'menu' ? menu.map((m) => m[0]) : screen === 'options' ? options.map((o) => o[0]) : screen === 'queue' ? lines.map((l) => l.item.track.title) : [];
  const size = screen === 'flow' ? songs.length : rows.length, i = Math.max(0, Math.min(size - 1, at[screen]));

  const turn = (n: number) => {
    if (screen !== 'now') return setAt((a) => ({ ...a, [screen]: Math.max(0, Math.min(size - 1, i + n)) }));
    if (!player) return;
    if (scrub === null) return s.setVolume(volume + n * 0.05);
    const to = Math.max(0, Math.min(head.duration, scrub + n * 5)); setScrub(to);
    clearTimeout(timer.current); timer.current = window.setTimeout(() => { s.player.seek(to); setScrub(null); }, 700);
  };
  const select = () => {
    if (screen === 'menu') menu[i]?.[1](); else if (screen === 'options') options[i]?.[1]();
    else if (screen === 'now') { if (player) setScrub(scrub === null ? head.position : null); }
    else if (screen === 'flow') { if (songs[i]?.playing) go('now'); else bring(songs[i]?.id); } else bring(lines[i]?.item.id);
  };
  const bring = (id?: string) => { const item = id && queueOf(s.client.value.state!).find((x) => x.id === id); if (!item) return; if (me.role === 'host') void attempt(s.client.ask({ t: 'playNext', id: item.id }), `${item.track.title} plays next.`); else toast('Only the host can change what plays next.'); };
  const press = (b: 'menu' | 'prev' | 'next' | 'play') => {
    if (b === 'menu') return screen === 'menu' ? leave() : go('menu');
    if (player) { s.arm(); if (b === 'play') s.player.toggle(); else if (b === 'next') void s.player.skip(); else s.player.seek(0); return; }
    if (b === 'next') void attempt(s.client.ask({ t: 'voteSkip' }), me.role === 'host' ? undefined : 'Your vote to skip is in.'); else toast('The music is on another device.');
  };
  const hold = (d: -1 | 1) => { if (player) s.player.seek(Math.max(0, Math.min(head.duration - 1, s.player.head.position + d * 5))); };
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey && !e.altKey && !document.querySelector('dialog[open]') && localStorage.getItem('jukebox:letters') !== '0') press('menu'); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); });

  const text = screen === 'now' ? (scrub !== null ? `Position ${clock(scrub)}` : `Volume ${Math.round(volume * 100)} percent`) : screen === 'flow' ? songs[i]?.track.title ?? 'No songs' : rows[i] ?? 'Nothing waiting';
  const top = Math.max(0, Math.min(i - 3, rows.length - 7)), t = st.now?.track, shown = scrub ?? head.position;
  return <div className="ipod">
    <section className="lcd" aria-label="iPod screen">
      <header><span>{(player ? status === 'playing' : head.playing) ? <Icon name="play" size={13} solid /> : <Icon name="pause" size={13} solid />}</span><span className="clip">{{ menu: st.name, flow: 'Cover Flow', now: 'Now Playing', queue: 'Up Next', options: 'Settings' }[screen]}</span><span>{here} here</span></header>
      {(screen === 'menu' || screen === 'queue' || screen === 'options') && (rows.length ? <ul role="listbox" aria-label={screen === 'queue' ? 'Up next' : 'Menu'}>{rows.slice(top, top + 7).map((r, n) => <li key={top + n} role="option" aria-selected={top + n === i} onClick={() => { setAt((a) => ({ ...a, [screen]: top + n })); if (screen !== 'queue') (screen === 'menu' ? menu : options)[top + n]?.[1](); }}><span className="clip">{r}</span>{screen === 'menu' && <Icon name="chevron-right" size={16} />}{screen === 'queue' && <span className="mono">{clock(lines[top + n]!.item.track.duration)}</span>}</li>)}</ul> : <p className="center" style={{ margin: 'auto' }}>Nothing is waiting.</p>)}
      {screen === 'flow' && (songs.length ? <><CoverFlow songs={songs} at={i} move={(n) => setAt((a) => ({ ...a, flow: n }))} open={select} size={0.66} /><div className="center"><strong className="clip" style={{ display: 'block' }}>{songs[i]!.track.title}</strong><span className="clip small quiet">{songs[i]!.track.artist}</span></div></> : <p className="center" style={{ margin: 'auto' }}>No songs yet.</p>)}
      {screen === 'now' && (t ? <><div className="now"><Art track={t} /><div className="clip"><strong className="clip" style={{ display: 'block', fontSize: '1.0625rem' }}>{t.title}</strong><span className="small quiet">{t.artist}<br />{facts(t)}<br />{count(lines.length, 'song')} waiting</span></div></div>
        <div className="line" aria-hidden="true"><i style={{ width: `${(player && scrub === null ? volume : head.duration ? shown / head.duration : 0) * 100}%` }} /></div>
        <div className="row mono" style={{ justifyContent: 'space-between', padding: '0 14px' }}>{player && scrub === null ? <><span>Volume</span><span>{clock(shown)} of {clock(head.duration)}</span></> : <><span>{clock(shown)}</span><span>-{clock(head.duration - shown)}</span></>}</div></> : <p className="center" style={{ margin: 'auto' }}>Nothing playing yet.</p>)}
    </section>
    <Wheel turn={turn} press={press} select={select} hold={hold} at={screen === 'now' ? Math.round(scrub ?? volume * 20) : i} max={screen === 'now' ? (scrub === null ? 20 : Math.round(head.duration)) : size - 1} text={text} />
    <button className="btn line" onClick={leave}>Room view</button>
  </div>;
}
