/** Puts the review build where GitHub Pages looks: the repository's docs folder. */
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const from = join(import.meta.dirname, '../dist-review'), to = join(import.meta.dirname, '../../docs');
rmSync(join(to, 'assets'), { recursive: true, force: true });
cpSync(from, to, { recursive: true });
// Any address below the folder is a page of the app. Pages shows 404.html for those, at whatever depth, so the
// script is named by full address: once for the repository's folder, once for a domain of its own.
const policy = /<meta http-equiv="Content-Security-Policy"[^>]*>/.exec(readFileSync(join(from, 'index.html'), 'utf8'))![0];
writeFileSync(join(to, '404.html'), `<!doctype html>
<html lang="en">
  <head>
    ${policy}
    <meta charset="utf-8" />
    <title>DTP SONICS</title>
    <script src="/jukebox-DTP-V1/go.js"></script>
    <script src="/go.js"></script>
  </head>
  <body><p>That page isn't here. <a href="/">Start again</a></p></body>
</html>
`);
writeFileSync(join(to, '.nojekyll'), '');
