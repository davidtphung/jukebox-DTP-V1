/**
 *   npm run loop:watch                    keep checking, once an hour
 *   npm run loop:watch -- --every 10      every 10 minutes
 *   npm run loop:report                   check once and print the last 7 days
 *   npm run loop:approve                  say yes or no to a waiting suggestion
 *   npm run loop:rehearse                 watch it work on made-up listeners, in a folder it throws away
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { env } from '../server/env.ts';
import { decide, line, readProposal, reconcile, report } from './controller.ts';
import { APP } from './files.ts';
import { synthesize } from './synthetic.ts';

const { values: o, positionals: [what = 'watch'] } = parseArgs({ allowPositionals: true, options: { data: { type: 'string' }, every: { type: 'string', default: '60' }, days: { type: 'string', default: '7' } } });
const place = { data: o.data ?? env.data };

function watch() {
  const minutes = Number(o.every), lock = join(place.data, 'loop/lock');
  if (!(minutes >= 1)) { console.error('--every takes minutes, 1 or more.'); process.exit(2); }
  mkdirSync(join(place.data, 'loop'), { recursive: true });
  // Two of these would each spend a try on the same sessions.
  for (;;) {
    try { writeFileSync(lock, String(process.pid), { flag: 'wx' }); break; } catch {
      const pid = Number(readFileSync(lock, 'utf8'));
      try { process.kill(pid, 0); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ESRCH') { rmSync(lock, { force: true }); continue; } }
      console.error(`Already running (process ${pid}).`); process.exit(1);
    }
  }
  process.on('exit', () => rmSync(lock, { force: true }));
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(0));
  let said = '';
  const check = () => {
    // One bad check must not end the loop. The next one starts from what is on disk.
    try { const e = reconcile(place); if (e.phase + e.why !== said) { said = e.phase + e.why; console.log(line(e)); } } catch (e) { console.error(`${new Date().toISOString()}  This check failed: ${(e as Error).message}`); }
    setTimeout(check, minutes * 60_000);
  };
  check();
}

async function approve() {
  const best = readProposal(place);
  if (!best) return console.log('Nothing is waiting for a decision.');
  if (!process.stdin.isTTY) { console.error('A person has to answer this, in a terminal.'); process.exitCode = 1; return; }
  console.log(`v${best.from + 1}: key ${best.weights.key}, tempo ${best.weights.tempo}, energy ${best.weights.energy}, fade ${best.fadeSeconds} s\nFlow Score ${best.before.toFixed(3)} to ${best.after.toFixed(3)}. ${best.why}`);
  const ask = createInterface({ input: process.stdin, output: process.stdout }), said = (await ask.question(`Type v${best.from + 1} to use it, no to turn it down, anything else to leave it waiting: `)).trim();
  ask.close();
  if (said === `v${best.from + 1}`) console.log(`On v${decide(place, true)}. Run npm run build and restart the server. To undo: npm run loop:rollback.`);
  else if (said === 'no') console.log(`Staying on v${decide(place, false)}.`);
  else console.log('Left waiting.');
}

function rehearse() {
  const app = mkdtempSync(join(tmpdir(), 'loop-')), data = join(app, 'data'), here = { app, data };
  try {
    for (const d of ['shared', 'loop/tunings', 'data/sessions']) mkdirSync(join(app, d), { recursive: true });
    for (const f of ['shared/tuning.json', 'loop/CHANGELOG.md']) cpSync(join(APP, f), join(app, f));
    console.log('REHEARSAL on made-up listeners. Nothing here says anything about real ones.\n');
    const world = { taste: { key: 0.8, tempo: 0.1, energy: 0.1 }, strength: 0.7, bestFade: 5 };
    for (let day = 0; day < 14; day++) {
      if (day) writeFileSync(join(data, `sessions/${day}.jsonl`), synthesize(100, world, day).map((d) => JSON.stringify(d)).join('\n'));
      const e = reconcile(here, new Date(Date.UTC(2030, 0, 1 + day, 9)));
      console.log(line(e));
      if (e.phase === 'needs-person') break;
    }
  } finally { rmSync(app, { recursive: true, force: true }); }
}

if (what === 'watch') watch();
else if (what === 'report') { reconcile(place); console.log(report(place, Number(o.days) || 7)); }
else if (what === 'approve') await approve();
else if (what === 'rehearse') rehearse();
else { console.error(`Unknown: ${what}`); process.exit(2); }
