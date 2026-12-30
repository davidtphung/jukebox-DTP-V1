/**
 * One turn of the improvement loop.
 *
 *   npm run loop:propose                        try, and write the result in CHANGELOG.md
 *   npm run loop:propose -- --candidate x.json  judge settings someone suggests
 *   npm run loop:propose -- --open-pr           if it wins, open a pull request for a person to decide on
 *   npm run loop:propose -- --synthetic         rehearse on made-up listeners, writes nothing
 *
 * It never merges, and settings only change when a person merges.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { env } from '../server/env.ts';
import { attempts, entry, log, readLogs, readTuning, writeTuning, type Tuning } from './files.ts';
import { changesBetween, tuningProblem, violations } from './guard.ts';
import { sessionsOf } from './replay.ts';
import { propose } from './search.ts';
import { synthesize } from './synthetic.ts';

const { values: o } = parseArgs({ options: { data: { type: 'string' }, candidate: { type: 'string' }, base: { type: 'string', default: 'master' }, 'open-pr': { type: 'boolean' }, synthetic: { type: 'boolean' } } });
const root = join(import.meta.dirname, '../..');
const git = (...a: string[]) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' }).trim();

const current = readTuning(), date = new Date().toISOString().slice(0, 10), tryNo = attempts() + 1;
let given: Tuning | undefined;
if (o.candidate) {
  const c = JSON.parse(readFileSync(o.candidate, 'utf8'));
  given = { version: current.version + 1, weights: c.weights, fadeSeconds: c.fadeSeconds };
  const problem = tuningProblem(given);
  if (problem) { console.error(problem); process.exit(2); }
}

const lines = o.synthetic ? synthesize(400, { taste: { key: 0.8, tempo: 0.1, energy: 0.1 }, strength: 0.7, bestFade: 5 }) : readLogs(join(o.data ?? env.data, 'sessions'));
const verdict = propose(sessionsOf(lines), current, tryNo, given), text = entry(tryNo, date, current, verdict);
console.log(o.synthetic ? `REHEARSAL on made-up listeners. Nothing here says anything about real ones.\n\n${text}` : text);
if (o.synthetic) process.exit(0);

if (!verdict.ok || !o['open-pr']) {
  log(text);
  console.log(verdict.ok ? 'It won. Run again with --open-pr to put it in front of a person.' : 'Written to loop/CHANGELOG.md.');
  process.exit(0);
}

if (git('status', '--porcelain')) { console.error('Commit or stash your changes first, so the pull request holds only this proposal.'); process.exit(2); }
const was = git('rev-parse', '--abbrev-ref', 'HEAD'), next = current.version + 1, branch = `loop/v${next}-try-${tryNo}`;
git('fetch', 'origin', o.base);
git('switch', '-c', branch, `origin/${o.base}`);
try {
  if (readTuning().version !== current.version) throw new Error(`origin/${o.base} has a different tuning from this checkout. Update first.`);
  writeTuning({ version: next, weights: verdict.candidate!.weights, fadeSeconds: verdict.candidate!.fadeSeconds });
  log(text);
  git('add', 'app/shared/tuning.json', 'app/loop');
  git('commit', '-m', `Propose tuning v${next}`);
  const bad = violations(changesBetween(root, `origin/${o.base}`, 'HEAD'));
  if (bad.length) throw new Error(bad.join('\n'));
  git('push', '-u', 'origin', branch);
  console.log(execFileSync('gh', ['pr', 'create', '--base', o.base, '--head', branch, '--title', `Tuning v${next}: Flow Score ${verdict.result!.base.score.toFixed(3)} to ${verdict.result!.next.score.toFixed(3)}`,
    '--body', `${text}\nA person decides on this. To undo it after merging: \`npm run loop:rollback\` in \`app/\`.`], { cwd: root, encoding: 'utf8' }));
} finally {
  git('switch', was);
}
