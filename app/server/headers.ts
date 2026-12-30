/**
 * Only the streaming players' own hosts are allowed beyond this server. The analysis worker
 * gets its own policy because Essentia's WASM glue builds functions from strings; the page
 * itself never needs unsafe-eval.
 */
export const page = [
  "default-src 'self'",
  "script-src 'self' https://sdk.scdn.co https://www.youtube.com https://accounts.google.com/gsi/client",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "img-src 'self' blob: data: https://i.ytimg.com https://*.scdn.co https://*.spotifycdn.com",
  "media-src 'self' blob:",
  "connect-src 'self' ws: wss: https://api.spotify.com https://accounts.spotify.com https://*.spotify.com https://*.scdn.co https://accounts.google.com/gsi/",
  'frame-src https://www.youtube.com https://www.youtube-nocookie.com https://sdk.scdn.co https://accounts.google.com/gsi/',
  "worker-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');
const worker = "default-src 'none'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; connect-src 'self'";

export function headersFor(path: string): Record<string, string> {
  return {
    'Content-Security-Policy': /worker[^/]*\.[jt]s$/.test(path) ? worker : page,
    'X-Content-Type-Options': 'nosniff',
    // YouTube's player needs to know which site embeds it.
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  };
}
