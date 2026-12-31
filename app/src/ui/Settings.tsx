import { useEffect, useId, useState, type ReactNode } from 'react';
import type { Config } from '../../shared/protocol.ts';
import type { RoomSettings } from '../../shared/types.ts';
import type { Session } from '../session.ts';
import { useStore } from '../store.ts';
import { Art, attempt, count, SOURCE, Switch } from './bits.tsx';
import { here, removeSong, useMe, useRoomState } from './hooks.ts';

function Row({ name, about, children }: { name: string; about: ReactNode; children?: ReactNode }) {
  return <div className="set"><div><strong>{name}</strong><p className="small quiet">{about}</p></div>{children}</div>;
}
function Name({ label, value, save }: { label: string; value: string; save(v: string): void }) {
  const [v, set] = useState(value);
  useEffect(() => set(value), [value]);
  return <form className="row" style={{ alignItems: 'end', padding: '8px 0' }} onSubmit={(e) => { e.preventDefault(); if (v.trim() && v !== value) save(v.trim()); }}>
    <label className="over grow">{label}<input className="field" maxLength={60} value={v} onChange={(e) => set(e.target.value)} /></label><button className="btn line" disabled={!v.trim() || v === value}>Save</button></form>;
}
function Pick<T extends string | number>({ label, value, of, change }: { label: string; value: T; of: [T, string][]; change(v: T): void }) {
  const id = useId();
  return <><label className="sr" htmlFor={id}>{label}</label><select id={id} className="field" value={String(value)} onChange={(e) => change(of.find(([v]) => String(v) === e.target.value)![0])}>{of.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></>;
}

export function Settings({ s, config, letters, setLetters }: { s: Session; config: Config | null; letters: boolean; setLetters(v: boolean): void }) {
  const st = useRoomState(s), me = useMe(s), spotify = useStore(s.spotify, (v) => v.status), set = st.settings, host = me.role === 'host';
  const change = (patch: Partial<RoomSettings>) => void attempt(s.client.ask({ t: 'settings', patch }));
  const waiting = Object.values(st.items).filter((i) => i.status !== 'queued'), people = Object.values(st.members).filter((m) => m.online || Object.values(st.items).some((i) => i.by === m.id));
  const own = <div className="card"><h2>You</h2><Name label="Your name" value={me.name} save={(name) => void attempt(s.client.ask({ t: 'rename', what: 'me', name }), 'Saved.')} />
    <Row name="Single letter keys" about="Slash to the link field, question mark for the list, M for the iPod menu. Turn off if you speak to your device."><Switch hidden label="Single letter keys" on={letters} change={setLetters} /></Row></div>;
  if (!host) return <div className="cards"><div>{own}</div></div>;
  const status: Record<typeof spotify, [string, string]> = {
    off: ['Connect', 'Not connected. Playing Spotify songs needs your own Premium account.'], connecting: ['', 'Connecting.'], ready: ['Disconnect', 'Ready. Songs play through your account, on this device.'],
    premium: ['Switch account', 'This account has no Premium, so Spotify won’t play here. Your other songs still work.'], 'signed-out': ['Sign in again', 'Spotify signed you out.'], unsupported: ['Try again', "Spotify's player doesn't run in this browser."],
  };
  const secure = /^https:|^http:\/\/(127\.0\.0\.1|\[::1\])/.test(location.origin);
  return <div className="cards">
    <div>
      <div className="card"><h2>Queue</h2>
        <Row name="Flow mode" about="Within each person's turn, picks the song that fits best by key, tempo and energy."><Switch hidden label="Flow mode" on={set.mode === 'flow'} change={(v) => change({ mode: v ? 'flow' : 'fair' })} /></Row>
        <Row name="Between songs" about="Best fit beat-matches your own files and fades everything else."><Pick label="Between songs" value={set.transition} of={[['auto', 'Best fit'], ['fade', 'Always fade'], ['cut', 'Always cut']]} change={(transition) => change({ transition })} /></Row>
        <Row name="Blend length" about="For beat-matched songs."><Pick label="Blend length" value={set.blendBars} of={[['auto', 'Automatic'], [4, '4 bars'], [8, '8 bars'], [16, '16 bars']]} change={(blendBars) => change({ blendBars })} /></Row>
        <Row name="Songs per person" about="How many songs each guest can have waiting."><Pick label="Songs per person" value={set.addLimit} of={[...new Set([1, 2, 3, 5, 10, 20, 50, set.addLimit])].sort((a, b) => a - b).map((n) => [n, String(n)] as [number, string])} change={(addLimit) => change({ addLimit })} /></Row>
        <Row name="Votes needed to skip" about="Counted from the people in the room now. You can always skip."><Pick label="Votes needed to skip" value={set.skipShare} of={[[0.25, 'A quarter'], [0.5, 'Half the room'], [0.75, 'Three quarters'], [1, 'Everyone']]} change={(skipShare) => change({ skipShare })} /></Row>
      </div>
      <div className="card"><h2>Who can add</h2>
        <Row name="Approve songs first" about="New songs wait for you before they join the queue."><Switch hidden label="Approve songs first" on={set.approval} change={(approval) => change({ approval })} /></Row>
        <Row name="Require sign-in" about={config?.googleClientId ? 'Guests sign in with Google to add songs. Off means anyone with the link.' : 'Needs a Google client ID on the server first.'}><Switch hidden label="Require sign-in" on={set.requireSignIn} change={(requireSignIn) => change({ requireSignIn })} /></Row>
        {(['local', 'spotify', 'youtube'] as const).map((k) => <Row key={k} name={k === 'local' ? 'Guests can send files' : `Guests can add ${SOURCE[k].label}`} about={k === 'local' ? 'Files go to this device for this room only. Only play music you own or may share.' : k === 'spotify' ? 'Plays through your account.' : "Plays in YouTube's own player, on this screen."}><Switch hidden label={`Guests can add from ${SOURCE[k].label}`} on={set.allow[k]} change={(v) => change({ allow: { ...set.allow, [k]: v } })} /></Row>)}
      </div>
      <div className="card"><h2>Help improve the mix</h2><Row name="Keep anonymous session logs" about="Skips, finishes, thumbs and waiting time, kept on this server. Never names, titles or files. Off until you turn it on. While it's on, about one choice in eight is a small experiment."><Switch hidden label="Keep anonymous session logs" on={set.telemetry} change={(telemetry) => change({ telemetry })} /></Row></div>
    </div>
    <div>
      {waiting.length > 0 && <div className="card"><h2>Waiting for you</h2>{waiting.map((i) => <div key={i.id} className="set" style={{ gap: 10 }}><span className="song" style={{ display: 'contents' }}><span style={{ width: 44, flex: 'none' }}><Art track={i.track} className="tiny" /></span></span><div><strong className="clip">{i.track.title}</strong><p className="small quiet">{i.reports.length ? `Reported by ${count(i.reports.length, 'person', 'people')}` : `Added by ${st.members[i.by]?.name ?? 'someone'}`}, from {SOURCE[i.track.source].label}</p></div>
        <button className="btn" aria-label={`Remove ${i.track.title}`} onClick={() => removeSong(s, i)}>Remove</button><button className="btn line" aria-label={`Allow ${i.track.title}`} onClick={() => void attempt(s.client.ask({ t: 'approve', id: i.id }))}>Allow</button></div>)}</div>}
      <div className="card"><h2>This room</h2><Name label="Room name" value={st.name} save={(name) => void attempt(s.client.ask({ t: 'rename', what: 'room', name }), 'Saved.')} /></div>
      {own}
      <div className="card"><h2>People</h2>{people.map((m) => { const n = Object.values(st.items).filter((i) => i.by === m.id).length; return <div key={m.id} className="set" style={{ padding: '2px 0', minHeight: 48 }}><span className="face" aria-hidden="true">{m.name[0]?.toUpperCase()}</span><div className="clip"><strong style={{ display: 'inline' }}>{m.name}</strong> <span className="small quiet">{m.role === 'host' ? 'Host' : `${m.online ? '' : 'Away, '}${count(n, 'song')} waiting`}</span></div>
        {m.role !== 'host' && <button className="btn" aria-label={`Remove ${m.name} from the room`} onClick={() => { if (confirm(`Remove ${m.name}? Their songs go too, and they can't come back with this link.`)) void attempt(s.client.ask({ t: 'block', member: m.id })); }}>Remove</button>}</div>; })}</div>
      <div className="card"><h2>Connected services</h2>
        <Row name="Spotify" about={!config?.spotifyClientId ? 'This server has no Spotify client ID yet. The README says how to add one.' : !secure ? <>Spotify only allows sign-in at <code>127.0.0.1</code> or a secure address. Open this room there first.</> : status[spotify][1]}>
          {config?.spotifyClientId && secure && status[spotify][0] && <button className="btn line" onClick={() => { if (spotify === 'ready') s.spotify.disconnect(); else { if (spotify === 'premium') s.spotify.disconnect(); void s.spotify.auth.begin(here()); } }}>{status[spotify][0]}</button>}</Row>
        <Row name="YouTube" about={<>{config?.walled ? "This test page isn't allowed to open YouTube." : 'Videos and playlists both work.'} Playing here means accepting <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">YouTube's terms</a> and <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Google's privacy policy</a>.</>}>{config?.walled ? <span className="quiet">Blocked</span> : <span style={{ color: 'var(--ok)' }}>Ready</span>}</Row>
      </div>
    </div>
  </div>;
}
