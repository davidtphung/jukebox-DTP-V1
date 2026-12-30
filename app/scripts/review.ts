/** Puts the review build where GitHub Pages looks: the repository's docs folder. */
import { copyFileSync, cpSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const from = join(import.meta.dirname, '../dist-review'), to = join(import.meta.dirname, '../../docs');
rmSync(join(to, 'assets'), { recursive: true, force: true });
cpSync(from, to, { recursive: true });
// Any address below the folder is a page of the app. Pages shows 404.html for those.
copyFileSync(join(from, 'index.html'), join(to, '404.html'));
writeFileSync(join(to, '.nojekyll'), '');
