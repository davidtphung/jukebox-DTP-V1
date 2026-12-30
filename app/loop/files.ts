import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Decision } from '../server/telemetry.ts';
import type { Verdict } from './search.ts';

export const APP = join(import.meta.dirname, '..');
export interface Tuning { version: number; weights: { key: number; tempo: number; energy: number }; fadeSeconds: number }

const paths = (app: string) => ({ tuning: join(app, 'shared/tuning.json'), log: join(app, 'loop/CHANGELOG.md'), version: (n: number) => join(app, `loop/tunings/v${n}.json`) });
const text = (t: Tuning) => JSON.stringify(t) + '\n';

export const readTuning = (app = APP): Tuning => JSON.parse(readFileSync(paths(app).tuning, 'utf8'));
export function writeTuning(t: Tuning, app = APP) {
  const p = paths(app);
  writeFileSync(p.version(t.version), text(t));
  writeFileSync(p.tuning, text(t));
}

export function readLogs(folder: string): Decision[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((f) => f.endsWith('.jsonl')).flatMap((f) => readFileSync(join(folder, f), 'utf8').split('\n').flatMap((l) => {
    // A line cut short by a crash is skipped, not guessed at.
    try { const d = JSON.parse(l); return d?.v === 1 && d.outcome ? [d as Decision] : []; } catch { return []; }
  }));
}

export const attempts = (app = APP) => (readFileSync(paths(app).log, 'utf8').match(/^## Try \d+/gm) ?? []).length;

const n = (v: number, d = 4) => (Number.isFinite(v) ? v.toFixed(d) : 'n/a');
const line = (t: { weights: Tuning['weights']; fadeSeconds: number }) => `key ${t.weights.key}, tempo ${t.weights.tempo}, energy ${t.weights.energy}, fade ${t.fadeSeconds} s`;

/** Every try is written down, above all the ones that failed. */
export function entry(tryNo: number, date: string, from: Tuning, v: Verdict): string {
  const r = v.result;
  return [
    `## Try ${tryNo}, ${date}: ${v.ok ? `proposed v${from.version + 1}` : 'kept as it was'}`, '', v.why, '',
    `- Before (v${from.version}): ${line(from)}`, ...(v.candidate ? [`- Candidate: ${line(v.candidate)}`] : []),
    ...(r ? ['', '| On unseen sessions | Before | Candidate |', '| --- | --- | --- |', `| Flow Score | ${n(r.base.score)} | ${n(r.next.score)} |`, `| Early skips | ${n(r.base.skipRate)} | ${n(r.next.skipRate)} |`,
      `| Effective choices | ${n(r.base.effective, 0)} | ${n(r.next.effective, 0)} |`, '',
      `Gain ${n(r.gain)}, ${((1 - r.alpha) * 100).toFixed(1)}% interval ${n(r.low)} to ${n(r.high)}, over ${r.sessions} sessions.`] : []), '',
  ].join('\n');
}

export function log(text: string, app = APP) {
  const p = paths(app).log, old = readFileSync(p, 'utf8'), at = old.indexOf('\n## ');
  writeFileSync(p, at < 0 ? `${old.trimEnd()}\n\n${text}` : `${old.slice(0, at + 1)}${text}\n${old.slice(at + 1)}`);
}

/** Puts an earlier tuning back. Returns the version it went to. */
export function rollback(date: string, to?: number, app = APP): number {
  const now = readTuning(app), target = to ?? now.version - 1, p = paths(app).version(target);
  if (!existsSync(p)) throw new Error(`There is no v${target} to go back to.`);
  writeFileSync(paths(app).tuning, readFileSync(p, 'utf8'));
  log(`## Rolled back, ${date}: v${now.version} to v${target}\n`, app);
  return target;
}
