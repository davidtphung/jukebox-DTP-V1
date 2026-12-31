import qrcode from 'qrcode-generator';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Config } from '../../shared/protocol.ts';
import { queueOf } from '../../shared/sequencer.ts';
import { passes, type RoomView } from '../room/client.ts';
import { api, asGuest } from '../room/net.ts';
import { library, Session } from '../session.ts';
import { useStore } from '../store.ts';
import { AddSheet, Composer, Reading, settle, Walled, type Added } from './AddSongs.tsx';
import { attempt, count, Credit, say, Sheet, State, ThemeButton, toast } from './bits.tsx';
import { cap, hostOf, navigate, ordinal, useMe, useRoom, useRoomState } from './hooks.ts';
import { Icon } from './icons.tsx';
import { IPod } from './IPod.tsx';
import { Join } from './Join.tsx';
import { NowPlaying } from './NowPlaying.tsx';
import { Queue } from './Queue.tsx';
import { Render } from './Render.tsx';
import { Settings } from './Settings.tsx';
import { Nav, People, Side } from './Side.tsx';
import { carried } from './Start.tsx';
import { address } from '../root.ts';
import { parseLink } from '../../shared/links.ts';

type SheetName = 'add' | 'invite' | 'keys' | 'people' | null;

function Invite({ s, config, close }: { s: Session; config: Config | null; close(): void }) {
  const url = (config?.shareBase ?? location.origin) + address(`/r/${s.client.id}`), st = useRoomState(s);
  const code = useMemo(() => { const q = qrcode(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); }, [url]);
  const share = () => (navigator.share ? navigator.share({ title: st.name, url }).catch(() => {}) : navigator.clipboard?.writeText(url).then(() => toast('Link copied.'), () => toast("Couldn't copy. Select the link instead.")));
  return <Sheet title="Invite people" close={close}>
    <p>Anyone with this link can add songs. The music plays here, on the host's device.</p>
    <div className="qr" role="img" aria-label="QR code for the room link" dangerouslySetInnerHTML={{ __html: code }} />
    <input className="field mono" readOnly aria-label="Room link" value={url} onFocus={(e) => e.target.select()} />
    {config?.preview && <><div className="box"><Icon name="info" /><p>This is the review copy. It has no server, so the link only works in this browser. Open the guest's side in another tab to see both halves of a room.</p></div><a className="btn line" href={`${url}&guest`} target="_blank" rel="noopener"><Icon name="external-link" size={17} />Open the guest's side</a></>}
    {config && !config.preview && !config.reachable && <div className="box"><Icon name="triangle-alert" /><p>This link only opens on this computer for now. To let people on your network join, start the server with HOST=0.0.0.0. The README shows how.</p></div>}
    <button className="btn solid" onClick={() => void share()}><Icon name="copy" />{'share' in navigator ? 'Share link' : 'Copy link'}</button>
  </Sheet>;
}

const KEYS: [string, string][] = [['Space', 'Play or pause'], ['Left and Right', 'Browse covers, or move 5 seconds on the position bar'], ['Shift + Left', 'Back to the start of the song'], ['Shift + Right', 'Next song'], ['Up and Down', 'Move through the queue, or change the volume'], ['Return', 'Open what a song can do'], ['Option + Up or Down', 'Move your own song'], ['Delete', 'Remove a song, with Undo'], ['/', 'Go to the link field'], ['M', 'Menu, in iPod view'], ['Escape', 'Close, or leave iPod view'], ['?', 'Show this list']];
const Keys = ({ close }: { close(): void }) => <Sheet title="Keyboard" close={close}><table><tbody>{KEYS.map(([k, what]) => <tr key={k}><th scope="row" className="mono" style={{ whiteSpace: 'nowrap' }}>{k}</th><td>{what}</td></tr>)}</tbody></table><p className="small quiet">Single letter keys can be turned off in Room settings.</p></Sheet>;

function Uploads({ s }: { s: Session }) {
  const list = useStore(s.work, (w) => w.uploads);
  return <>{list.map((u) => <div key={u.id} className="row"><div className="grow"><strong className="clip" style={{ display: 'block' }}>{u.title}</strong><p className="small quiet" role={u.error ? 'alert' : undefined}>{u.error || `Sending, ${Math.round(u.done * 100)} percent`}</p>{!u.error && <div className="bar" role="progressbar" aria-label={`Sending ${u.title}`} aria-valuenow={Math.round(u.done * 100)}><i style={{ width: `${u.done * 100}%` }} /></div>}</div><button className="icon-btn" aria-label={`${u.error ? 'Clear' : 'Cancel'} ${u.title}`} onClick={() => s.cancelUpload(u.id)}><Icon name="x" /></button></div>)}</>;
}

