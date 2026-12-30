import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../shared/protocol.ts';

const file = join(import.meta.dirname, '../.env');
if (existsSync(file)) process.loadEnvFile(file);

export const env = {
  host: process.env.HOST || '127.0.0.1',
  port: Number(process.env.PORT) || 5173,
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/$/, ''),
  spotifyClientId: process.env.SPOTIFY_CLIENT_ID || '',
  youtubeKey: process.env.YOUTUBE_API_KEY || '',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  data: process.env.DATA_DIR || join(import.meta.dirname, '../.data'),
};

export function publicConfig(): Config {
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(env.host);
  const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
  const shareBase = env.publicUrl || `http://${loopback || !lan ? '127.0.0.1' : lan}:${env.port}`;
  return { shareBase, reachable: !!env.publicUrl || (!loopback && !!lan), youtubeKey: !!env.youtubeKey, spotifyClientId: env.spotifyClientId, googleClientId: env.googleClientId };
}
