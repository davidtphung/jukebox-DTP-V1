/**
 * Where the app lives. The server puts it at the top of an address and answers for every page below it. The review
 * copy is plain files, in a folder or at the top of a domain, on hosts that only know real files. So there the page
 * of the app travels in the address after a question mark, and a reload or a shared link always finds it.
 *
 * The app's own files can also sit somewhere else, with just the page here. Then the page says where the folder is.
 */
const REVIEW = import.meta.env?.MODE === 'review';
const mine = REVIEW ? new URL(import.meta.url.replace(/assets\/[^/]*$/, '')) : null;
const folder = !mine ? '/' : (mine.origin === location.origin ? mine : new URL('.', location.href)).pathname;
const file = REVIEW ? /^[^/]*\.html$/.exec(location.pathname.startsWith(folder) ? location.pathname.slice(folder.length) : '')?.[0] : '';
export const HOME = folder + (file ?? '');

/** The address of a page of the app, like /r/abc/ipod. */
export const address = (path: string) => (!REVIEW ? path : path === '/' ? HOME : `${HOME}?go=${encodeURIComponent(path).replace(/%2F/g, '/')}`);
const go = () => { const p = new URLSearchParams(location.search).get('go'); return p && /^\/(?!\/)/.test(p) ? p : '/'; };
/** The page of the app that's open. */
export const here = () => (REVIEW ? go() : location.pathname || '/');

// public/go.js brings an address from before, or a mistyped one, here with everything that came after it.
if (REVIEW && go().includes('?')) { const [path, more] = go().split('?'); history.replaceState(null, '', `${address(path!)}&${more}${location.hash}`); }
