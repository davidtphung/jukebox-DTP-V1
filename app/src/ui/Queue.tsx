import { useRef, useState } from 'react';
import { queueOf } from '../../shared/sequencer.ts';
import type { QueueItem } from '../../shared/types.ts';
import type { Session } from '../session.ts';
import { Art, attempt, clock, count, facts, MenuButton, say, SOURCE, SourceBadge, spoken, Switch, toast, type Choice } from './bits.tsx';
import { describe, ordinal, removeSong, useMe, useQueue, useRoomState, type Line } from './hooks.ts';
import { Icon } from './icons.tsx';
import { rescale } from '../../shared/retime.ts';

const TAGS = { pending: 'Waiting for a yes', held: 'Held after reports' } as const;

export function choices(s: Session, i: QueueItem, me: { id: string; role: string }): Choice[] {
  const host = me.role === 'host', mine = i.by === me.id, name = SOURCE[i.track.source].label, ask = s.client;
  const move = (by: 1 | -1) => () => void moveSong(s, i, by);
  return [
    ...(host && i.status !== 'queued' ? [{ label: 'Allow', icon: 'check', run: () => void attempt(ask.ask({ t: 'approve', id: i.id })) } as Choice] : []),
    ...(host && i.pin === null ? [{ label: 'Play next', icon: 'list-music', run: () => void attempt(ask.ask({ t: 'playNext', id: i.id }), `${i.track.title} plays next.`) } as Choice] : []),
    ...(host && i.pin !== null ? [{ label: 'Back to its turn', icon: 'undo-2', run: () => void attempt(ask.ask({ t: 'unpin', id: i.id })) } as Choice] : []),
    ...(mine && i.pin === null ? [{ label: 'Move earlier', icon: 'arrow-up', run: move(-1) }, { label: 'Move later', icon: 'arrow-down', run: move(1) }] as Choice[] : []),
    ...(s.client.value.player && i.track.analysis && i.track.analysis.beatConfidence >= 0.35 ? [...(i.track.analysis.bpm <= 105 ? [{ label: 'Double the tempo', icon: 'audio-lines', run: () => retime(s, i, 2) } as Choice] : []), ...(i.track.analysis.bpm >= 110 ? [{ label: 'Halve the tempo', icon: 'audio-lines', run: () => retime(s, i, 0.5) } as Choice] : [])] : []),
    ...(i.track.link ? [{ label: `Open on ${name}`, icon: 'external-link', href: i.track.link } as Choice] : []),
    ...(!mine && !host ? [{ label: 'Report to the host', icon: 'flag', run: () => void attempt(ask.ask({ t: 'report', id: i.id })) } as Choice] : []),
    ...(host || mine ? [{ label: 'Remove', icon: 'trash-2', bad: true, run: () => removeSong(s, i) } as Choice] : []),
  ];
}
/** Tempo detection can count at half or double speed. This is the way to tell it. */
function retime(s: Session, i: QueueItem, by: 2 | 0.5) {
  const a = rescale(i.track.analysis!, by);
  void attempt(s.client.ask({ t: 'analysis', key: i.track.key, analysis: a, duration: i.track.duration }), `${i.track.title} now counts at ${Math.round(a.bpm)} BPM.`);
}
async function moveSong(s: Session, i: QueueItem, by: 1 | -1) {
  try { await s.client.ask({ t: 'move', id: i.id, by }); } catch (e) { return toast((e as Error).message); }
  const q = s.client.value.state!;
  say(`${i.track.title} now plays ${ordinal(queueOf(q).findIndex((x) => x.id === i.id) + 1)}.`);
}

