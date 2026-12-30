import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { decide, FRESH, readEvents, readProposal, reconcile, report } from '../../loop/controller.ts';
import { attempts, readTuning, rollback, writeTuning } from '../../loop/files.ts';
import { synthesize } from '../../loop/synthetic.ts';

const here = join(import.meta.dirname, '../..'), keyLovers = { taste: { key: 0.8, tempo: 0.1, energy: 0.1 }, strength: 0.9, bestFade: 5 }, careless = { ...keyLovers, strength: 0 };
const day = (n: number) => new Date(Date.UTC(2030, 0, n));
let app: string, p: { app: string; data: string };
const listen = (name: string, sessions: number, world = keyLovers, seed = 7, tuning = 1) => writeFileSync(join(p.data, `sessions/${name}.jsonl`), synthesize(sessions, world, seed).map((d) => JSON.stringify({ ...d, tuning })).join('\n'));

beforeEach(() => {
  app = mkdtempSync(join(tmpdir(), 'loop-')); p = { app, data: join(app, 'data') };
  for (const d of ['shared', 'loop/tunings', 'data/sessions']) mkdirSync(join(app, d), { recursive: true });
  for (const f of ['shared/tuning.json', 'loop/tunings/v1.json', 'loop/CHANGELOG.md']) cpSync(join(here, f), join(app, f));
});
afterEach(() => rmSync(app, { recursive: true, force: true }));

it('waits for enough listening, says how much, and spends no try on it', () => {
  expect(reconcile(p).why).toContain(`0 of the ${FRESH}`);
  listen('a', FRESH - 1);
  expect(reconcile(p)).toMatchObject({ phase: 'waiting', sessions: FRESH - 1 });
  expect(attempts(app)).toBe(0);
});

it('writes a line when something changes, not every time it looks', () => {
  for (let i = 1; i < 5; i++) reconcile(p, day(i));
  expect(readEvents(p)).toHaveLength(1);
  listen('a', 5); reconcile(p, day(6));
  expect(readEvents(p)).toHaveLength(2);
});

it('suggests a winner but never uses it, and does not try again while it waits', () => {
  const before = readFileSync(join(app, 'shared/tuning.json'), 'utf8');
  listen('a', 600);
  expect(reconcile(p, day(1))).toMatchObject({ phase: 'needs-person', attempt: 1 });
  listen('b', 600, keyLovers, 8);
  expect(reconcile(p, day(2))).toMatchObject({ phase: 'needs-person' });
  expect(attempts(app)).toBe(1);
  expect(readFileSync(join(app, 'shared/tuning.json'), 'utf8')).toBe(before);
  expect(existsSync(join(app, 'loop/tunings/v2.json'))).toBe(false);
  expect(report(p, 7, day(2))).toContain('Waiting for you');
});

it('uses it once a person says yes, and one command goes back', () => {
  listen('a', 600); reconcile(p);
  const old = readTuning(app), best = readProposal(p)!;
  expect(decide(p, true)).toBe(2);
  expect(readTuning(app)).toMatchObject({ version: 2, weights: best.weights });
  expect(() => decide(p, true)).toThrow('Nothing is waiting');
  rollback('2030-01-02', undefined, app);
  expect(readTuning(app)).toEqual(old);
});

it('takes no for an answer until there is something new to go on', () => {
  listen('a', 600); reconcile(p);
  expect(decide(p, false)).toBe(1);
  expect(reconcile(p)).toMatchObject({ phase: 'waiting' });
  expect(attempts(app)).toBe(1);
});

it('after a try that found nothing, waits for new sessions', () => {
  listen('a', 120, careless, 3);
  expect(reconcile(p)).toMatchObject({ phase: 'tried', attempt: 1 });
  expect(reconcile(p)).toMatchObject({ phase: 'waiting' });
  listen('b', 119, careless, 9);
  expect(reconcile(p)).toMatchObject({ phase: 'waiting' });
  listen('b', 120, careless, 9);
  expect(reconcile(p).attempt).toBe(2);
});

it('raises a hand when a new version makes people skip more', () => {
  const good = readTuning(app);
  writeTuning({ ...good, version: 2 }, app);
  listen('a', 60, { ...keyLovers, strength: 0.9 }, 1, 1);
  writeFileSync(join(p.data, 'sessions/b.jsonl'), synthesize(60, keyLovers, 2).map((d) => JSON.stringify({ ...d, tuning: 2, outcome: { ...d.outcome, earlySkip: d.n % 2 === 0 } })).join('\n'));
  const e = reconcile(p);
  expect(e.phase).toBe('needs-person'); expect(e.why).toContain('loop:rollback');
  expect(readTuning(app).version).toBe(2);
});

it('says so when the settings are damaged, and leaves them alone', () => {
  writeFileSync(join(app, 'shared/tuning.json'), '{"version":1');
  expect(reconcile(p).phase).toBe('broken');
  expect(readFileSync(join(app, 'shared/tuning.json'), 'utf8')).toBe('{"version":1');
});
