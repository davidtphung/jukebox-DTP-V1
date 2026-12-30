import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Decision } from '../server/telemetry.ts';
import { APP, attempts, entry, log, readLogs, readTuning, writeTuning, type Tuning } from './files.ts';
import { tuningProblem } from './guard.ts';
import { seeded, sessionsOf, type Policy } from './replay.ts';
import { flowScore } from './score.ts';
import { NEEDS, propose } from './search.ts';

/**
 * The improvement loop, run the way a Kubernetes controller runs: look at how things are, compare that with how
 * they should be, do one thing about the difference, write it down, and look again later. Every check starts from
 * what is on disk, so it can be stopped and started at any moment.
 *
 * It can test new settings and suggest them. It can't use them: that takes a person, in `approve`.
 */
export type Phase = 'waiting' | 'tried' | 'needs-person' | 'broken';
export interface Event {
  at: string; phase: Phase; why: string; version: number;
  /** Sessions the loop can learn from, in all. */
  sessions: number;
  /** Flow Score and early skips under the settings in use. Null until somebody has listened to them. */
  score: number | null; skips: number | null;
  /** The number of the try, on the check that made one. */
  attempt?: number;
}
export interface Proposal extends Policy { from: number; attempt: number; at: string; why: string; before: number; after: number }
export interface Place { app?: string; data: string }

export const FRESH = NEEDS.sessions * 2;
/** New sessions wanted before the next try. Each try makes the next harder to win, so wait until the data has doubled, or grown by 400. */
export const wanted = (atLast: number) => Math.min(400, Math.max(FRESH, atLast));

const at = (p: Place, f: string) => join(p.data, 'loop', f);
const json = <T>(file: string): T | null => { try { return JSON.parse(readFileSync(file, 'utf8')) as T; } catch { return null; } };

export const readProposal = (p: Place) => json<Proposal>(at(p, 'proposal.json'));
export function readEvents(p: Place): Event[] {
  if (!existsSync(at(p, 'events.jsonl'))) return [];
  return readFileSync(at(p, 'events.jsonl'), 'utf8').split('\n').flatMap((l) => { try { return [JSON.parse(l) as Event]; } catch { return []; } });
}
/** Only writes when something changed, so the log says what happened and not that time passed. */
function record(p: Place, e: Event): Event {
  const { at: _, ...now } = e, { at: __, ...last } = readEvents(p).at(-1) ?? { at: '' };
  if (JSON.stringify(now) !== JSON.stringify(last)) { mkdirSync(join(p.data, 'loop'), { recursive: true }); appendFileSync(at(p, 'events.jsonl'), JSON.stringify(e) + '\n'); }
  return e;
}

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const heard = (lines: Decision[], version: number) => { const by = new Map<string, Decision[]>(); for (const d of lines) if (d.tuning === version) by.set(d.session, [...(by.get(d.session) ?? []), d]); return [...by.values()]; };

/** Whether early skips really went up between two versions, resampling whole sessions. */
export function skipsRose(before: Decision[][], now: Decision[][], rounds = 2000): boolean {
  if (before.length < NEEDS.sessions || now.length < NEEDS.sessions) return false;
  const r = seeded(1), rate = (s: Decision[][]) => { let skips = 0, songs = 0; for (let i = 0; i < s.length; i++) for (const d of s[Math.floor(r() * s.length)]!) { songs++; skips += Number(d.outcome.earlySkip); } return skips / songs; };
  let up = 0;
  for (let i = 0; i < rounds; i++) if (rate(now) - rate(before) > 0) up++;
  return up / rounds > 0.975;
}

