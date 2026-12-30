import { useEffect, useRef } from 'react';
import type { Track } from '../../shared/types.ts';
import { Art, calm, SourceBadge } from './bits.tsx';

export interface FlowSong { id: string; track: Track; playing?: boolean }
/** Only this many covers either side exist in the page. The rest are drawn when they come near. */
const NEAR = 7;

/**
 * Cover Flow. The covers follow a spring, which a drag, wheel or arrow key pushes around.
 * Spotify's covers stay flat, whole and unmirrored, because Spotify asks for its artwork to be left alone.
 */
export function CoverFlow({ songs, at, move, open, size = 1, label = 'Covers' }: { songs: FlowSong[]; at: number; move(i: number): void; open?(i: number): void; size?: number; label?: string }) {
  const box = useRef<HTMLDivElement>(null), pos = useRef(at), speed = useRef(0), frame = useRef(0), aim = useRef(at), drag = useRef<{ x: number; from: number; far: number; id: number } | null>(null);
  const flat = (i: number) => songs[i]?.track.source === 'spotify';

  const draw = () => {
    const p = pos.current, step = 64 * size, whole = 140 * size, open_ = 166 * size;
    // Distance from the start of the row, giving flat covers room so nothing lies on top of them.
    const along = (x: number) => { let d = 0; for (let i = 0; i < Math.floor(x); i++) d += flat(i) || flat(i + 1) ? whole : step; const i = Math.floor(x); return d + (x - i) * (flat(i) || flat(i + 1) ? whole : step); };
    const here = along(Math.max(0, p));
    for (const el of box.current?.querySelectorAll<HTMLElement>('.flow-item') ?? []) {
      const i = Number(el.dataset.i), d = i - p, c = Math.max(-1, Math.min(1, d)), near = 1 - Math.abs(c), f = flat(i);
      const x = along(i) - here + c * (open_ - (Math.abs(d) < 1 ? Math.abs(along(i) - here) * 0.35 : step * 0.35)), still = calm();
      el.style.transform = f || still ? `translateX(${x}px) scale(${0.54 + near * 0.46})` : `translateX(${x}px) translateZ(${-(1 - near) * 170}px) rotateY(${-c * 60}deg)`;
      el.style.zIndex = String(100 - Math.round(Math.abs(d) * 2));
      const badge = el.querySelector<HTMLElement>('.src');
      if (badge) badge.style.opacity = near > 0.5 ? '0' : '1';
    }
  };
  const run = () => {
    cancelAnimationFrame(frame.current);
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000); last = now;
      // A spring that settles in about a third of a second without overshooting much.
      speed.current += ((aim.current - pos.current) * 260 - speed.current * 30) * dt;
      pos.current += speed.current * dt;
      if (Math.abs(aim.current - pos.current) < 0.002 && Math.abs(speed.current) < 0.02) { pos.current = aim.current; speed.current = 0; draw(); return; }
      draw(); frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };
  const to = (i: number) => move(Math.max(0, Math.min(songs.length - 1, i)));

  useEffect(() => { aim.current = at; if (calm()) { pos.current = at; draw(); } else run(); return () => cancelAnimationFrame(frame.current); }, [at, songs.map((s) => s.id).join()]);
  useEffect(() => {
    // React's wheel listener can't stop the page from scrolling, so this one is attached by hand.
    const el = box.current!; let sum = 0, t = 0;
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) && !e.shiftKey) return;
      e.preventDefault(); const now = Date.now(); if (now - t > 250) sum = 0; t = now;
      sum += e.deltaX || e.deltaY; const n = Math.trunc(sum / 50); if (n) { sum -= n * 50; to(aim.current + n); }
    };
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel);
  });

  const down = (e: React.PointerEvent) => { if (e.button) return; drag.current = { x: e.clientX, from: pos.current, far: 0, id: e.pointerId }; };
  const dragging = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    d.far = Math.max(d.far, Math.abs(e.clientX - d.x));
    if (d.far > 6) { box.current!.setPointerCapture(d.id); cancelAnimationFrame(frame.current); pos.current = Math.max(-0.4, Math.min(songs.length - 0.6, d.from - (e.clientX - d.x) / (90 * size))); draw(); }
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current; drag.current = null; if (!d) return;
    if (d.far > 6) { const i = Math.max(0, Math.min(songs.length - 1, Math.round(pos.current))); aim.current = i; run(); to(i); return; }
    const hit = document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest<HTMLElement>('.flow-item')).find(Boolean);
    if (hit) { const i = Number(hit.dataset.i); if (i === at) open?.(i); else to(i); }
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
    const go = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: songs.length - 1 }[e.key];
    if (go !== undefined) { e.preventDefault(); to(go); } else if (e.key === 'Enter' && open) { e.preventDefault(); open(at); }
  };
  return <div ref={box} className="flow" role="listbox" aria-label={label} aria-orientation="horizontal" tabIndex={0} aria-activedescendant={songs[at] ? `flow-${songs[at]!.id}` : undefined}
    onKeyDown={keys} onPointerDown={down} onPointerMove={dragging} onPointerUp={up} onPointerCancel={() => { drag.current = null; run(); }}>
    {songs.map((s, i) => Math.abs(i - at) > NEAR ? null : <div key={s.id} id={`flow-${s.id}`} data-i={i} className={`flow-item ${s.track.source === 'spotify' ? 'flat' : ''}`} role="option" aria-selected={i === at}
      aria-label={`${s.track.title}${s.track.artist ? `, ${s.track.artist}` : ''}. ${s.playing ? 'Playing. ' : ''}${i + 1} of ${songs.length}.`}>
      <Art track={s.track} />
      {s.track.source === 'spotify' ? <SourceBadge track={s.track} /> : <Art track={s.track} className="mirror" />}
    </div>)}
  </div>;
}
