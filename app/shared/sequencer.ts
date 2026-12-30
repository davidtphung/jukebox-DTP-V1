import { compatibility, pickBest, type Weights } from './scoring.ts';
import type { QueueItem, RoomState, SequenceMode, SharedAnalysis } from './types.ts';

/**
 * Playing order: the track the player has already prepared, then host picks, then turns.
 *
 * Turns are round-robin by contributor. Flow mode only chooses WHICH of the tracks still
 * owed a turn comes next, so a better key match can never cost someone their turn.
 */
export function sequence(items: QueueItem[], opts: {
  mode: SequenceMode; next?: string | null; now?: QueueItem | null; trial?: string | null; weights?: Weights;
}): QueueItem[] {
  const live = items.filter((i) => i.status === 'queued');
  const locked = live.filter((i) => i.id === opts.next);
  const pinned = live.filter((i) => i.pin !== null && i.id !== opts.next).sort((a, b) => a.pin! - b.pin!);
  const out = [...locked, ...pinned];
  const ahead = out.length;
  const rest = live.filter((i) => i.pin === null && i.id !== opts.next).sort((a, b) => a.order - b.order);

  const lanes = new Map<string, QueueItem[]>();
  for (const i of rest) lanes.set(i.by, [...(lanes.get(i.by) ?? []), i]);
  // Whoever just had a turn goes to the back of the first round.
  const last = (out.at(-1) ?? opts.now)?.by;
  let previous: SharedAnalysis | undefined = (out.at(-1) ?? opts.now)?.track.analysis;
  let people = [...lanes.keys()];
  if (last && people.includes(last)) people = [...people.filter((p) => p !== last), last];

  while (people.length) {
    const owed = [...people];
    while (owed.length) {
      // In the very first round, the person playing now waits for everyone else.
      const eligible = owed.length > 1 ? owed.filter((p) => p !== last) : owed;
      const choices = eligible.flatMap((p) => lanes.get(p)!);
      let pick = choices[0]!;
      if (opts.mode === 'flow' && previous) {
        const trial = out.length === ahead ? choices.find((i) => i.id === opts.trial) : undefined;
        pick = trial ?? choices[pickBest(choices.map((i) => compatibility(previous, i.track.analysis)), opts.weights)]!;
      }
      out.push(pick);
      previous = pick.track.analysis ?? previous;
      lanes.set(pick.by, lanes.get(pick.by)!.filter((i) => i !== pick));
      owed.splice(owed.indexOf(pick.by), 1);
    }
    people = people.filter((p) => lanes.get(p)!.length);
  }
  return out;
}

export const queueOf = (s: RoomState) => sequence(Object.values(s.items), { mode: s.settings.mode, next: s.next, now: s.now, trial: s.trial, weights: s.weights });

/** Every track flow mode may pick from for the very next slot. Empty when the choice is not flow mode's to make. */
export function flowChoices(s: RoomState): QueueItem[] {
  const live = Object.values(s.items).filter((i) => i.status === 'queued');
  if (s.settings.mode !== 'flow' || s.next || !s.now?.track.analysis || live.some((i) => i.pin !== null)) return [];
  const others = live.filter((i) => i.by !== s.now!.by);
  // The first round is still owed to everyone who isn't the person playing now.
  return (others.length ? others : live).sort((a, b) => a.order - b.order);
}

export function votesNeeded(online: number, share: number): number {
  return Math.max(1, Math.floor(online * share) + 1 > online ? online : Math.floor(online * share) + 1);
}
