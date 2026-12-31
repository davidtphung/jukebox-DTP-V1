import { useEffect, useRef, useState } from 'react';
import type { Config } from '../../shared/protocol.ts';
import { loadScript } from '../sources/source.ts';
import { DottedMarble } from './brand.tsx';

/** Asks for a name, and a Google sign-in when the host wants one. */
export function Join({ room, host, config, needsSignIn, enter }: { room: string; host: boolean; config: Config | null; needsSignIn: boolean; enter(name: string, idToken?: string): void }) {
  const [name, set] = useState(() => localStorage.getItem('jukebox:name') ?? ''), [error, fail] = useState(''), google = useRef<HTMLDivElement>(null), latest = useRef(name);
  latest.current = name;
  const go = (idToken?: string) => { const n = latest.current.trim(); if (!n) { fail('Add a name so people know who picked the song.'); return document.getElementById('name')?.focus(); } localStorage.setItem('jukebox:name', n); enter(n, idToken); };
  useEffect(() => {
    if (!needsSignIn || !config?.googleClientId) return;
    loadScript('https://accounts.google.com/gsi/client').then(() => {
      const g = (window as any).google.accounts.id;
      g.initialize({ client_id: config.googleClientId, callback: (r: { credential: string }) => go(r.credential) });
      g.renderButton(google.current, { type: 'standard', shape: 'pill', size: 'large' });
    }).catch(() => fail("Google's sign-in couldn't load. Check your connection and reload."));
  }, [needsSignIn, config]);
  return <main id="main" className="hero" style={{ minHeight: '100dvh', padding: 24 }}><div><DottedMarble /></div><h1>{room || 'Join the room'}</h1><p>{host ? 'This device plays the music. Everyone else adds from theirs.' : 'Add songs from here. They play on the host’s device.'}</p>
    <form style={{ display: 'grid', gap: 14, width: 'min(340px, 100%)', textAlign: 'left' }} onSubmit={(e) => { e.preventDefault(); if (!needsSignIn) go(); }}>
      <label className="over">Your name<input id="name" className="field" autoFocus maxLength={30} autoComplete="given-name" value={name} aria-describedby={error ? 'name-error' : undefined} aria-invalid={!!error} onChange={(e) => { set(e.target.value); fail(''); }} /></label>
      {error && <p id="name-error" role="alert" className="small" style={{ color: 'var(--bad)' }}>{error}</p>}
      {needsSignIn ? <><p className="small quiet">The host asks guests to sign in with Google. Only your name and an account number are used, and nothing is posted.</p><div ref={google} style={{ minHeight: 44 }} /></> : <button className="btn solid">{host ? 'Open the room' : 'Join'}</button>}
    </form></main>;
}
