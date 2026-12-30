import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { attempts, entry, log, readTuning, rollback, writeTuning } from '../../loop/files.ts';
import { tuningProblem, violations } from '../../loop/guard.ts';
import { compare, evaluate, sessionsOf } from '../../loop/replay.ts';
import { flowScore } from '../../loop/score.ts';
import { alphaFor, propose } from '../../loop/search.ts';
import { synthesize } from '../../loop/synthetic.ts';
import { TUNING } from '../../shared/scoring.ts';

const good = { completion: 1, earlySkip: false, thumbs: null, wait: 5 };
const keyLovers = { taste: { key: 0.8, tempo: 0.1, energy: 0.1 }, strength: 0.9, bestFade: 5 };

describe('Flow Score', () => {
  it('is 1 for a song everybody stayed for, and drops with every bad sign', () => {
    expect(flowScore(good)).toBeCloseTo(1);
    expect(flowScore({ ...good, thumbs: 1 })).toBeCloseTo(1);
    const worse = [{ thumbs: -1 }, { completion: 0.5 }, { earlySkip: true }, { wait: 80 }].map((o) => flowScore({ ...good, ...o }));
    for (const w of worse) expect(w).toBeLessThan(1);
    expect(flowScore({ completion: 0, earlySkip: true, thumbs: -1, wait: 1e6 })).toBeCloseTo(0);
  });
});

describe('replay', () => {
  it('scores the settings that made the logs as their plain average', () => {
    const lines = synthesize(60, keyLovers), s = sessionsOf(lines);
    const mean = lines.reduce((a, d) => a + flowScore(d.outcome), 0) / lines.length;
    expect(evaluate(s, TUNING).score).toBeCloseTo(mean, 10);
  });
  it('predicts, from logs alone, what other settings really score', () => {
    const other = { weights: { key: 0.8, tempo: 0.1, energy: 0.1 }, fadeSeconds: 5 };
    const guess = evaluate(sessionsOf(synthesize(3000, keyLovers, 1)), other).score;
    const really = synthesize(3000, keyLovers, 2, other), truth = really.reduce((a, d) => a + flowScore(d.outcome), 0) / really.length;
    expect(Math.abs(guess - truth)).toBeLessThan(0.012);
  });
  it('gives the same interval every time, and it holds the gain', () => {
    const s = sessionsOf(synthesize(80, keyLovers)), other = { weights: { key: 0.7, tempo: 0.2, energy: 0.1 }, fadeSeconds: 5 };
    const a = compare(s, TUNING, other, 0.05, 500);
    expect(compare(s, TUNING, other, 0.05, 500)).toEqual(a);
    expect(a.low).toBeLessThan(a.gain); expect(a.high).toBeGreaterThan(a.gain);
  });
});

describe('proposing', () => {
  it('waits until there is enough to go on', () => {
    const v = propose(sessionsOf(synthesize(30, keyLovers)), TUNING, 1);
    expect(v.ok).toBe(false); expect(v.why).toContain('Only 30');
  });
  it('finds settings these listeners like better', () => {
    const v = propose(sessionsOf(synthesize(600, keyLovers)), TUNING, 1);
    expect(v.ok).toBe(true);
    expect(v.result!.low).toBeGreaterThan(0);
    expect(v.candidate!.weights.key).toBeGreaterThan(TUNING.weights.key);
  });
  it('almost never wins when nothing makes a difference', () => {
    let wins = 0;
    for (let seed = 0; seed < 30; seed++) if (propose(sessionsOf(synthesize(120, { ...keyLovers, strength: 0 }, 100 + seed)), TUNING, 1).ok) wins++;
    expect(wins).toBeLessThanOrEqual(2);
  }, 60_000);
  it('asks more of every further try, and never spends more than 5% in all', () => {
    const all = Array.from({ length: 5000 }, (_, i) => alphaFor(i + 1));
    expect(all[1]!).toBeLessThan(all[0]!);
    expect(all.reduce((a, b) => a + b)).toBeLessThan(0.05);
  });
});

describe('the fence', () => {
  const c = (path: string, o = {}) => ({ path, added: 1, removed: 0, status: 'M', ...o });
  it('lets tuning, its log and new tests through', () => {
    expect(violations([c('app/shared/tuning.json', { removed: 1 }), c('app/loop/CHANGELOG.md'), c('app/loop/tunings/v2.json', { status: 'A' }), c('app/tests/unit/more.test.ts', { status: 'A' })])).toEqual([]);
  });
  it('stops everything else', () => {
    for (const p of ['app/server/auth.ts', 'app/.env', 'app/.env.example', 'LICENSE', 'app/loop/guard.ts', 'app/loop/score.ts', 'app/loop/search.ts', '.github/workflows/app.yml', 'app/package.json', 'app/shared/tuning.json.ts', 'app/loop/tunings/../guard.ts'])
      expect(violations([c(p)]), p).toHaveLength(1);
  });
  it('stops a test from being loosened or removed', () => {
    expect(violations([c('app/tests/unit/loop.test.ts', { removed: 1 })])).toHaveLength(1);
    expect(violations([c('app/tests/unit/loop.test.ts', { status: 'D', removed: 90 })])).toHaveLength(1);
  });
  it('checks the numbers themselves', () => {
    expect(tuningProblem(readTuning())).toBeNull();
    for (const bad of [{}, { ...TUNING, extra: 1 }, { ...TUNING, weights: { key: 1, tempo: 0, energy: 0 } }, { ...TUNING, fadeSeconds: 900 }, { ...TUNING, version: 1.5 }]) expect(tuningProblem(bad)).toBeTruthy();
  });
});

it('logs a try, moves to a new version, and one call puts the old one back', () => {
  const app = mkdtempSync(join(tmpdir(), 'loop-'));
  mkdirSync(join(app, 'shared')); mkdirSync(join(app, 'loop/tunings'), { recursive: true });
  const here = join(import.meta.dirname, '../..');
  for (const f of ['shared/tuning.json', 'loop/tunings/v1.json']) cpSync(join(here, f), join(app, f));
  cpSync(join(here, 'loop/CHANGELOG.md'), join(app, 'loop/CHANGELOG.md'));
  const before = readTuning(app), n = attempts(app), v = propose(sessionsOf(synthesize(600, keyLovers)), before, n + 1);
  log(entry(n + 1, '2030-01-01', before, v), app);
  writeTuning({ version: before.version + 1, ...v.candidate! }, app);
  expect(attempts(app)).toBe(n + 1);
  expect(readTuning(app)).not.toEqual(before);
  expect(rollback('2030-01-02', undefined, app)).toBe(before.version);
  expect(readTuning(app)).toEqual(before);
  const text = readFileSync(join(app, 'loop/CHANGELOG.md'), 'utf8');
  expect(text.indexOf('Rolled back')).toBeLessThan(text.indexOf('## Try'));
  expect(() => rollback('2030-01-02', 99, app)).toThrow('no v99');
  rmSync(app, { recursive: true });
});
