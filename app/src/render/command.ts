/** Builds the command for OpenAI's Jukebox. This app never runs it: it needs a large GPU and an old PyTorch. */
export const PROMPT_SECONDS = 12;
/** A cost cap. New audio costs roughly nine minutes of GPU time per second. */
export const MAX_NEW_SECONDS = 60;
const GPU_MINUTES_PER_SECOND = 9;

export interface RenderJob { id: string; title: string; key: string; from: number; seconds: number; genre: string; artist: string; label: string; status: 'waiting' | 'cancelled'; made: number }

/** Artists and genres that are in the model's own list, checked against jukebox/data/ids. */
export const STYLES: { label: string; genre: string; artist: string }[] = [
  { label: 'Classic Pop, in the style of Elvis Presley', genre: 'Classic Pop', artist: 'Elvis Presley' },
  { label: 'Classic Pop, in the style of Frank Sinatra', genre: 'Classic Pop', artist: 'Frank Sinatra' },
  { label: 'Jazz, in the style of Ella Fitzgerald', genre: 'Jazz', artist: 'Ella Fitzgerald' },
  { label: 'Blues Rock, in the style of Joe Bonamassa', genre: 'Blues Rock', artist: 'Joe Bonamassa' },
  { label: 'Country, in the style of Alan Jackson', genre: 'Country', artist: 'Alan Jackson' },
  { label: 'Pop, in the style of Céline Dion', genre: 'Pop', artist: 'Céline Dion' },
];

export function timeFor(newSeconds: number): string {
  const h = (newSeconds * GPU_MINUTES_PER_SECOND) / 60;
  if (h < 1) return `about ${Math.round(h * 60)} minutes`;
  const n = Number(h.toFixed(h < 3 ? 1 : 0));
  return `about ${n} hour${n === 1 ? '' : 's'}`;
}

/** Null when it can go ahead, otherwise a sentence about why not. */
export function problem(o: { from: number; seconds: number; duration: number }): string | null {
  if (!(o.from >= PROMPT_SECONDS) || o.duration < PROMPT_SECONDS) return 'Jukebox needs 12 seconds of music before the point you choose.';
  if (o.from > o.duration + 0.01) return 'That point is past the end of the song.';
  if (!(o.seconds >= 1)) return 'Ask for at least one second.';
  if (o.seconds > MAX_NEW_SECONDS) return `${o.seconds} seconds would take ${timeFor(o.seconds)}. This room's limit is ${MAX_NEW_SECONDS} seconds.`;
  return null;
}

/** Quoted for a POSIX shell. Nothing inside single quotes is special, except the quote itself. */
export const quote = (s: string) => (/^[\w./:=,@%+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

export const fileName = (title: string, from: number) => `${title.normalize('NFKD').replace(/[^\w -]/g, '').replace(/^[\s-]+/, '').trim().replace(/\s+/g, '-').slice(0, 40).toLowerCase() || 'song'}-${Math.round(from)}s.wav`;

/**
 * The 5b model, because no lyrics are given. Jukebox reads its prompt from the start of the file, so the file holds exactly the 12 seconds to
 * continue from. Its sample length counts the prompt too.
 */
export function buildCommand(o: { title: string; from: number; seconds: number; genre: string; artist: string }): string {
  const file = fileName(o.title, o.from);
  return ['python', 'jukebox/sample.py', '--model=5b', `--name=${file.replace(/\.wav$/, '')}`, '--levels=3', '--mode=primed', `--audio_file=${file}`, `--prompt_length_in_seconds=${PROMPT_SECONDS}`,
    `--sample_length_in_seconds=${PROMPT_SECONDS + o.seconds}`, '--total_sample_length_in_seconds=180', '--sr=44100', '--n_samples=3', '--hop_fraction=0.5,0.5,0.125', `--artist=${o.artist}`, `--genre=${o.genre}`].map(quote).join(' ');
}

/** 16-bit WAV of the part between two times. */
export function toWav(channels: Float32Array[], sr: number, from: number, to: number): ArrayBuffer {
  const a = Math.max(0, Math.round(from * sr)), b = Math.min(channels[0]!.length, Math.round(to * sr)), n = Math.max(0, b - a), c = channels.length, bytes = new ArrayBuffer(44 + n * c * 2), out = new DataView(bytes);
  const text = (at: number, s: string) => [...s].forEach((ch, i) => out.setUint8(at + i, ch.charCodeAt(0)));
  text(0, 'RIFF'); out.setUint32(4, 36 + n * c * 2, true); text(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, c, true);
  out.setUint32(24, sr, true); out.setUint32(28, sr * c * 2, true); out.setUint16(32, c * 2, true); out.setUint16(34, 16, true); text(36, 'data'); out.setUint32(40, n * c * 2, true);
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) { const v = Math.max(-1, Math.min(1, channels[k]![a + i]!)); out.setInt16(44 + (i * c + k) * 2, v < 0 ? v * 32768 : v * 32767, true); }
  return bytes;
}
