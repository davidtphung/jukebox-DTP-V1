import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { coverArt } from '../../shared/art.ts';
import type { SourceId, Track } from '../../shared/types.ts';
import { library } from '../session.ts';
import { Store, useStore } from '../store.ts';
import { Icon, type IconName } from './icons.tsx';

export const clock = (s: number) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`; };
export const spoken = (s: number) => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60), r = s % 60; return [m ? `${m} minute${m === 1 ? '' : 's'}` : '', r || !m ? `${r} second${r === 1 ? '' : 's'}` : ''].filter(Boolean).join(' '); };
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------- messages

interface Toast { id: number; text: string; keyed: boolean; act?: { label: string; run(): void } }
const toasts = new Store<{ list: Toast[]; said: string }>({ list: [], said: '' });
let lastToast = 0, saying: ReturnType<typeof setTimeout> | undefined, pending: string[] = [];

/** Speaks to screen readers. Things that happen within two seconds are said together, so a busy room isn't a babble. */
export function say(text: string) {
  pending.push(text);
  saying ??= setTimeout(() => { saying = undefined; toasts.set({ said: pending.length > 3 ? `${pending.slice(-1)[0]} And ${pending.length - 1} more changes.` : pending.join(' ') }); pending = []; }, 2000);
}
export function toast(text: string, act?: Toast['act']) { const id = ++lastToast; toasts.set({ list: [...toasts.value.list.slice(-2), { id, text, act, keyed: keyed && act?.label === 'Undo' && !document.querySelector('dialog[open]') }] }); }
/** Whether the last thing someone used was the keyboard. */
let keyed = false;
addEventListener('keydown', () => { keyed = true; }, true); addEventListener('pointerdown', () => { keyed = false; }, true);
/** Runs something that can be refused, and says why if it is. */
export async function attempt(p: Promise<string | undefined | void>, done?: string, act?: Toast['act']) {
  try { const note = await p; if (note || done) toast(note || done!, act); return true; } catch (e) { toast((e as Error).message); return false; }
}

function ToastRow({ t }: { t: Toast }) {
  const close = () => toasts.set({ list: toasts.value.list.filter((x) => x.id !== t.id) });
  const [held, hold] = useState(false), button = useRef<HTMLButtonElement>(null);
  // Whoever just deleted something gets the way back under their fingers.
  useEffect(() => { if (t.act && t.keyed) button.current?.focus(); }, []);
  useEffect(() => { if (held) return; const h = setTimeout(close, t.act ? 8000 : 5000); return () => clearTimeout(h); }, [held]);
  return <div className={`toast ${t.act ? '' : 'plain'}`} onPointerEnter={() => hold(true)} onPointerLeave={() => hold(false)} onFocus={() => hold(true)} onBlur={() => hold(false)}>
    <span>{t.text}</span>{t.act && <button ref={button} className="btn" onClick={() => { t.act!.run(); close(); }}>{t.act.label}</button>}
  </div>;
}
export function Messages() {
  const list = useStore(toasts, (s) => s.list), said = useStore(toasts, (s) => s.said);
  return <><div className="toasts" role="status">{list.map((t) => <ToastRow key={t.id} t={t} />)}</div><div className="sr" aria-live="polite">{said}</div></>;
}

// ------------------------------------------------------------- covers

export const SOURCE: Record<SourceId, { label: string; icon: IconName }> = {
  local: { label: 'Local file', icon: 'file-headphone' }, spotify: { label: 'Spotify', icon: 'disc-3' }, youtube: { label: 'YouTube', icon: 'square-play' },
};
export function SourceBadge({ track, link }: { track: Track; link?: boolean }) {
  const s = SOURCE[track.source], label = library.isDemo(track.key) !== undefined ? 'Demo song' : s.label, inner = <><Icon name={s.icon} size={14} />{label}</>;
  return link && track.link ? <a className="src" href={track.link} target="_blank" rel="noreferrer" aria-label={`Open on ${s.label}`}>{inner}</a> : <span className="src">{inner}</span>;
}

const drawn = new Map<string, string>();
function drawing(t: Track) {
  const id = `${t.key}|${t.analysis?.camelot ?? ''}|${t.analysis?.bpm ?? 0}`;
  if (!drawn.has(id)) { if (drawn.size > 400) drawn.clear(); drawn.set(id, `data:image/svg+xml,${encodeURIComponent(coverArt({ seed: t.key, bpm: t.analysis?.bpm, camelot: t.analysis?.camelot }))}`); }
  return drawn.get(id)!;
}
/** The picture for a song: Spotify's or YouTube's own, one from the file's tags, or a drawing made from the song. */
export function Art({ track, className = '' }: { track: Track; className?: string }) {
  const own = useStore(library, (l) => l.art[track.key]), [lost, setLost] = useState('');
  const src = own ?? (track.art && lost !== track.art ? track.art : drawing(track));
  return <img className={`art ${track.source === 'spotify' ? 'whole' : ''} ${className}`} src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setLost(track.art)} />;
}
export const facts = (t: Track) => t.analysis ? [t.analysis.camelot || 'Key unknown', t.analysis.beatConfidence >= 0.35 ? `${Math.round(t.analysis.bpm)} BPM` : 'no steady beat'].join(', ') : 'Unknown';

/** A record drawn in dots. Turns only while music plays. */
export function DottedRecord({ on }: { on?: boolean }) {
  const dots = useMemo(() => {
    const out: ReactNode[] = [];
    for (let ring = 0; ring < 14; ring++) {
      const r = 26 + ring * 5.2, n = Math.round(r * 0.9);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI + ring * 0.12, light = Math.max(0, Math.cos(2 * (a + 0.75))) ** 2;
        out.push(<circle key={`${ring}.${i}`} cx={(100 + r * Math.cos(a)).toFixed(1)} cy={(100 + r * Math.sin(a)).toFixed(1)} r={(0.45 + light * 0.75).toFixed(2)} opacity={(0.3 + light * 0.7).toFixed(2)} />);
      }
    }
    return out;
  }, []);
  return <svg className={`record ${on ? 'on' : ''}`} viewBox="0 0 200 200" fill="currentColor" aria-hidden="true"><circle cx="100" cy="100" r="99" fill="none" stroke="var(--line)" /><circle cx="100" cy="100" r="2.4" />{dots}</svg>;
}

// ------------------------------------------------------------- controls

export function Switch({ label, on, change, hidden }: { label: string; on: boolean; change(v: boolean): void; hidden?: boolean }) {
  return <button type="button" className="switch" role="switch" aria-checked={on} aria-label={hidden ? label : undefined} onClick={() => change(!on)}>{!hidden && label}<i /></button>;
}

export function Sheet({ title, close, children }: { title: string; close(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current!, back = document.activeElement as HTMLElement | null; d.showModal(); return () => { d.close(); back?.focus?.(); }; }, []);
  return <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === ref.current) close(); }}>
    <div className="sheet"><header><h2 id={id}>{title}</h2><button className="icon-btn" aria-label="Close" onClick={close}><Icon name="x" /></button></header>{children}</div>
  </dialog>;
}

export interface Choice { label: string; icon: IconName; run?(): void; href?: string; bad?: boolean }
export function MenuButton({ label, items, tabIndex }: { label: string; items: Choice[]; tabIndex?: number }) {
  const [at, open] = useState<{ x: number; y: number } | null>(null), button = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const close = (focus = true) => { open(null); if (focus) button.current?.focus(); };
  useLayoutEffect(() => {
    if (!at || !menu.current) return;
    const m = menu.current, r = m.getBoundingClientRect();
    m.style.left = `${Math.max(8, Math.min(at.x - r.width, innerWidth - r.width - 8))}px`;
    m.style.top = `${at.y + r.height > innerHeight - 8 ? Math.max(8, at.y - r.height - 48) : at.y}px`;
    (m.firstElementChild as HTMLElement | null)?.focus();
    const out = (e: Event) => { if (!m.contains(e.target as Node) && !button.current?.contains(e.target as Node)) open(null); };
    addEventListener('pointerdown', out); addEventListener('resize', out);
    return () => { removeEventListener('pointerdown', out); removeEventListener('resize', out); };
  }, [at]);
  const keys = (e: React.KeyboardEvent) => {
    const all = [...menu.current!.children] as HTMLElement[], i = all.indexOf(document.activeElement as HTMLElement);
    const go = { ArrowDown: (i + 1) % all.length, ArrowUp: (i - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
    e.stopPropagation();
    if (go !== undefined) { e.preventDefault(); all[go]!.focus(); } else if (e.key === 'Escape') { e.preventDefault(); close(); } else if (e.key === 'Tab') open(null);
  };
  if (!items.length) return <span />;
  return <>
    <button ref={button} className="icon-btn" aria-label={label} aria-haspopup="menu" aria-expanded={!!at} tabIndex={tabIndex} onClick={() => { const r = button.current!.getBoundingClientRect(); open(at ? null : { x: r.right, y: r.bottom + 4 }); }}><Icon name="ellipsis" /></button>
    {at && <div ref={menu} className="menu" role="menu" aria-label={label} onKeyDown={keys}>
      {items.map((c) => c.href ? <a key={c.label} role="menuitem" tabIndex={-1} href={c.href} target="_blank" rel="noreferrer" onClick={() => close()}><Icon name={c.icon} />{c.label}</a>
        : <button key={c.label} role="menuitem" tabIndex={-1} className={c.bad ? 'bad' : ''} onClick={() => { c.run?.(); close(!c.bad); }}><Icon name={c.icon} />{c.label}</button>)}
    </div>}
  </>;
}

export const Credit = () => <p className="credit"><span>NLT143 RESEARCH</span><a href="https://x.com/davidtphung" target="_blank" rel="noreferrer" aria-label="@davidtphung on X">@davidtphung</a></p>;

/** One shape for everything that is empty, loading, blocked or broken: what happened, what still works, one way on. */
export function State({ icon, title, children, acts, focus, level = 2 }: { icon: IconName; title: string; children?: ReactNode; acts?: { label: string; run?(): void; href?: string }[]; focus?: boolean; level?: 1 | 2 }) {
  const ref = useRef<HTMLDivElement>(null), H = `h${level}` as 'h1';
  useEffect(() => { if (focus) ref.current?.focus(); }, [title]);
  return <div className="state" ref={ref} tabIndex={-1} role={focus ? 'alert' : undefined}>
    <div className="mark"><span className={icon === 'loader-circle' ? 'spin' : ''}><Icon name={icon} size={22} /></span></div><H>{title}</H>{children && <p>{children}</p>}
    {acts && <div className="acts">{acts.map((a, i) => a.href ? <a key={a.label} className={`btn ${i ? '' : 'solid'}`} href={a.href} target="_blank" rel="noreferrer">{a.label}</a> : <button key={a.label} className={`btn ${i ? '' : 'solid'}`} onClick={a.run}>{a.label}</button>)}</div>}
  </div>;
}

export function useTheme(): [boolean, () => void] {
  const read = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
  const [dark, set] = useState(read);
  useEffect(() => { const m = matchMedia('(prefers-color-scheme: dark)'), f = () => set(read()); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return [dark, () => { const t = read() ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('jukebox:theme', t); } catch { /* private window */ } set(t === 'dark'); }];
}
export function ThemeButton() {
  const [dark, flip] = useTheme();
  return <button className="icon-btn" aria-label={dark ? 'Use light colours' : 'Use dark colours'} onClick={flip}><Icon name={dark ? 'sun' : 'moon'} /></button>;
}
