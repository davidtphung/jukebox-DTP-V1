/** npm run loop:rollback, or npm run loop:rollback -- 3 to go to a certain version. */
import { rollback } from './files.ts';

const to = process.argv[2] ? Number(process.argv[2]) : undefined;
try { console.log(`Back on v${rollback(new Date().toISOString().slice(0, 10), to)}. Restart the server to use it.`); } catch (e) { console.error((e as Error).message); process.exit(1); }
