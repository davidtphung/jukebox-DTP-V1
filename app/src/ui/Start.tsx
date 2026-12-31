import { useEffect, useState } from 'react';
import type { Config } from '../../shared/protocol.ts';
import { createRoom, passes } from '../room/client.ts';
import { REVIEW } from '../room/net.ts';
import { config as load, library } from '../session.ts';
import type { Added } from './AddSongs.tsx';
import { AddSheet, Composer, MixSheet, Reading, Walled } from './AddSongs.tsx';
import { Credit, Sheet, ThemeButton, toast } from './bits.tsx';
import { DottedMarble, Lockup } from './brand.tsx';
import { navigate } from './hooks.ts';
import { Side } from './Side.tsx';
import { HOME } from '../root.ts';

/** Songs picked on the start page, handed to the room as soon as it opens. */
export const carried: { room: string; add: Added | null } = { room: '', add: null };

export async function openRoom(add: Added | null, page = ''): Promise<boolean> {
  try {
    const name = localStorage.getItem('jukebox:name') ?? '', { id, host } = await createRoom(name ? `${name}'s room` : 'New room');
    passes.write(id, { name: name || 'Host', host });
    carried.room = id; carried.add = add;
    navigate(`/r/${id}${page}`);
    return true;
  } catch (e) { toast((e as Error).message); return false; }
}

function JoinSheet({ close }: { close(): void }) {
  const [text, set] = useState(''), [bad, fail] = useState(false);
  return <Sheet title="Join a room" close={close}><form style={{ display: 'grid', gap: 14 }} onSubmit={(e) => { e.preventDefault(); const id = /(?:^|\/r\/)([\w-]{6,40})(?:[/?#&]|$)/.exec(text.trim())?.[1]; if (!id) return fail(true); close(); navigate(`/r/${id}`); }}>
    <label className="over">Room link<input className="field" autoFocus autoComplete="off" value={text} aria-invalid={bad} onChange={(e) => { set(e.target.value); fail(false); }} /></label>{bad && <p role="alert" className="small" style={{ color: 'var(--bad)' }}>That doesn't look like a room link. Ask the host to send it again.</p>}<button className="btn solid">Join</button></form></Sheet>;
}

export function Start() {
  const [sheet, open] = useState<'join' | 'mix' | 'files' | null>(null), [busy, setBusy] = useState(false), [config, setConfig] = useState<Config | null>(null);
  useEffect(() => { void load().then(setConfig); }, []);
  const add = async (a: Added | null, page?: string) => { setBusy(true); const ok = await openRoom(a, page); setBusy(false); return ok; };
  const drop = (e: React.DragEvent) => { e.preventDefault(); void library.readDrop(e.dataTransfer).then((r) => { if (r.tracks.length) void add({ tracks: r.tracks }); else toast('There were no songs in there.'); }); };
  return <div className="app" onDragOver={(e) => e.preventDefault()} onDrop={drop}><Side s={null} page="" />
    <main id="main" className="panel" tabIndex={-1}><div className="top"><a className="brand phone-only" href={HOME} aria-label="Marble"><Lockup /></a><span className="grow" /><ThemeButton /></div>
      <div className="body hero"><DottedMarble /><h1>Everyone's music, one set</h1><p>Add a song to start a room. This device plays, everyone else adds from their phone.</p>
        <Composer tall busy={busy} add={add} files={() => open('files')} demo={() => void library.demoTracks().then((tracks) => add({ tracks }))} />
        <div style={{ width: 'min(760px, 100%)', marginTop: 12 }}><Walled config={config} /><Reading /></div>
        <div className="chips"><button className="btn line chip" onClick={() => open('join')}>Join a room</button><button className="btn line chip" onClick={() => open('mix')}>What can be mixed</button><button className="btn line chip" onClick={() => void add(null, '/ipod')}>iPod view</button></div>{REVIEW && <p className="small quiet" style={{ margin: '24px 0 0', maxWidth: 560 }}>Review copy. Everything runs in this browser, and your files stay on this device. Phones and Spotify need the full app.</p>}<div className="phone-only" style={{ marginTop: 20 }}><Credit /></div></div>
    </main>
    {sheet === 'join' && <JoinSheet close={() => open(null)} />}{sheet === 'mix' && <MixSheet close={() => open(null)} />}{sheet === 'files' && <AddSheet close={() => open(null)} add={add} host hostName="" />}
  </div>;
}
