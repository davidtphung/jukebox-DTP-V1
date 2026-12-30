/**
 * The fence around the improvement loop. A loop branch may only touch the files listed here, and may
 * add tests but never remove or loosen one. Auth, secrets, licences, the score, the replay harness, this
 * file and the approval step are all outside it.
 *
 *   node loop/guard.ts <base> [head]
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const MAY_CHANGE = [/^app\/shared\/tuning\.json$/, /^app\/loop\/CHANGELOG\.md$/, /^app\/loop\/tunings\/v\d+\.json$/, /^app\/loop\/prompts\/[\w-]+\.md$/];
const MAY_ADD_TO = /^app\/tests\/unit\/[\w-]+\.test\.ts$/;

export interface Change { path: string; added: number; removed: number; status: string }

export function violations(changes: Change[]): string[] {
  return changes.flatMap((c) => {
    if (MAY_ADD_TO.test(c.path)) return c.removed || c.status === 'D' ? [`${c.path}: the loop can add tests, not change or remove them.`] : [];
    if (!MAY_CHANGE.some((r) => r.test(c.path))) return [`${c.path}: outside what the loop may touch.`];
    return c.status === 'D' ? [`${c.path}: the loop can't delete files.`] : [];
  });
}

/** The tuning itself is checked too, so a proposal can't smuggle in anything but sensible numbers. */
export function tuningProblem(t: any): string | null {
  const keys = (o: object) => Object.keys(o).sort().join();
  if (!t || typeof t !== 'object' || keys(t) !== 'fadeSeconds,version,weights' || !t.weights || keys(t.weights) !== 'energy,key,tempo') return 'tuning.json has the wrong shape.';
  if (!Number.isInteger(t.version) || t.version < 1) return 'The version must be a whole number.';
  if (Object.values(t.weights).some((w) => typeof w !== 'number' || !(w >= 0.05 && w <= 0.9))) return 'Each weight must be between 0.05 and 0.9.';
  return typeof t.fadeSeconds === 'number' && t.fadeSeconds >= 1 && t.fadeSeconds <= 10 ? null : 'The fade must be 1 to 10 seconds.';
}

export function changesBetween(root: string, base: string, head: string): Change[] {
  const git = (...a: string[]) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' });
  const range = `${base}...${head}`;
  const status = new Map(git('diff', '--no-renames', '--name-status', range).trim().split('\n').filter(Boolean).map((l) => l.split('\t') as [string, string]).map(([s, p]) => [p, s]));
  return git('diff', '--no-renames', '--numstat', range).trim().split('\n').filter(Boolean).map((l) => {
    const [a, r, path] = l.split('\t') as [string, string, string];
    // Binary files show "-", which counts as a change that can't be read.
    return { path, added: Number(a) || 0, removed: r === '-' ? 1 : Number(r), status: status.get(path) ?? 'M' };
  });
}

if (import.meta.main) {
  const root = join(import.meta.dirname, '../..'), [base, head = 'HEAD'] = process.argv.slice(2);
  if (!base) { console.error('Usage: node loop/guard.ts <base> [head]'); process.exit(2); }
  const bad = violations(changesBetween(root, base, head));
  let tuning: string | null;
  try { tuning = tuningProblem(JSON.parse(execFileSync('git', ['-C', root, 'show', `${head}:app/shared/tuning.json`], { encoding: 'utf8' }))); } catch { tuning = 'tuning.json could not be read.'; }
  if (tuning) bad.push(tuning);
  if (bad.length) { console.error(`Not allowed:\n${bad.map((b) => `  ${b}`).join('\n')}`); process.exit(1); }
  console.log('Within the fence.');
}
