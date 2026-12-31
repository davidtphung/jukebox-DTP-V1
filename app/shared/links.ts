/** The only links a room accepts. Everything is rebuilt from a validated id, never passed through. */
export type ParsedLink =
  | { source: 'youtube'; kind: 'video' | 'playlist'; id: string; /** The playlist a video was opened from. */ list?: string }
  | { source: 'spotify'; kind: 'track' | 'playlist'; id: string };

const YOUTUBE = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);

export function parseLink(input: string): ParsedLink | { error: string } {
  const text = input.trim();
  const uri = /^spotify:(track|playlist):([A-Za-z0-9]{22})$/.exec(text);
  if (uri) return { source: 'spotify', kind: uri[1] as 'track' | 'playlist', id: uri[2]! };
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return { error: "That isn't a link. Paste one from YouTube or Spotify." };
  }
  if (text.length > 2000 || !/^https?:$/.test(url.protocol) || url.username || url.port) return { error: "That link can't be used here." };
  const host = url.hostname.toLowerCase(), path = url.pathname.split('/').filter(Boolean);
  if (host === 'open.spotify.com') {
    const [kind, id] = path[0]?.startsWith('intl-') ? path.slice(1) : path;
    if ((kind === 'track' || kind === 'playlist') && /^[A-Za-z0-9]{22}$/.test(id ?? '')) return { source: 'spotify', kind, id: id! };
    return { error: 'Only Spotify tracks and playlists can be added.' };
  }
  if (host === 'youtu.be' || YOUTUBE.has(host)) {
    const video = host === 'youtu.be' ? path[0] : path[0] === 'watch' ? url.searchParams.get('v') : path[0] === 'shorts' || path[0] === 'live' ? path[1] : null;
    // A video opened from inside a playlist is treated as the video. People mean the thing they're watching.
    const list = url.searchParams.get('list') ?? '';
    if (video) return /^[A-Za-z0-9_-]{11}$/.test(video) ? { source: 'youtube', kind: 'video', id: video, ...(/^(PL|OLAK)[\w-]{10,62}$/.test(list) ? { list } : {}) } : { error: "That YouTube link looks incomplete." };
    if (/^RD/.test(list)) return { error: "YouTube Mixes are endless and personal, so they can't be added." };
    if (/^[A-Za-z0-9_-]{10,64}$/.test(list)) return { source: 'youtube', kind: 'playlist', id: list };
    return { error: 'Only YouTube videos and playlists can be added.' };
  }
  return { error: 'Only YouTube and Spotify links work here. You can also add your own audio files.' };
}
