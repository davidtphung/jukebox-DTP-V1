import { useRef, useState } from 'react';
import type { Config } from '../../shared/protocol.ts';
import type { Track } from '../../shared/types.ts';
import { MissingFile } from '../library/library.ts';
import { library } from '../session.ts';
import { useStore } from '../store.ts';
import { count, Sheet, toast } from './bits.tsx';
import { Icon } from './icons.tsx';

export type Added = { link: string } | { tracks: Track[] };
type Read = Awaited<ReturnType<typeof library.read>>;

/** Turns what was read into songs to add, and says what was left out. */
export function settle(r: Read | null | undefined, add: (a: Added) => unknown) {
  if (!r) return;
  if (r.tracks.length) void add({ tracks: r.tracks });
  if (r.bad.length) toast(r.bad.length === 1 ? `${r.bad[0]} won't play here. MP3, M4A, FLAC, OGG and WAV work.` : `${count(r.bad.length, "file")} won't play here. MP3, M4A, FLAC, OGG and WAV work.`);
  else if (!r.tracks.length) toast('There were no songs in there.');
  if (r.over > 0) toast(`${r.over} left out. 400 songs at a time is the most.`);
}

/** The link field that sits at the heart of every screen. */
export function Composer({ add, files, tall, demo, busy }: { add(a: Added): Promise<boolean>; files(): void; tall?: boolean; demo?(): void; busy?: boolean }) {
  const [text, set] = useState(''), [going, setGoing] = useState(false), wait = busy || going, send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return document.getElementById('link')?.focus();
    if (going) return;
    setGoing(true);
    try { if (await add({ link: text.trim() })) set(''); } finally { setGoing(false); }
  };
  const button = <button className="icon-btn solid" aria-label="Add to queue" aria-busy={wait} disabled={busy}><span className={wait ? 'spin' : undefined} style={{ display: 'grid' }}><Icon name={wait ? 'loader-circle' : 'arrow-up'} /></span></button>;
  const mine = <button type="button" className="btn line chip" onClick={files}><Icon name="folder-open" size={17} /><span>My files</span></button>;
  return <form className={`composer ${tall ? 'tall' : ''}`} onSubmit={send}>
    <input id="link" type="text" inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false} aria-label="YouTube or Spotify link" placeholder={tall || innerWidth > 820 ? 'Paste a YouTube or Spotify link' : 'Paste a link'} value={text} onChange={(e) => set(e.target.value)} />
    {tall ? <>{mine}{demo && <button type="button" className="btn line chip" onClick={demo} disabled={busy}><Icon name="disc-3" size={17} /><span>Demo songs</span></button>}<span className="grow" />{button}</> : <>{mine}{button}</>}
  </form>;
}

/** Where the full site is, for copies of this page that live somewhere with other sites blocked. Set when such a copy is built. */
const FULL = import.meta.env?.VITE_FULL_SITE as string | undefined;

/** Said up front where links can't work, so nobody has to find out by trying. */
export function Walled({ config }: { config: Config | null }) {
  return config?.walled ? <div className="notice"><Icon name="info" /><span className="grow">YouTube and Spotify links can't open on this page. Your own files and the demo songs work.</span>{FULL && <a className="btn line" href={FULL} target="_blank" rel="noopener">Open the full site</a>}</div> : null;
}

export function Reading() {
  const r = useStore(library, (l) => l.reading);
  return r && r.total > 0 ? <div role="status"><p className="small quiet" style={{ marginBottom: 6 }}>Reading {r.done} of {count(r.total, 'song')}</p><div className="bar"><i style={{ width: `${(r.done / r.total) * 100}%` }} /></div></div> : null;
}

