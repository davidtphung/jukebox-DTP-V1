import { useEffect, useState } from 'react';
import type { Track } from '../../shared/types.ts';
import { buildCommand, fileName, MAX_NEW_SECONDS, problem, PROMPT_SECONDS, STYLES, timeFor, toWav, type RenderJob } from '../render/command.ts';
import { library, type Session } from '../session.ts';
import { LocalSource } from '../sources/local.ts';
import { Store, useStore } from '../store.ts';
import { Art, clock, spoken, State, toast } from './bits.tsx';
import { settle } from './AddSongs.tsx';
import { Icon } from './icons.tsx';

const SLOT = 'jukebox:renders';
const jobs = new Store<{ list: RenderJob[] }>({ list: (() => { try { return JSON.parse(localStorage.getItem(SLOT) ?? '[]') as RenderJob[]; } catch { return []; } })() });
const keep = (list: RenderJob[]) => { jobs.set({ list }); try { localStorage.setItem(SLOT, JSON.stringify(list)); } catch { /* private window */ } };
const change = (id: string, status: RenderJob['status']) => keep(jobs.value.list.map((j) => (j.id === id ? { ...j, status } : j)));

/** The last 12 seconds before the chosen point, which is all Jukebox will hear. */
async function savePrompt(source: LocalSource, j: { key: string; title: string; from: number }) {
  try {
    const b = await source.buffer(j.key), wav = toWav(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)), b.sampleRate, j.from - PROMPT_SECONDS, j.from);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })); a.download = fileName(j.title, j.from); a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
    toast(`Saved ${a.download}. Put it in the Jukebox folder on your GPU machine.`);
  } catch { toast("That song can't be opened any more. Choose the file again."); }
}
const copy = (o: Parameters<typeof buildCommand>[0]) => navigator.clipboard?.writeText(buildCommand(o)).then(() => toast('Command copied.'), () => toast("Couldn't copy. Select the command below instead.")) ?? toast("Couldn't copy. Select the command below instead.");

let alone: LocalSource | null = null;

