import { Credit } from './bits.tsx';
import type { Session } from '../session.ts';
import { queueOf } from '../../shared/sequencer.ts';
import { useStore } from '../store.ts';
import { link } from './hooks.ts';
import { Icon, type IconName } from './icons.tsx';
import { openRoom } from './Start.tsx';
import { HOME } from '../root.ts';

export function People({ s }: { s: Session }) {
  const st = useStore(s.client, (v) => v.state)!, you = useStore(s.client, (v) => v.you), q = queueOf(st);
  const all = Object.values(st.members).filter((m) => m.online || q.some((i) => i.by === m.id)).sort((a, b) => Number(b.role === 'host') - Number(a.role === 'host') || Number(b.online) - Number(a.online));
  return <ul className="people" aria-label="In the room">{all.map((m) => { const n = q.filter((i) => i.by === m.id).length; return <li key={m.id} className={`person ${m.online ? '' : 'gone'}`}><span className="face" aria-hidden="true">{m.name[0]?.toUpperCase()}</span><span className="clip">{m.name}{m.id === you ? ' (you)' : ''}</span><span className="note">{!m.online ? 'Away' : m.role === 'host' ? 'Hosting' : n ? `${n} waiting` : 'None waiting'}</span></li>; })}</ul>;
}

export function Nav({ base, room, page }: { base: string; room: boolean; page: string }) {
  const items: [string, string, IconName][] = [...(room ? [['/ipod', 'iPod view', 'disc-3']] as [string, string, IconName][] : []), ['/render', 'Jukebox render', 'wand-sparkles'], ...(room ? [['/settings', 'Room settings', 'settings']] as [string, string, IconName][] : [])];
  return <nav className="nav" aria-label="Pages">{!room && <button onClick={() => void openRoom(null, '/ipod')}><Icon name="disc-3" />iPod view</button>}{items.map(([p, label, icon]) => <a key={p} {...link(base + p)} aria-current={page === p ? 'page' : undefined}><Icon name={icon} />{label}</a>)}</nav>;
}

export function Side({ s, page }: { s: Session | null; page: string }) {
  const base = s ? `/r/${s.client.id}` : '';
  return <aside className="side" aria-label="Rooms and pages"><a className="brand" {...link(base || '/')} aria-label={s ? 'DTP SONICS, back to the room' : 'DTP SONICS'}><Icon name="disc-3" size={22} />DTP SONICS</a>
    <button className="btn line new" onClick={() => (s ? window.open(HOME, '_blank', 'noopener') : void openRoom(null))}><Icon name="plus" />New room</button>
    {s ? <><h2>In the room</h2><People s={s} /></> : <div className="people" />}
    <Nav base={base} room={!!s} page={page} /><Credit /></aside>;
}