export function AddSheet({ close, add, host, hostName, uploads }: { close(): void; add(a: Added): Promise<boolean>; host: boolean; hostName: string; uploads?: React.ReactNode }) {
  const [tab, set] = useState<'link' | 'files' | 'demo'>('files'), input = useRef<HTMLInputElement>(null), [denied, deny] = useState(false), [link, setLink] = useState('');
  const folder = async () => {
    try { const r = await library.readFolder(); if (r === undefined) document.getElementById('folder')?.click(); else settle(r, add); } catch (e) { if (e instanceof MissingFile) deny(true); }
  };
  const picked = (e: React.ChangeEvent<HTMLInputElement>) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void library.readFiles(f).then((r) => settle(r, add)); };
  const tabs = [['link', 'Link'], ['files', 'My files'], ['demo', 'Demo']] as const;
  const keys = (e: React.KeyboardEvent) => { const n = tabs.findIndex(([k]) => k === tab), to = e.key === 'ArrowRight' ? n + 1 : e.key === 'ArrowLeft' ? n - 1 : NaN; if (!Number.isNaN(to)) { e.preventDefault(); const t = tabs[(to + 3) % 3]![0]; set(t); document.getElementById(`tab-${t}`)?.focus(); } };
  return <Sheet title="Add songs" close={close}>
    <div className="tabs" role="tablist" aria-label="Where from" onKeyDown={keys}>{tabs.map(([k, name]) => <button key={k} id={`tab-${k}`} role="tab" aria-selected={tab === k} aria-controls="tab-panel" tabIndex={tab === k ? 0 : -1} onClick={() => set(k)}>{name}</button>)}</div>
    <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} style={{ display: 'grid', gap: 16 }}>
      {tab === 'link' && <form className="row" onSubmit={async (e) => { e.preventDefault(); if (link.trim() && await add({ link: link.trim() })) { setLink(''); close(); } }}>
        <input className="field grow" autoComplete="off" spellCheck={false} aria-label="YouTube or Spotify link" placeholder="Paste a link" value={link} onChange={(e) => setLink(e.target.value)} /><button className="btn solid">Add</button></form>}
      {tab === 'link' && <p className="small quiet">A YouTube video or playlist, or a Spotify song or playlist. YouTube plays in YouTube's own player, under <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">YouTube's terms</a>.</p>}
      {tab === 'files' && <>
        <div className="drop"><Icon name="upload" size={28} />
          <p className="small quiet">{denied ? 'Your browser said no to that folder. You can still pick files one at a time.' : `MP3, M4A, FLAC, OGG or WAV${host ? '' : ', up to 120 MB each'}`}</p>
          <div className="row"><button className="btn line" onClick={() => input.current?.click()}>Choose files</button>{host && !denied && <button className="btn" onClick={() => void folder()}>Choose a folder</button>}</div>
          <input ref={input} id="files" type="file" multiple accept="audio/*,.flac,.m4a,.opus" hidden onChange={picked} /><input id="folder" type="file" multiple hidden onChange={picked} {...{ webkitdirectory: '' }} />
        </div>
        <Reading />{uploads}
        <div className="box"><Icon name="lock" /><p>{host ? 'Your files stay on this device. Nothing is uploaded.' : `Your file goes to ${hostName}'s player for this room only, and the server deletes its copy once it arrives. Only add music you own or may share.`}</p></div>
      </>}
      {tab === 'demo' && <div className="drop"><Icon name="disc-3" size={28} /><p className="small quiet">Six original songs this app makes from arithmetic. Nobody owns them, and they blend nicely.</p><button className="btn solid" onClick={async () => { if (await add({ tracks: await library.demoTracks() })) close(); }}>Add the demo songs</button></div>}
    </div>
  </Sheet>;
}

export function MixSheet({ close }: { close(): void }) {
  const rows = [['Your own files', 'Yes', 'Yes', 'Yes'], ['Spotify', 'No', 'No', 'Fades out, then in'], ['YouTube', 'No', 'No', 'Fades out, then in']];
  return <Sheet title="What can be mixed" close={close}>
    <p>Only files on your own device can be blended, because only there may the app touch the sound. Spotify and YouTube play through their own players, one after the other.</p>
    <div style={{ overflowX: 'auto' }} tabIndex={0} role="region" aria-label="Comparison"><table><thead><tr><th scope="col">From</th><th scope="col">Tempo and key</th><th scope="col">Beat-matched</th><th scope="col">Fade</th></tr></thead><tbody>{rows.map((r) => <tr key={r[0]}>{r.map((c, i) => i ? <td key={i}>{c}</td> : <th key={i} scope="row">{c}</th>)}</tr>)}</tbody></table></div>
    <p className="small quiet">Playing Spotify needs the host's own Premium account. YouTube videos stay on screen while they play.</p>
  </Sheet>;
}
