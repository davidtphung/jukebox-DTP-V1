import type { ParsedLink } from '../shared/links.ts';
import type { Track } from '../shared/types.ts';

/** YouTube link -> tracks, using metadata only. No audio or video is ever requested here. */
export class ResolveError extends Error {}
class Unreached extends ResolveError {}
const UNREACHED = "Couldn't reach YouTube. Try again in a moment.";

const API = 'https://www.googleapis.com/youtube/v3';
const clean = (s: unknown, max = 200) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max);

export function parseDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  return m ? Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0) : 0;
}

export function videoTrack(id: string, title: string, channel: string, duration = 0): Track {
  return {
    key: `youtube:${id}`, source: 'youtube', title: clean(title) || 'YouTube video', artist: clean(channel).replace(/ - Topic$/, ''),
    art: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, duration, link: `https://www.youtube.com/watch?v=${id}`,
  };
}

async function call(path: string, params: Record<string, string>, key: string, get: typeof fetch) {
  // The key goes in a header, so it can't end up in logs of URLs.
  const r = await get(`${API}/${path}?${new URLSearchParams(params)}`, { headers: { 'X-Goog-Api-Key': key }, signal: AbortSignal.timeout(10_000) }).catch(() => {
    throw new ResolveError("Couldn't reach YouTube. Try again in a moment.");
  });
  if (r.ok) return r.json();
  const reason = (await r.json().catch(() => null))?.error?.errors?.[0]?.reason;
  if (r.status === 404) throw new ResolveError('YouTube has no playlist at that link. It may be private.');
  if (reason === 'quotaExceeded' || r.status === 429) throw new ResolveError("Today's YouTube lookups are used up. Single videos still work.");
  throw new ResolveError('YouTube refused the lookup. The host should check the YouTube API key.');
}

/**
 * Without a key, YouTube only answers about one video at a time. So the browser that has the link reads the playlist
 * in YouTube's own player and sends the ids, and the titles are looked up here one by one.
 */
export async function resolveYouTube(link: Extract<ParsedLink, { source: 'youtube' }>, key: string, max: number, get: typeof fetch = fetch, read: string[] = []): Promise<Track[]> {
  if (link.kind === 'video' && !key) return [await viaOembed(link.id, get)];
  if (!key) return each(read.slice(0, max), get);
  let ids = [link.id];
  if (link.kind === 'playlist') {
    ids = [];
    let page = '';
    do {
      const d = await call('playlistItems', { part: 'contentDetails', maxResults: '50', playlistId: link.id, ...(page && { pageToken: page }) }, key, get);
      ids.push(...(d.items ?? []).map((i: any) => String(i.contentDetails?.videoId)).filter((v: string) => /^[\w-]{11}$/.test(v)));
      page = d.nextPageToken ?? '';
    } while (page && ids.length < max);
    ids = ids.slice(0, max);
  }
  const tracks: Track[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const d = await call('videos', { part: 'snippet,contentDetails,status', id: ids.slice(i, i + 50).join(',') }, key, get);
    const found = new Map<string, any>((d.items ?? []).map((v: any) => [v.id, v]));
    for (const id of ids.slice(i, i + 50)) {
      const v = found.get(id);
      if (v?.status?.embeddable) tracks.push(videoTrack(id, v.snippet?.title, v.snippet?.channelTitle, parseDuration(v.contentDetails?.duration ?? '')));
    }
  }
  if (!tracks.length) throw new ResolveError(link.kind === 'video' ? "That video can't be played outside YouTube." : 'Nothing in that playlist can be played outside YouTube.');
  return tracks;
}

async function each(ids: string[], get: typeof fetch): Promise<Track[]> {
  if (!ids.length) throw new ResolveError("YouTube wouldn't open that playlist. It may be private or empty.");
  const found: (Track | null)[] = ids.map(() => null);
  let next = 0, unreached = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let i = next++; i < ids.length; i = next++) {
      found[i] = await viaOembed(ids[i]!, get).catch((e) => { if (e instanceof Unreached) unreached++; return null; });
      // YouTube can't be reached at all, so asking about the rest would only keep people waiting.
      if (unreached > 5 && !found.some((t) => t)) next = ids.length;
    }
  }));
  const tracks = found.filter((t): t is Track => !!t);
  if (!tracks.length) throw new ResolveError(unreached ? UNREACHED : 'Nothing in that playlist can be played outside YouTube.');
  return tracks;
}

async function viaOembed(id: string, get: typeof fetch): Promise<Track> {
  const r = await get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, { signal: AbortSignal.timeout(10_000) }).catch(() => { throw new Unreached(UNREACHED); });
  if (r.status === 429 || r.status >= 500) throw new Unreached(UNREACHED);
  if (!r.ok) throw new ResolveError("That video is private, or can't be played outside YouTube.");
  const d = await r.json();
  return videoTrack(id, d.title, d.author_name);
}

/** Tracks described by a client. Rebuilt field by field: nothing unexpected gets into the room. */
export function checkTrack(t: any, allowed: Track['source']): Track | null {
  const key = String(t?.key ?? '');
  const shape = { local: /^local:[0-9a-f]{64}$/, spotify: /^spotify:[A-Za-z0-9]{22}$/, youtube: /^youtube:[\w-]{11}$/ }[allowed];
  if (!shape?.test(key)) return null;
  const id = key.slice(key.indexOf(':') + 1);
  const art = String(t.art ?? '');
  return {
    key, source: allowed, title: clean(t.title) || 'Untitled', artist: clean(t.artist),
    art: allowed === 'spotify' && /^https:\/\/([\w-]+\.)*(scdn\.co|spotifycdn\.com)\/[\w./-]*$/.test(art) ? art : '',
    duration: Number.isFinite(t.duration) ? Math.min(Math.max(0, t.duration), 86400) : 0,
    link: allowed === 'spotify' ? `https://open.spotify.com/track/${id}` : '',
    ...(allowed === 'local' && t.analysis ? { analysis: checkAnalysis(t.analysis) ?? undefined } : {}),
  };
}

export function checkAnalysis(a: any): Track['analysis'] | null {
  const n = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : NaN);
  const out = {
    bpm: n(a?.bpm, 0, 400), beatConfidence: n(a?.beatConfidence, 0, 1), firstBeat: n(a?.firstBeat, -10, 600), beatLength: n(a?.beatLength, 0.1, 5),
    downbeat: n(a?.downbeat, 0, 3), camelot: /^(1[0-2]|[1-9])[AB]$/.test(a?.camelot) ? String(a.camelot) : '', keyName: clean(a?.keyName, 20),
    keyConfidence: n(a?.keyConfidence, 0, 1), gainDb: n(a?.gainDb, -40, 40),
    barEnergy: Array.isArray(a?.barEnergy) ? a.barEnergy.slice(0, 2000).map((v: unknown) => n(v, -100, 10)) : [],
  };
  return [out.bpm, out.beatConfidence, out.firstBeat, out.beatLength, out.downbeat, out.keyConfidence, out.gainDb, ...out.barEnergy].some(Number.isNaN) ? null : out;
}