function Notices({ s }: { s: Session }) {
  const status = useRoom(s, (v) => v.status), online = useRoom(s, (v) => v.playerOnline), st = useRoomState(s), me = useMe(s), work = useStore(s.work, (w) => w), locked = useStore(library, (l) => l.locked.length), player = useRoom(s, (v) => v.player), host = hostOf(st);
  const mine = Object.values(st.items).filter((i) => i.by === me.id && i.status === 'pending').length, wait = Object.values(st.items).filter((i) => i.status !== 'queued').length;
  return <div role="status">
    {status === 'waiting' && <div className="notice"><Icon name="wifi-off" /><span className="grow">You're offline. The music keeps playing on {me.role === 'host' ? 'the device that plays it' : `${host}'s device`}. You can add songs again when you're back.</span><button className="btn line" onClick={() => s.client.open()}>Try again</button></div>}
    {status === 'live' && !online && me.role === 'guest' && <div className="notice"><Icon name="clock" /><span className="grow">Waiting for {host}. The queue's safe, and it starts again when they return.</span></div>}
    {player && work.toHear > 0 && <div className="notice"><Icon name="audio-lines" /><span className="grow">Listening to song {Math.min(work.heard + 1, work.toHear)} of {work.toHear} for tempo and key. You can play now, blends get better as this finishes.</span></div>}
    {player && locked > 0 && <div className="notice"><Icon name="folder-open" /><span className="grow">Your browser asks each time you come back before it opens your music folder.</span><button className="btn line" onClick={() => void library.unlock().then((ok) => { if (ok) s.hearAgain(); })}>Open folder</button></div>}
    {me.role === 'host' && wait > 0 && <div className="notice"><Icon name="check" /><span className="grow">{count(wait, 'song')} waiting for you to say yes.</span><button className="btn line" onClick={() => navigate(`/r/${s.client.id}/settings`)}>Look</button></div>}
    {me.role === 'guest' && mine > 0 && <div className="notice"><Icon name="clock" /><span className="grow">Waiting for a yes. {cap(host)} looks at songs before they join the queue.</span></div>}
  </div>;
}

/** Says what changed to people who can't see it, in words, grouped by the announcer. */
function useAnnouncer(s: Session) {
  useEffect(() => {
    s.client.onOp = (op, before) => {
      const after = s.client.value.state!, you = s.client.value.you;
      if (op.t === 'add') for (const i of op.items) if (i.by !== you && i.status === 'queued') { const n = queueOf(after).findIndex((x) => x.id === i.id) + 1; say(`${after.members[i.by]?.name ?? 'Someone'} added ${i.track.title}. It plays ${ordinal(n)}.`); }
      if (op.t === 'member' && op.member.online && !before.members[op.member.id]?.online && op.member.id !== you) say(`${op.member.name} is here.`);
      if (after.now?.id !== before.now?.id && after.now) say(`Now playing ${after.now.track.title}${after.now.track.artist ? `, ${after.now.track.artist}` : ''}.`);
    };
  }, [s]);
}

function Open({ s, page, config }: { s: Session; page: string; config: Config | null }) {
  const st = useRoomState(s), me = useMe(s), player = useRoom(s, (v) => v.player), [sheet, open] = useState<SheetName>(null), [letters, setLetters] = useState(localStorage.getItem('jukebox:letters') !== '0'), [dropping, setDropping] = useState(false), depth = useRef(0);
  const trouble = useStore(s.player, (v) => v.trouble);
  const host = me.role === 'host', here = Object.values(st.members).filter((m) => m.online).length, video = player && st.now?.track.source === 'youtube', ipod = page === '/ipod', base = `/r/${s.client.id}`;
  useAnnouncer(s);
  useEffect(() => { document.title = st.now ? `${st.now.track.title}, ${st.name}` : `${st.name}, DTP SONICS`; }, [st.now?.id, st.name]);
  const add = async (a: Added): Promise<boolean> => {
    const had = new Set([st.now?.id, ...Object.keys(st.items)]), n = 'tracks' in a ? a.tracks.length : 0;
    const p = 'link' in a ? s.addLink(a.link).then((note) => {
      const now = [s.client.value.state?.now, ...Object.values(s.client.value.state?.items ?? {})].filter((i) => !!i).filter((i) => i.by === me.id && !had.has(i.id));
      if (now.some((i) => i.status === 'pending')) return note;
      return [now.length > 1 ? `${now.length} songs added.` : now[0] ? `${now[0].track.title} added.` : 'Added.', note].filter(Boolean).join(' ');
    }) : s.addTracks(a.tracks);
    const l = 'link' in a ? parseLink(a.link) : null, list = l && 'list' in l ? l.list : undefined;
    // The video is what they were watching, so it's what goes in. The rest of its playlist is one press away.
    const all = list ? { label: 'Add the playlist', run: () => void add({ link: `https://www.youtube.com/playlist?list=${list}` }) } : undefined;
    return attempt(p, n === 1 && 'tracks' in a ? `${a.tracks[0]!.title} added.` : n ? `${count(n, 'song')} added.` : '', all);
  };
  useEffect(() => { if (carried.room === s.client.id && carried.add) { const a = carried.add; carried.add = null; void add(a); } }, []);
  const demo = () => void library.demoTracks().then((tracks) => add({ tracks }));

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement, field = el.closest?.('input:not([type=range]), textarea, select, [contenteditable]'), modal = document.querySelector('dialog[open], .menu');
      if (e.key === 'Escape' && ipod && !modal) return navigate(base);
      if (modal || field || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === ' ' && !el.closest?.('button, a, summary, input')) { e.preventDefault(); if (player) { s.arm(); s.player.toggle(); } }
      else if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && player) { e.preventDefault(); if (e.key === 'ArrowRight') void s.player.skip(); else s.player.seek(0); }
      else if (e.key === '/' && letters) { e.preventDefault(); if (page) navigate(base); setTimeout(() => document.getElementById('link')?.focus(), 0); }
      else if (e.key === '?' && letters) { e.preventDefault(); open('keys'); }
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, [s, player, page, letters, base]);
  // Moving to another page puts the reader at its start.
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } if (!ipod) document.getElementById('main')?.focus(); scrollTo(0, 0); document.getElementById('main')?.scrollTo(0, 0); }, [page]);

  const files = { onDragEnter: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { depth.current++; setDropping(true); } }, onDragLeave: () => { if (--depth.current <= 0) { depth.current = 0; setDropping(false); } }, onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }, onDrop: (e: React.DragEvent) => { depth.current = 0; setDropping(false); if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); void library.readDrop(e.dataTransfer).then((r) => settle(r, add)); } };
  const title = page === '/render' ? 'Jukebox render' : page === '/settings' ? 'Room settings' : st.name;
  return <div className={`${ipod ? '' : 'app'} ${dropping ? 'dropping' : ''}`} {...files}>
    {ipod ? null : <Side s={s} page={page} />}
    <main id="main" className={ipod ? 'pod' : 'panel'} tabIndex={-1}>
      {ipod ? <h1 className="sr">{st.name}, iPod view</h1> : <div className="top">{page && <button className="icon-btn phone-only" aria-label="Back to the room" onClick={() => navigate(base)}><Icon name="chevron-left" /></button>}
        <div className="two grow row" style={{ gap: '0 12px' }}><h1 className="clip">{title}</h1>{!page && <span className="quiet small clip">{count(here, 'person', 'people')}, {host ? "you're hosting" : hostOf(st) === 'the host' ? 'you\'re a guest' : `${hostOf(st)} is hosting`}</span>}</div>
        <ThemeButton /><button className="btn line chip wide-only" onClick={() => open('invite')}><Icon name="user-plus" size={17} />Invite</button><button className="icon-btn phone-only" aria-label="People and pages" onClick={() => open('people')}><Icon name="users" /></button></div>}
      {/* YouTube's player has to stay on screen, in one piece, for as long as it plays. So it lives above every page. */}
      <div className="stage" ref={s.setStage} hidden={!video || !!trouble} />
      {ipod ? <IPod s={s} leave={() => navigate(base)} add={() => open('add')} /> : <div className="body"><Walled config={config} /><Notices s={s} />
        {page === '/render' ? <Render s={s} /> : page === '/settings' ? <Settings s={s} config={config} letters={letters} setLetters={(v) => { localStorage.setItem('jukebox:letters', v ? '1' : '0'); setLetters(v); }} /> : <>
          <NowPlaying s={s} files={() => open('add')} demo={demo} />
          <div className="dock"><Composer add={add} files={() => open('add')} /></div>
          <div style={{ width: 'min(760px, 100%)', margin: '12px auto 0', display: 'grid', gap: 12 }}>{sheet !== 'add' && <><Reading /><Uploads s={s} /></>}</div>
          <Queue s={s} /></>}
      </div>}
    </main>
    {sheet === 'add' && <AddSheet close={() => open(null)} add={add} host={player} hostName={hostOf(st)} uploads={<Uploads s={s} />} />}
    {sheet === 'invite' && <Invite s={s} config={config} close={() => open(null)} />}
    {sheet === 'keys' && <Keys close={() => open(null)} />}
    {sheet === 'people' && <Sheet title="In the room" close={() => open(null)}><People s={s} /><button className="btn line" onClick={() => open('invite')}><Icon name="user-plus" size={17} />Invite people</button><div onClick={() => open(null)}><Nav base={base} room page={page} /></div><Credit /></Sheet>}
  </div>;
}

