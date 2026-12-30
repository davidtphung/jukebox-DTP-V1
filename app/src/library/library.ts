import { DEMOS } from '../audio/demo.ts';
import { slow } from '../audio/work.ts';
import { sha256 } from '../../shared/sha256.ts';
import type { Track } from '../../shared/types.ts';
import { Store } from '../store.ts';
import { db } from './db.ts';

export interface SongFile { key: string; title: string; artist: string; duration: number; art?: Blob; handle?: FileSystemFileHandle; stamp?: string }
export type MissingKind = 'permission' | 'denied' | 'missing';
export class MissingFile extends Error { kind: MissingKind; constructor(kind: MissingKind) { super(kind); this.kind = kind; } }

type Listed = { name: string; get(): Promise<File>; handle?: FileSystemFileHandle };
const AUDIO = /\.(mp3|m4a|aac|flac|wav|ogg|oga|opus|aif|aiff)$/i;
const MAX = 400;

/** Demo songs are told apart by a key made from their title, in the same shape as a file's fingerprint. */
const demoKey = async (title: string) => `local:${await fingerprint(new TextEncoder().encode(`jukebox demo ${title}`).buffer as ArrayBuffer)}`;
const demoLength = (bpm: number) => (56 * 4 * 60) / bpm + 2;

async function fingerprint(data: ArrayBuffer) { return globalThis.crypto?.subtle ? sha256(data) : slow({ t: 'hash', data }, [data]); }

export interface LibraryView {
  /** Set while files are being read. */
  reading: { done: number; total: number } | null;
  /** Object URLs for artwork embedded in files on this device. */
  art: Record<string, string>;
  /** Songs whose file needs permission again. */
  locked: string[];
}

/** Songs on this device. Files are read here and never sent anywhere, except by a guest to the host's player. */
export class Library extends Store<LibraryView> {
  private files = new Map<string, File | Blob>();
  private songs = new Map<string, SongFile>();
  private demos = new Map<string, number>();
  private ready: Promise<void>;

  constructor() {
    super({ reading: null, art: {}, locked: [] });
    this.ready = this.restore();
  }

  private async restore() {
    for (const s of await db.all<SongFile>('files')) this.remember(s, false);
    await Promise.all(DEMOS.map(async (d, i) => this.demos.set(await demoKey(d.title), i)));
  }

  private remember(s: SongFile, save = true) {
    this.songs.set(s.key, s);
    if (s.art && !this.value.art[s.key]) this.set({ art: { ...this.value.art, [s.key]: URL.createObjectURL(s.art) } });
    if (save && s.handle) void db.put('files', s.key, s);
  }

  /** Every song this device has opened. */
  get list(): Track[] { return [...this.songs.values()].map(toTrack); }
  isDemo(key: string) { return this.demos.get(key); }

  async demoTracks(): Promise<Track[]> {
    await this.ready;
    return [...this.demos].map(([key, i]) => ({ key, source: 'local', title: DEMOS[i]!.title, artist: DEMOS[i]!.artist, art: '', duration: demoLength(DEMOS[i]!.bpm), link: '' }));
  }

  /** Reads tags and fingerprints. Tells songs already known by their name, size and date. */
  async read(list: Listed[]): Promise<{ tracks: Track[]; bad: string[]; over: number }> {
    await this.ready;
    const audio = list.filter((f) => AUDIO.test(f.name)), take = audio.slice(0, MAX), tracks: Track[] = [], bad: string[] = [];
    const known = new Map([...this.songs.values()].filter((s) => s.stamp).map((s) => [s.stamp!, s]));
    this.set({ reading: { done: 0, total: take.length } });
    try {
      for (const [n, f] of take.entries()) {
        try {
          const file = await f.get(), stamp = `${file.name}|${file.size}|${file.lastModified}`;
          let song = known.get(stamp);
          if (song) song = { ...song, handle: f.handle ?? song.handle };
          else song = { ...(await tags(file)), key: `local:${await fingerprint(await file.arrayBuffer())}`, stamp, handle: f.handle };
          this.files.set(song.key, file);
          this.remember(song);
          tracks.push(toTrack(song));
        } catch { bad.push(f.name); }
        this.set({ reading: { done: n + 1, total: take.length } });
      }
    } finally { this.set({ reading: null }); }
    this.set({ locked: this.value.locked.filter((k) => !this.files.has(k)) });
    return { tracks, bad: [...bad, ...(audio.length ? [] : list.slice(0, 1).map((f) => f.name))], over: audio.length - take.length };
  }

  readFiles(files: Iterable<File>) { return this.read([...files].map((f) => ({ name: f.name, get: async () => f }))); }

  /** Lets someone pick a folder. Null when they changed their mind. */
  async readFolder() {
    const pick = (window as any).showDirectoryPicker as undefined | ((o: object) => Promise<FileSystemDirectoryHandle>);
    if (!pick) return undefined;
    let dir: FileSystemDirectoryHandle;
    try { dir = await pick({ id: 'music', mode: 'read', startIn: 'music' }); } catch (e) { if ((e as Error).name === 'AbortError') return null; throw new MissingFile('denied'); }
    void db.put('folders', dir.name, dir);
    return this.read(await walk(dir));
  }