export function Render({ s }: { s: Session | null }) {
  const source = s?.local ?? (alone ??= new LocalSource(library)), room = useStoreMaybe(s), list = useStore(jobs, (v) => v.list);
  const [own, setOwn] = useState<Track[]>([]), [key, setKey] = useState(''), [from, setFrom] = useState(0), [seconds, setSeconds] = useState(8), [style, setStyle] = useState(0);
  useEffect(() => { void library.demoTracks().then((d) => setOwn([...library.list, ...d])); }, []);
  const songs = [...new Map([...room, ...own].map((t) => [t.key, t])).values()], track = songs.find((t) => t.key === key) ?? songs[0];
  useEffect(() => { if (track) setFrom(Math.max(PROMPT_SECONDS, Math.round(track.duration * 0.6))); }, [track?.key]);
  if (!track) return null;
  const st = STYLES[style]!, wrong = problem({ from, seconds, duration: track.duration }), order = { title: track.title, from, seconds, genre: st.genre, artist: st.artist };
  const waiting = list.filter((j) => j.status === 'waiting');
  const add = () => { keep([...list, { ...order, id: crypto.getRandomValues(new Uint32Array(2)).join(''), key: track.key, label: st.label, status: 'waiting', made: Date.now() }]); toast(waiting.length ? `Added. ${waiting.length} ahead of it.` : 'Added. First in line.'); };
  return <div className="cards" style={{ gridTemplateColumns: undefined }}>
    <div>
      <p style={{ fontSize: '1.0625rem', maxWidth: 640 }}>Ask OpenAI's Jukebox model to continue one of your own files into something new. It generates audio, it doesn't mix songs, and it takes hours on a large GPU.</p>
      <div className="card" style={{ display: 'grid', gap: 20 }}>
        <div className="row"><span style={{ width: 72, flex: 'none' }}><Art track={track} className="small-art" /></span><div className="grow"><strong>{track.title}</strong><p className="small quiet">Uses the 12 seconds before {clock(from)} as the prompt</p></div></div>
        <div className="row" style={{ alignItems: 'end' }}><label className="over grow">Song<select className="field" style={{ width: '100%' }} value={track.key} onChange={(e) => setKey(e.target.value)}>{songs.map((t) => <option key={t.key} value={t.key}>{t.title}{t.artist ? `, ${t.artist}` : ''}</option>)}</select></label>
          <label className="btn line" style={{ cursor: 'pointer' }}>Other file<input type="file" className="sr" accept="audio/*,.flac,.m4a,.opus" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void library.readFiles(f).then((r) => settle(r, (a) => { if ('tracks' in a) { setOwn([...a.tracks, ...own]); setKey(a.tracks[0]!.key); } })); }} /></label></div>
        <label className="over">Continue from<input type="range" className="range" min={0} max={Math.floor(track.duration)} value={from} aria-valuetext={spoken(from)} style={{ '--at': `${(from / track.duration) * 100}%` } as React.CSSProperties} onChange={(e) => setFrom(Number(e.target.value))} /></label>
        <label className="over">Style<select className="field" style={{ width: '100%' }} value={style} onChange={(e) => setStyle(Number(e.target.value))}>{STYLES.map((x, i) => <option key={x.label} value={i}>{x.label}</option>)}</select><span className="small quiet">A genre and an artist from the model's own list.</span></label>
        <label className="over">New audio, in seconds<input className="field" type="number" inputMode="numeric" min={1} max={MAX_NEW_SECONDS} value={seconds || ''} aria-describedby="cap" aria-invalid={!!wrong} onChange={(e) => setSeconds(Math.round(Number(e.target.value)))} /><span id="cap" className="small quiet">Limit for this room: {MAX_NEW_SECONDS} seconds.</span></label>
        {wrong ? <div role="alert"><State icon="triangle-alert" title={seconds > MAX_NEW_SECONDS ? "Over this room's limit" : 'Not quite yet'} acts={seconds > MAX_NEW_SECONDS ? [{ label: `Use ${MAX_NEW_SECONDS} seconds`, run: () => setSeconds(MAX_NEW_SECONDS) }] : from < PROMPT_SECONDS && track.duration >= PROMPT_SECONDS ? [{ label: 'Pick a later point', run: () => setFrom(Math.max(PROMPT_SECONDS, Math.round(track.duration * 0.6))) }] : undefined}>{wrong}</State></div>
          : <div className="box"><Icon name="clock" /><div><strong>{timeFor(seconds)[0]!.toUpperCase() + timeFor(seconds).slice(1)} on one V100 GPU, for three versions</strong><p className="quiet">This app writes the command and the prompt file. You run it on your own GPU machine.</p></div></div>}
        <div className="row" style={{ flexWrap: 'wrap' }}><button className="btn solid" disabled={!!wrong} onClick={add}><Icon name="plus" />Add to render queue</button><button className="btn" disabled={!!wrong} onClick={() => void copy(order)}>Copy command</button><button className="btn" disabled={!!wrong} onClick={() => void savePrompt(source, { key: track.key, title: track.title, from })}>Save prompt file</button></div>
        {!wrong && <details><summary className="small quiet" style={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer' }}>See the command</summary><pre className="mono" tabIndex={0} style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', background: 'var(--sunken)', padding: 14, borderRadius: 10, margin: 0 }}>{buildCommand(order)}</pre></details>}
      </div>
      <div className="box"><Icon name="info" /><p>Jukebox's code and models are for noncommercial use only. The project is archived and needs PyTorch 1.4. Local files only: Spotify and YouTube songs can't be used here.</p></div>
    </div>
    <div><div className="card"><h2>Render queue</h2>
      {!list.length && <p className="quiet" style={{ marginTop: 8 }}>Nothing here yet. Renders wait in this list, on this device, until you run them.</p>}
      <ul>{list.map((j) => { const n = waiting.indexOf(j), off = j.status === 'cancelled'; return <li key={j.id} style={{ padding: '14px 0', borderBottom: '1px solid var(--line)' }}>
        <strong>{j.title}</strong><p className="small quiet">{off ? 'Cancelled' : `${n === 0 ? 'First in line' : `${n} ahead of it`}, ${timeFor(j.seconds)}`}</p><p className="small quiet">{j.seconds} seconds, {j.label}</p>
        <div className="row" style={{ gap: 0, marginLeft: -17, flexWrap: 'wrap' }}>{off ? <><button className="btn" onClick={() => change(j.id, 'waiting')}><Icon name="undo-2" />Undo</button><button className="btn" aria-label={`Clear ${j.title}`} onClick={() => keep(list.filter((x) => x.id !== j.id))}>Clear</button></>
          : <><button className="btn" aria-label={`Copy command for ${j.title}`} onClick={() => void copy(j)}>Copy</button><button className="btn" aria-label={`Save prompt file for ${j.title}`} onClick={() => void savePrompt(source, j)}>Prompt file</button><button className="btn" aria-label={`Cancel ${j.title}`} onClick={() => change(j.id, 'cancelled')}>Cancel</button></>}</div></li>; })}</ul>
      {waiting.length > 0 && <p className="small quiet" style={{ marginTop: 14 }}>{timeFor(waiting.reduce((n, j) => n + j.seconds, 0)).replace(/^a/, 'A')} in all. Nothing runs until you start the command yourself.</p>}
    </div></div>
  </div>;
}

const none = new Store<{ state: null }>({ state: null });
/** Local songs in this room that this device can open. */
function useStoreMaybe(s: Session | null): Track[] {
  const st = useStore((s?.client ?? none) as Session['client'], (v) => v.state);
  if (!st) return [];
  return [st.now, ...Object.values(st.items)].filter((i) => i && i.track.source === 'local' && (i.by === s!.client.value.you)).map((i) => i!.track);
}