/** Everything before a room is open: finding it, asking for a name, and the ways it can end. */
export function Room({ id, page, config }: { id: string; page: string; config: Config | null }) {
  const [s, set] = useState<Session | null>(null), [info, setInfo] = useState<{ name: string; requireSignIn: boolean } | 'gone' | 'offline' | null>(null), hostToken = useRef<string | undefined>(undefined);
  if (hostToken.current === undefined) { hostToken.current = /(?:^#|&)host=([\w-]+)/.exec(location.hash)?.[1] ?? ''; if (hostToken.current) history.replaceState(null, '', location.pathname + location.search); if (asGuest) hostToken.current = ''; }
  const known = useRef(passes.read(id)).current;
  const start = (name: string, idToken?: string) => { const x = new Session(id, { ...known, name, ...(hostToken.current ? { host: hostToken.current } : {}) }, config?.spotifyClientId ?? ''); if (idToken) x.client.open(idToken); if (import.meta.env.DEV) (window as any).session = x; set(x); };
  const find = () => { setInfo(null); api(`/api/rooms/${encodeURIComponent(id)}`).then(async (r) => setInfo(r.ok ? await r.json() : r.status === 404 ? 'gone' : 'offline'), () => setInfo('offline')); };
  useEffect(find, [id]);
  const ready = info && typeof info === 'object' && config;
  useEffect(() => { if (ready && !s && known?.name && (known.host || known.token) && !info.requireSignIn) start(known.name); }, [ready]);
  useEffect(() => () => s?.end(), [s]);
  const own = { label: 'Start your own', run: () => navigate('/') }, Blank = ({ children }: { children: React.ReactNode }) => <main id="main" style={{ minHeight: '100dvh', display: 'grid', placeContent: 'center' }}>{children}</main>;
  if (info === 'gone') return <Blank><State level={1} icon="log-out" title="This room has ended" acts={[own]} focus>Rooms close after two quiet weeks, or the link has a typo in it.</State></Blank>;
  if (info === 'offline') return <Blank><State level={1} icon="wifi-off" title="Can't reach the room" acts={[{ label: 'Try again', run: find }]} focus>Check that you're on the same network as the host.</State></Blank>;
  if (!ready) return <Blank><State level={1} icon="loader-circle" title="Finding the room">One moment.</State></Blank>;
  if (!s) return known?.name && (known.host || known.token) && !info.requireSignIn ? <Blank><State level={1} icon="loader-circle" title="Finding the room">One moment.</State></Blank> : <Join room={info.name} host={!!hostToken.current || !!known?.host} config={config} needsSignIn={info.requireSignIn && !hostToken.current && !known?.host} enter={start} />;
  return <Live s={s} page={page} config={config} again={() => { set(null); find(); }} Blank={Blank} own={own} />;
}

function Live({ s, page, config, again, Blank, own }: { s: Session; page: string; config: Config | null; again(): void; Blank: React.FC<{ children: React.ReactNode }>; own: { label: string; run(): void } }) {
  const view = useStore(s.client, (v: RoomView) => v), reason = view.reason;
  useEffect(() => { if (reason === 'SIGN_IN') again(); }, [reason]);
  if (view.status === 'closed' && reason) return <Blank><State level={1} icon="ban" title={/removed/.test(reason) ? "You've been removed" : 'The room closed'} acts={[own]} focus>{/removed/.test(reason) ? 'The host took you out of this room.' : reason}</State></Blank>;
  if (!view.state) return <Blank><State level={1} icon="loader-circle" title="Finding the room">One moment.</State></Blank>;
  return <Open s={s} page={page} config={config} />;
}