export function Queue({ s }: { s: Session }) {
  const st = useRoomState(s), me = useMe(s), lines = useQueue(s), [focus, setFocus] = useState(''), list = useRef<HTMLUListElement>(null);
  const waiting = Object.values(st.items).filter((i) => i.status !== 'queued' && (me.role === 'host' || i.by === me.id));
  const rows: Line[] = [...lines, ...waiting.map((item) => ({ item, into: null, from: null }))];
  const active = rows.some((r) => r.item.id === focus) ? focus : rows[0]?.item.id;
  // YouTube only says how long a video is once it plays, so the total can be missing some.
  const some = lines.some((l) => !l.item.track.duration), minutes = Math.round(lines.reduce((n, l) => n + l.item.track.duration, 0) / 60);
  const go = (n: number) => { const r = rows[Math.max(0, Math.min(rows.length - 1, n))]; if (!r) return; setFocus(r.item.id); list.current?.querySelector<HTMLElement>(`[data-song="${r.item.id}"]`)?.focus(); };
  const keys = (e: React.KeyboardEvent, n: number) => {
    if (e.target !== e.currentTarget) return;
    const i = rows[n]!.item, mine = i.by === me.id;
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); if (mine) void moveSong(s, i, e.key === 'ArrowUp' ? -1 : 1); else toast('You can only move your own songs.'); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); go(n + (e.key === 'ArrowDown' ? 1 : -1)); }
    else if (e.key === 'Home') { e.preventDefault(); go(0); } else if (e.key === 'End') { e.preventDefault(); go(rows.length - 1); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && (mine || me.role === 'host')) { e.preventDefault(); removeSong(s, i); }
    else if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.querySelector<HTMLElement>('[aria-haspopup]')?.click(); }
  };
  const gone = st.removed.filter((i) => me.role === 'host' || i.by === me.id).slice(-8).reverse();
  return <section className="queue" aria-labelledby="up-next">
    <div className="queue-head"><h2 id="up-next">Up next</h2>{lines.length > 0 && <span className="quiet small">{count(lines.length, 'song')}{minutes ? `, ${some ? 'over ' : ''}${count(minutes, 'minute')}` : ''}</span>}<span className="grow" />
      {me.role === 'host' && <Switch label="Flow mode" on={st.settings.mode === 'flow'} change={(v) => void attempt(s.client.ask({ t: 'settings', patch: { mode: v ? 'flow' : 'fair' } }), v ? 'Flow mode picks the best fit within each person’s turn.' : 'Songs now play in the order people added them, taking turns.')} />}</div>
    {!rows.length && <p className="quiet" style={{ padding: '12px 0' }}>Nothing is waiting. Whatever you add next plays next.</p>}
    <ul ref={list}>
      {rows.map(({ item: i, into, from }, n) => {
        const d = into && from ? describe(into, from, i, st.fade) : null, by = st.members[i.by]?.name ?? 'Someone who left', t = i.track, status = i.status === 'queued' ? '' : TAGS[i.status];
        const upload = i.upload && i.by !== me.id ? 'File on its way' : '';
        return <li key={i.id}>
          {d && <div className={`into ${into!.mode === 'beatmatch' ? 'beat' : ''}`} aria-hidden="true"><span className="badge"><Icon name={into!.mode === 'beatmatch' ? 'audio-lines' : into!.mode === 'fade' ? 'blend' : 'scissors'} size={14} />{d.label}</span><span>{d.text}</span></div>}
          <div className="song" role="group" data-song={i.id} tabIndex={i.id === active ? 0 : -1} onFocus={() => setFocus(i.id)} onKeyDown={(e) => keys(e, n)}
            aria-label={`${d ? `${d.said} ` : ''}${t.title}${t.artist ? `, ${t.artist}` : ''}${t.duration ? `, ${spoken(t.duration)}` : ''}. Added by ${i.by === me.id ? 'you' : by}. ${SOURCE[t.source].label}. ${t.analysis?.camelot ? `Key ${t.analysis.camelot}, ${Math.round(t.analysis.bpm)} beats per minute.` : 'Key and tempo unknown.'} ${status || upload}`}>
            <Art track={t} />
            <div className="clip"><strong className="clip">{t.title}</strong><span className="quiet small clip" style={{ display: 'block' }}>{t.artist || 'Unknown artist'}</span>
              <span className="under"><SourceBadge track={t} link />{t.analysis && <span className="mono quiet">{facts(t)}</span>}</span>{(status || upload) && <span className="tag">{status || upload}</span>}</div>
            <span className="cols"><SourceBadge track={t} link /></span>
            <span className="cols facts mono quiet">{facts(t)}</span>
            <span className="cols who"><span className="face">{by[0]?.toUpperCase()}</span><span className="clip">{i.by === me.id ? 'You' : by}</span></span>
            <span className="cols end mono quiet">{t.duration ? clock(t.duration) : ''}</span>
            <MenuButton label={`More for ${t.title}`} items={choices(s, i, me)} tabIndex={i.id === active ? 0 : -1} />
          </div>
        </li>;
      })}
    </ul>
    {gone.length > 0 && <details style={{ marginTop: 20 }}><summary className="quiet small" style={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer', width: 'fit-content' }}>Recently removed ({gone.length})</summary>
      <ul>{gone.map((i) => <li key={i.id} className="row" style={{ minHeight: 48 }}><span className="grow clip">{i.track.title}</span><button className="btn" aria-label={`Put back ${i.track.title}`} onClick={() => void attempt(s.client.ask({ t: 'restore', id: i.id }), `${i.track.title} is back.`)}>Put back</button></li>)}</ul></details>}
  </section>;
}