/** One check. */
export function reconcile(p: Place, now = new Date()): Event {
  const app = p.app ?? APP, stamp = now.toISOString();
  let tuning: Tuning | null = null, problem: string | null;
  try { tuning = readTuning(app); problem = tuningProblem(tuning); } catch { problem = 'tuning.json could not be read.'; }
  const lines = readLogs(join(p.data, 'sessions')), sessions = sessionsOf(lines);
  const say = (phase: Phase, why: string, more: Partial<Event> = {}) => {
    const mine = lines.filter((d) => d.tuning === tuning?.version);
    return record(p, { at: stamp, phase, why, version: tuning?.version ?? 0, sessions: sessions.length, score: mean(mine.map((d) => flowScore(d.outcome))), skips: mean(mine.map((d) => Number(d.outcome.earlySkip))), ...more });
  };
  if (!tuning || problem) return say('broken', `${problem} Run npm run loop:rollback.`);

  if (skipsRose(heard(lines, tuning.version - 1), heard(lines, tuning.version))) return say('needs-person', `People skip early more often on v${tuning.version} than on v${tuning.version - 1}. To go back: npm run loop:rollback.`);

  const waiting = readProposal(p);
  if (waiting?.from === tuning.version) return say('needs-person', `v${tuning.version + 1} won its test and is waiting for a yes or no: npm run loop:approve.`);

  const last = readEvents(p).findLast((e) => e.attempt), fresh = Math.max(0, sessions.length - (last?.sessions ?? 0)), need = wanted(last?.sessions ?? 0);
  if (sessions.length < FRESH) return say('waiting', `${sessions.length} of the ${FRESH} sessions a first test needs.`);
  if (last && fresh < need) return say('waiting', `${fresh} of the ${need} new sessions the next test needs.`);

  const attempt = attempts(app) + 1, verdict = propose(sessions, tuning, attempt);
  log(entry(attempt, stamp.slice(0, 10), tuning, verdict), app);
  if (!verdict.ok) return say('tried', `Try ${attempt}, no change. ${verdict.why}`, { attempt });
  const best: Proposal = { ...verdict.candidate!, from: tuning.version, attempt, at: stamp, why: verdict.why, before: verdict.result!.base.score, after: verdict.result!.next.score };
  mkdirSync(join(p.data, 'loop'), { recursive: true });
  writeFileSync(at(p, 'proposal.json'), JSON.stringify(best));
  return say('needs-person', `Try ${attempt} won: Flow Score ${best.before.toFixed(3)} to ${best.after.toFixed(3)}. To decide: npm run loop:approve.`, { attempt });
}

/** What a person decided about the waiting proposal. Nothing in the loop calls this. */
export function decide(p: Place, yes: boolean, now = new Date()): number {
  const app = p.app ?? APP, best = readProposal(p), tuning = readTuning(app), day = now.toISOString().slice(0, 10);
  if (!best || best.from !== tuning.version) throw new Error('Nothing is waiting for a decision.');
  const next: Tuning = { version: tuning.version + 1, weights: best.weights, fadeSeconds: best.fadeSeconds }, problem = tuningProblem(next);
  if (yes && problem) throw new Error(problem);
  if (yes) writeTuning(next, app);
  log(`## ${yes ? 'Approved' : 'Turned down'}, ${day}: v${next.version} from try ${best.attempt}\n`, app);
  rmSync(at(p, 'proposal.json'));
  return yes ? next.version : tuning.version;
}

const pct = (v: number | null) => (v === null ? 'no data yet' : `${(v * 100).toFixed(1)}%`);
const title: Record<Phase, string> = { waiting: 'Waiting for more listening', tried: 'Tested, nothing changed', 'needs-person': 'Waiting for you', broken: 'Needs a repair' };
export const line = (e: Event) => `${e.at.slice(0, 16).replace('T', ' ')}  v${e.version}  ${e.phase.padEnd(12)}  ${e.why}`;

/** The last few days in plain words. */
export function report(p: Place, days = 7, now = new Date()): string {
  const all = readEvents(p), since = new Date(+now - days * 864e5).toISOString(), week = all.filter((e) => e.at >= since), e = all.at(-1);
  if (!e) return '# Improvement loop\n\nIt has not run yet. Start it with `npm run loop:watch`.\n';
  const start = all.findLast((x) => x.at < since)?.sessions ?? 0, best = readProposal(p);
  return [
    '# Improvement loop', '', `**${title[e.phase]}.** ${e.why}`, '',
    '| | |', '| --- | --- |', `| Settings in use | v${e.version} |`, `| Sessions so far | ${e.sessions} (${Math.max(0, e.sessions - start)} new in ${days} days) |`,
    `| Flow Score | ${e.score === null ? 'no data yet' : e.score.toFixed(3)} |`, `| Early skips | ${pct(e.skips)} |`, `| Tests in ${days} days | ${week.filter((x) => x.attempt).length} |`, '',
    ...(best?.from === e.version ? [`**Suggested:** key ${best.weights.key}, tempo ${best.weights.tempo}, energy ${best.weights.energy}, fade ${best.fadeSeconds} s. Flow Score ${best.before.toFixed(3)} to ${best.after.toFixed(3)} on sessions it was not chosen on.`, ''] : []),
    `## Log, last ${days} days`, '', ...(week.length ? ['```', ...week.map(line), '```'] : ['Nothing changed.']), '',
  ].join('\n');
}
