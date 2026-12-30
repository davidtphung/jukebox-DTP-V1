import { useEffect, useMemo, useState } from 'react';
import { queueOf } from '../../shared/sequencer.ts';
import { MODE_LABEL, planTransition, type Transition } from '../../shared/transition.ts';
import type { Member, QueueItem, RoomState } from '../../shared/types.ts';
import type { RoomView } from '../room/client.ts';
import type { Session } from '../session.ts';
import { useStore } from '../store.ts';
import { attempt, spoken, toast } from './bits.tsx';

export const useRoom = <S,>(s: Session, pick: (v: RoomView) => S) => useStore(s.client, pick);
/** The room itself. Only used below the point where it has arrived. */
export const useRoomState = (s: Session): RoomState => useRoom(s, (v) => v.state)!;
export const useMe = (s: Session): Member => { const you = useRoom(s, (v) => v.you), st = useRoomState(s); return st.members[you] ?? { id: you, name: '', role: 'guest', online: true, verified: false }; };
export const hostOf = (s: RoomState) => Object.values(s.members).find((m) => m.role === 'host')?.name.replace(/^Host$/, 'the host') ?? 'the host';
export const cap = (t: string) => t[0]!.toUpperCase() + t.slice(1);

export interface Line { item: QueueItem; into: Transition | null; from: QueueItem | null }
export function useQueue(s: Session): Line[] {
  const st = useRoomState(s);
  return useMemo(() => { const q = queueOf(st); return q.map((item, i) => { const from = i ? q[i - 1]! : st.now; return { item, from, into: from ? planTransition(from.track, item.track, st.settings) : null }; }); }, [st]);
}

export function describe(t: Transition, from: QueueItem, to: QueueItem, fade: number): { label: string; text: string; said: string } {
  const label = MODE_LABEL[t.mode], a = from.track.analysis, b = to.track.analysis;
  if (t.mode === 'beatmatch' && a && b) {
    const keys = a.camelot && b.camelot ? `, ${a.camelot} to ${b.camelot}` : '';
    return { label, text: `${t.beat!.bars} bars, ${Math.round(a.bpm)} to ${Math.round(b.bpm)} BPM${keys}`, said: `Then beat-matched over ${t.beat!.bars} bars.` };
  }
  if (t.mode === 'fade') return { label, text: `${fade} seconds. ${t.reason}`, said: `Then a ${fade} second fade. ${t.reason}` };
  return { label, text: t.reason, said: `Then a cut. ${t.reason}` };
}

export interface Head { position: number; duration: number; playing: boolean }
/** Where the music is. Exact on the device that plays, worked out from the last report everywhere else. */
export function useHead(s: Session): Head {
  const player = useRoom(s, (v) => v.player), now = useRoom(s, (v) => v.state?.now?.id);
  const read = (): Head => {
    const v = s.client.value, length = v.state?.now?.track.duration ?? 0;
    if (v.player) { const h = s.player.head; return { ...h, duration: h.duration || length, playing: s.player.value.status === 'playing' }; }
    const p = v.progress, d = p.duration || length;
    return { position: Math.min(d || Infinity, p.position + (p.playing ? (performance.now() - p.at) / 1000 : 0)), duration: d, playing: p.playing };
  };
  const [head, set] = useState(read);
  useEffect(() => { set(read()); const t = setInterval(() => set(read()), 250); return () => clearInterval(t); }, [s, player, now]);
  return head;
}

export function removeSong(s: Session, i: QueueItem) {
  s.client.ask({ t: 'remove', id: i.id }).then(() => toast(`${i.track.title} removed`, { label: 'Undo', run: () => void attempt(s.client.ask({ t: 'restore', id: i.id })) }), (e) => toast(e.message));
}
export const ordinal = (n: number) => ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][n - 1] ?? `number ${n}`;
export { spoken };

/** The app can live in a folder, as it does on GitHub Pages. Everything else thinks in plain paths. */
const ROOT = import.meta.env.BASE_URL.replace(/\/$/, '');
export const here = () => location.pathname.slice(ROOT.length) || '/';
export function navigate(path: string, replace = false) { history[replace ? 'replaceState' : 'pushState'](null, '', ROOT + path); dispatchEvent(new PopStateEvent('popstate')); }
export function link(path: string) { return { href: ROOT + path, onClick: (e: React.MouseEvent) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); navigate(path); } }; }
