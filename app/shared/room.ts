import { TUNING } from './scoring.ts';
import type { ItemStatus, Member, QueueItem, RoomSettings, RoomState, SharedAnalysis, Track } from './types.ts';

/** Facts, already decided and numbered by the server. Every client applies the same ones in the same order. */
export type Op =
  | { t: 'member'; member: Member }
  | { t: 'name'; name: string }
  | { t: 'memberGone'; id: string }
  | { t: 'settings'; settings: RoomSettings }
  | { t: 'add'; items: QueueItem[] }
  | { t: 'status'; id: string; status: ItemStatus }
  | { t: 'remove'; ids: string[] }
  | { t: 'restore'; id: string }
  | { t: 'pin'; id: string; pin: number | null }
  | { t: 'swap'; a: string; b: string }
  | { t: 'report'; id: string; by: string; held: boolean }
  | { t: 'play'; id: string | null }
  | { t: 'trial'; id: string | null; fade: number }
  | { t: 'thumb'; by: string; up: 1 | -1 }
  | { t: 'next'; id: string | null }
  | { t: 'votes'; votes: string[] }
  | { t: 'analysis'; key: string; analysis: SharedAnalysis; duration: number }
  | { t: 'uploaded'; id: string }
  | { t: 'spotify'; ready: boolean };

export const DEFAULT_SETTINGS: RoomSettings = {
  mode: 'fair', transition: 'auto', blendBars: 'auto', addLimit: 5, skipShare: 0.5,
  approval: false, requireSignIn: false, telemetry: false, allow: { local: true, spotify: true, youtube: true },
};

export const emptyRoom = (id: string, name: string): RoomState => ({
  id, name, seq: 0, settings: DEFAULT_SETTINGS, members: {}, items: {}, now: null, next: null,
  votes: [], trial: null, weights: TUNING.weights, fade: TUNING.fadeSeconds, thumbs: {}, history: [], removed: [], spotifyReady: false,
});

/** Past songs only need what their cover is drawn from. */
const light = (t: Track): Track => (t.analysis ? { ...t, analysis: { ...t.analysis, barEnergy: [] } } : t);

const without = <T>(o: Record<string, T>, ids: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !ids.includes(k)));

export function apply(s: RoomState, op: Op, seq: number): RoomState {
  return { ...reduce(s, op), seq };
}

function reduce(s: RoomState, op: Op): RoomState {
  const edit = (id: string, change: Partial<QueueItem>): RoomState =>
    s.items[id] ? { ...s, items: { ...s.items, [id]: { ...s.items[id], ...change } } } : s;
  switch (op.t) {
    case 'member': return { ...s, members: { ...s.members, [op.member.id]: op.member } };
    case 'name': return { ...s, name: op.name };
    case 'memberGone': return { ...s, members: without(s.members, [op.id]), votes: s.votes.filter((v) => v !== op.id) };
    case 'settings': return { ...s, settings: op.settings };
    case 'add': return { ...s, items: { ...s.items, ...Object.fromEntries(op.items.map((i) => [i.id, i])) } };
    case 'status': return edit(op.id, { status: op.status, ...(op.status === 'queued' ? { reports: [] } : {}) });
    case 'remove': {
      const gone = op.ids.map((id) => s.items[id]).filter((i): i is QueueItem => !!i);
      return { ...s, items: without(s.items, op.ids), removed: [...s.removed, ...gone].slice(-20), next: op.ids.includes(s.next ?? '') ? null : s.next };
    }
    case 'restore': {
      const item = s.removed.find((i) => i.id === op.id);
      return item ? { ...s, items: { ...s.items, [item.id]: item }, removed: s.removed.filter((i) => i !== item) } : s;
    }
    case 'pin': return edit(op.id, { pin: op.pin });
    case 'swap': {
      const a = s.items[op.a], b = s.items[op.b];
      return a && b ? { ...s, items: { ...s.items, [a.id]: { ...a, order: b.order }, [b.id]: { ...b, order: a.order } } } : s;
    }
    case 'report': {
      const item = s.items[op.id];
      if (!item || item.reports.includes(op.by)) return s;
      return edit(op.id, { reports: [...item.reports, op.by], status: op.held ? 'held' : item.status });
    }
    case 'play': {
      const item = op.id ? s.items[op.id] ?? null : null;
      const past = s.now ? [...s.history, { track: light(s.now.track), by: s.now.by }].slice(-30) : s.history;
      return { ...s, now: item, next: null, votes: [], trial: null, thumbs: {}, history: past, items: op.id ? without(s.items, [op.id]) : s.items };
    }
    case 'trial': return { ...s, trial: op.id, fade: op.fade };
    case 'thumb': return { ...s, thumbs: { ...s.thumbs, [op.by]: op.up } };
    case 'next': return { ...s, next: op.id };
    case 'votes': return { ...s, votes: op.votes };
    case 'analysis': {
      const upd = (i: QueueItem): QueueItem => i.track.key === op.key
        ? { ...i, track: { ...i.track, analysis: op.analysis, duration: op.duration || i.track.duration } } : i;
      return { ...s, now: s.now && upd(s.now), items: Object.fromEntries(Object.entries(s.items).map(([k, i]) => [k, upd(i)])) };
    }
    case 'uploaded': return edit(op.id, { upload: false });
    case 'spotify': return { ...s, spotifyReady: op.ready };
  }
}
