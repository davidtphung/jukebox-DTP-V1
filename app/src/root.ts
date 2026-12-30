/**
 * Where the app lives. The server puts it at the top of an address. The review copy is plain files that can sit
 * in a folder (as on GitHub Pages) or at the top of a custom domain, so it works out which from its own address.
 */
const REVIEW = import.meta.env.MODE === 'review';
export const ROOT = REVIEW ? new URL(import.meta.url.replace(/assets\/[^/]*$/, '')).pathname.replace(/\/$/, '') : '';
export const HOME = `${ROOT}/`;

// Plain hosting only knows real files. public/go.js brings any other address here with the page it wanted.
const wanted = REVIEW ? new URLSearchParams(location.search).get('go') : null;
if (wanted && /^\/(?!\/)/.test(wanted)) history.replaceState(null, '', ROOT + wanted + location.hash);