  /** Dropped files and folders. Handles are kept where the browser gives them. */
  async readDrop(data: DataTransfer) {
    // Everything has to be asked for before the first await, or the browser clears the list.
    const wait = [...data.items].filter((i) => i.kind === 'file').map((i) => {
      const file = i.getAsFile(), entry = i.webkitGetAsEntry?.();
      return { file, entry, handle: (i as any).getAsFileSystemHandle?.() as Promise<FileSystemHandle | null> | undefined };
    });
    const out: Listed[] = [];
    for (const w of wait) {
      const h = await w.handle?.catch(() => null);
      if (h?.kind === 'directory') out.push(...await walk(h as FileSystemDirectoryHandle));
      else if (h?.kind === 'file') out.push({ name: h.name, get: () => (h as FileSystemFileHandle).getFile(), handle: h as FileSystemFileHandle });
      else if (w.entry?.isDirectory) out.push(...await walkEntry(w.entry as FileSystemDirectoryEntry));
      else if (w.file) { const f = w.file; out.push({ name: f.name, get: async () => f }); }
    }
    return this.read(out);
  }

  /** A guest's file, fetched for this room. Kept until it has played, so a reload doesn't lose it. */
  async addGuest(key: string, blob: Blob) {
    this.files.set(key, blob);
    await db.put('guests', key, blob);
    const t = await tags(blob).catch(() => null);
    if (t?.art) this.remember({ ...t, key });
  }
  async forgetGuest(key: string) { if (await db.get('guests', key)) { await db.drop('guests', key); this.files.delete(key); } }

  async has(key: string): Promise<boolean> { return this.get(key).then(() => true, () => false); }

  async get(key: string): Promise<Blob> {
    await this.ready;
    const file = this.files.get(key) ?? await db.get<Blob>('guests', key);
    if (file) return file;
    const handle = this.songs.get(key)?.handle as (FileSystemFileHandle & { queryPermission?(o: object): Promise<PermissionState> }) | undefined;
    if (!handle) throw new MissingFile('missing');
    const may = await handle.queryPermission?.({ mode: 'read' }) ?? 'granted';
    if (may !== 'granted') {
      if (!this.value.locked.includes(key)) this.set({ locked: [...this.value.locked, key] });
      throw new MissingFile(may === 'denied' ? 'denied' : 'permission');
    }
    try { const f = await handle.getFile(); this.files.set(key, f); return f; } catch { throw new MissingFile('missing'); }
  }

  /** Asks for the folders again after a reload. Has to come from a click. */
  async unlock(): Promise<boolean> {
    const ask = async (h: any) => (await h.requestPermission?.({ mode: 'read' })) === 'granted';
    let ok = false;
    for (const f of await db.all<FileSystemDirectoryHandle>('folders')) ok = (await ask(f).catch(() => false)) || ok;
    for (const key of this.value.locked) { const h = this.songs.get(key)?.handle; if (h) ok = (await ask(h).catch(() => false)) || ok; }
    if (ok) this.set({ locked: [] });
    return ok;
  }
}

const toTrack = (s: SongFile): Track => ({ key: s.key, source: 'local', title: s.title, artist: s.artist, art: '', duration: s.duration, link: '' });

async function tags(file: Blob & { name?: string }): Promise<Omit<SongFile, 'key'>> {
  const { parseBlob, selectCover } = await import('music-metadata');
  const m = await parseBlob(file, { duration: true }), pic = selectCover(m.common.picture);
  if (!m.format.duration) throw new Error('no audio');
  return {
    title: m.common.title?.trim() || (file.name ?? 'Untitled').replace(/\.[^.]+$/, '').replace(/^\d+[ ._-]+/, ''), artist: m.common.artist?.trim() ?? '',
    duration: m.format.duration, ...(pic && /^image\/(jpeg|png|webp|gif)$/.test(pic.format) ? { art: new Blob([pic.data as Uint8Array<ArrayBuffer>], { type: pic.format }) } : {}),
  };
}

async function walk(dir: FileSystemDirectoryHandle, depth = 0): Promise<Listed[]> {
  const out: Listed[] = [];
  for await (const h of (dir as any).values() as AsyncIterable<FileSystemHandle>) {
    if (h.kind === 'file' && AUDIO.test(h.name)) out.push({ name: h.name, get: () => (h as FileSystemFileHandle).getFile(), handle: h as FileSystemFileHandle });
    else if (h.kind === 'directory' && depth < 6) out.push(...await walk(h as FileSystemDirectoryHandle, depth + 1));
    if (out.length > MAX * 4) break;
  }
  return out;
}

async function walkEntry(dir: FileSystemDirectoryEntry, depth = 0): Promise<Listed[]> {
  const reader = dir.createReader(), out: Listed[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no)).catch(() => []);
    if (!batch.length) return out;
    for (const e of batch) {
      if (e.isDirectory && depth < 6) out.push(...await walkEntry(e as FileSystemDirectoryEntry, depth + 1));
      else if (e.isFile && AUDIO.test(e.name)) out.push({ name: e.name, get: () => new Promise((ok, no) => (e as FileSystemFileEntry).file(ok, no)) });
    }
  }
}
