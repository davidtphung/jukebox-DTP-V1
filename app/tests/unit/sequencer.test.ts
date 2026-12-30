import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, emptyRoom } from '../../shared/room.ts';
import { flowChoices, queueOf, sequence, votesNeeded } from '../../shared/sequencer.ts';
import { analysis, item, track } from './fixtures.ts';

const ids = (v: { id: string }[]) => v.map((i) => i.id);

describe('round robin', () => {
  const items = [item('a1', 'ana'), item('a2', 'ana'), item('a3', 'ana'), item('b1', 'ben'), item('c1', 'cy'), item('b2', 'ben')];
  it('gives each person one turn per round', () => expect(ids(sequence(items, { mode: 'fair' }))).toEqual(['a1', 'b1', 'c1', 'a2', 'b2', 'a3']));
  it('sends whoever is playing to the back of the round', () =>
    expect(ids(sequence(items, { mode: 'fair', now: item('a0', 'ana') }))).toEqual(['b1', 'c1', 'a1', 'b2', 'a2', 'a3']));
  it('puts the prepared track first, then host picks, and skips pending and held', () => {
    const v = [item('x', 'ana'), item('p2', 'ben', { pin: 2 }), item('p1', 'cy', { pin: 1 }), item('wait', 'ben', { status: 'pending' }), item('held', 'ben', { status: 'held' }), item('n', 'cy')];
    expect(ids(sequence(v, { mode: 'fair', next: 'n' }))).toEqual(['n', 'p1', 'p2', 'x']);
  });
});

describe('flow mode', () => {
  const t = (id: string, by: string, bpm: number, camelot: string) => item(id, by, { track: track(id, 'local', { analysis: analysis({ bpm, camelot }) }) });
  it('orders one person\'s tracks by fit', () => {
    const now = t('now', 'ana', 120, '8A');
    expect(ids(sequence([t('far', 'ana', 150, '2B'), t('near', 'ana', 121, '8A'), t('mid', 'ana', 127, '9A')], { mode: 'flow', now }))).toEqual(['near', 'mid', 'far']);
  });
  it('still gives everyone a turn each round', () => {
    const now = t('now', 'cy', 120, '8A');
    const q = sequence([t('a1', 'ana', 120, '8A'), t('a2', 'ana', 120, '8A'), t('b1', 'ben', 150, '2B')], { mode: 'flow', now });
    expect(q.slice(0, 2).map((i) => i.by).sort()).toEqual(['ana', 'ben']);
  });
  it('falls back to arrival order without analysis', () => {
    const now = t('now', 'cy', 120, '8A');
    expect(ids(sequence([item('u1', 'ana'), item('u2', 'ana')], { mode: 'flow', now }))).toEqual(['u1', 'u2']);
  });
});

it('needs a majority to skip', () => expect([1, 2, 3, 4, 5].map((n) => votesNeeded(n, 0.5))).toEqual([1, 2, 2, 3, 3]));

it('offers flow mode the same choices the sequencer would weigh, and honours a trial', () => {
  const t = (id: string, by: string, bpm: number) => item(id, by, { track: track(id, 'local', { analysis: analysis({ bpm }) }) });
  const items = [t('a1', 'ana', 120), t('b1', 'ben', 121), t('b2', 'ben', 150)];
  const s = { ...emptyRoom('r', 'r'), settings: { ...DEFAULT_SETTINGS, mode: 'flow' as const }, now: t('n', 'ana', 120), items: Object.fromEntries(items.map((i) => [i.id, i])) };
  expect(ids(flowChoices(s))).toEqual(['b1', 'b2']);
  expect(queueOf(s)[0]!.id).toBe('b1');
  expect(queueOf({ ...s, trial: 'b2' })[0]!.id).toBe('b2');
  expect(queueOf({ ...s, trial: 'a1' })[0]!.id).toBe('b1');
});
