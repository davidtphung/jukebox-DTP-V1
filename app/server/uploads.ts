import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';

/** Guest files on their way to the host's player. Each one is deleted as soon as the player has it. */
export const MAX_FILE = 120 * 1024 * 1024;
export const MAX_ROOM = 1024 * 1024 * 1024;
const ID = /^[\w-]{4,32}$/;

export function looksLikeAudio(b: Buffer): boolean {
  const s = b.toString('latin1', 0, 12);
  return s.startsWith('ID3') || s.startsWith('fLaC') || s.startsWith('OggS') || (s.startsWith('RIFF') && s.slice(8) === 'WAVE')
    || s.slice(4, 8) === 'ftyp' || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0);
}

export class Uploads {
  private root: string;
  constructor(data: string) { this.root = join(data, 'uploads'); }

  private path(room: string, item: string) {
    if (!ID.test(room) || !ID.test(item)) throw new Error('bad id');
    return join(this.root, room, item);
  }

  has(room: string, item: string) { return existsSync(this.path(room, item)); }

  /** Resolves to an error message, or '' when the file was stored. */
  async receive(req: IncomingMessage, room: string, item: string, sha: string): Promise<string> {
    const final = this.path(room, item), tmp = `${final}.part`;
    await mkdir(join(this.root, room), { recursive: true });
    if (Number(req.headers['content-length'] ?? 0) > MAX_FILE) return 'That file is larger than 120 MB.';
    if (await this.size(room) > MAX_ROOM) return 'This room is holding too many uploads right now. Try again after a few songs.';
    const hash = createHash('sha256'), file = await open(tmp, 'w');
    let total = 0, error = '', head: Buffer = Buffer.alloc(0), checked = false;
    try {
      for await (const chunk of req as AsyncIterable<Buffer>) {
        total += chunk.length;
        if (total > MAX_FILE) { error = 'That file is larger than 120 MB.'; break; }
        if (!checked) {
          head = Buffer.concat([head, chunk]);
          if (head.length >= 12) { checked = true; if (!looksLikeAudio(head)) { error = "That doesn't look like an audio file."; break; } }
        }
        hash.update(chunk);
        await file.write(chunk);
      }
    } catch { error = 'The upload was interrupted.'; } finally { await file.close(); }
    if (!error && (!checked || hash.digest('hex') !== sha)) error = 'The upload was damaged on the way. Try again.';
    if (error) { await rm(tmp, { force: true }); return error; }
    await rename(tmp, final);
    return '';
  }

  async send(res: ServerResponse, room: string, item: string) {
    const p = this.path(room, item);
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': (await stat(p)).size, 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment' });
    createReadStream(p).on('error', () => res.destroy()).pipe(res);
  }

  drop(room: string, item: string) { return rm(this.path(room, item), { force: true }); }
  dropRoom(room: string) { return ID.test(room) ? rm(join(this.root, room), { recursive: true, force: true }) : Promise.resolve(); }

  private async size(room: string): Promise<number> {
    const names = await readdir(join(this.root, room)).catch(() => []);
    const sizes = await Promise.all(names.map((n) => stat(join(this.root, room, n)).then((s) => s.size, () => 0)));
    return sizes.reduce((a, b) => a + b, 0);
  }
}
