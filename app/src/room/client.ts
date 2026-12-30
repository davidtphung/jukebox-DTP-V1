import type { Intent, Progress, ServerMessage } from '../../shared/protocol.ts';
import { apply, type Op } from '../../shared/room.ts';
import type { RoomState } from '../../shared/types.ts';
import { Store } from '../store.ts';
import { api, asGuest, connect, type Socket } from './net.ts';

export interface RoomView {
  /** 'waiting' is a dropped connection that is being retried. */
  status: 'connecting' | 'live' | 'waiting' | 'closed';
  /** Why the room is closed, or 'SIGN_IN'. */
  reason: string;
  state: RoomState | null;
  you: string;
  token: string;
  role: 'host' | 'guest';
  /** This device makes the sound. */
  player: boolean;
  playerOnline: boolean;
  progress: Progress & { at: number };
}

export interface Pass { name: string; token?: string; host?: string }
const slot = (id: string) => `jukebox:room:${id}`;
/** A tab opened to try the guest's side keeps its own pass, or it would come in as the host. */
const shelf = () => (asGuest ? sessionStorage : localStorage);
export const passes = {
  read(id: string): Pass | null { try { return JSON.parse(shelf().getItem(slot(id)) ?? 'null'); } catch { return null; } },
  write(id: string, p: Pass) { try { shelf().setItem(slot(id), JSON.stringify(p)); } catch { /* private window */ } },
};

export class Refused extends Error {}

/** Holds a copy of the room and keeps it in step with the server. Never changes it by itself. */
export class RoomClient extends Store<RoomView> {
  readonly id: string;
  /** Things only the playing device cares about. */
  onMessage: (m: ServerMessage) => void = () => {};
  onOp: (op: Op, before: RoomState) => void = () => {};
  private pass: Pass;
  private idToken: string | undefined;
  private ws: Socket | null = null;
  private tries = 0;
  private timer = 0;
  private last = 0;
  private asked = new Map<number, { ok(note?: string): void; no(e: Error): void }>();

  constructor(id: string, pass: Pass) {
    super({ status: 'connecting', reason: '', state: null, you: '', token: pass.token ?? '', role: 'guest', player: false, playerOnline: false, progress: { position: 0, duration: 0, playing: false, at: 0 } });
    this.id = id;
    this.pass = pass;
  }

  open(idToken?: string) {
    if (idToken) this.idToken = idToken;
    clearTimeout(this.timer);
    this.ws?.close();
    const ws = connect();
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ join: { room: this.id, ...this.pass, idToken: this.idToken } }));
    ws.onmessage = (e) => { if (this.ws === ws) this.receive(JSON.parse(e.data)); };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      for (const a of this.asked.values()) a.no(new Refused("You're offline, so that didn't go through."));
      this.asked.clear();
      if (this.value.status === 'closed') return;
      this.set({ status: this.value.state ? 'waiting' : 'connecting', playerOnline: false });
      this.timer = window.setTimeout(() => this.open(), Math.min(10_000, 400 * 2 ** this.tries++) * (0.7 + Math.random() * 0.6));
    };
  }

  close() { clearTimeout(this.timer); const ws = this.ws; this.ws = null; ws?.close(); this.set({ status: 'closed', reason: '' }); }

  private receive(m: ServerMessage) {
    switch (m.m) {
      case 'hello':
        this.tries = 0;
        this.pass = { ...this.pass, token: m.token };
        passes.write(this.id, this.pass);
        this.set({ status: 'live', reason: '', state: m.state, you: m.you, token: m.token, role: m.role, player: m.player });
        break;
      case 'op': {
        const s = this.value.state;
        if (!s || m.seq <= s.seq) return;
        // A gap means something was missed. Joining again brings the whole room.
        if (m.seq !== s.seq + 1) return this.open();
        this.set({ state: apply(s, m.op, m.seq) });
        this.onOp(m.op, s);
        break;
      }
      case 'ack': { const a = this.asked.get(m.id); this.asked.delete(m.id); if (m.ok) a?.ok(m.note); else a?.no(new Refused(m.note ?? 'That was refused.')); return; }
      case 'player': this.set({ player: m.you, playerOnline: m.online }); break;
      case 'progress': this.set({ progress: { ...m.progress, at: performance.now() } }); break;
      case 'bye': this.set({ status: 'closed', reason: m.reason }); break;
    }
    this.onMessage(m);
  }

  /** Asks for a change. Resolves with a note worth showing, or rejects with the reason it was refused. */
  ask(intent: Intent): Promise<string | undefined> {
    const ws = this.ws;
    if (this.value.status !== 'live' || !ws) return Promise.reject(new Refused("You're offline, so that didn't go through."));
    const id = ++this.last;
    return new Promise((ok, no) => { this.asked.set(id, { ok, no }); ws.send(JSON.stringify({ id, intent })); });
  }
  tell(intent: Intent) { this.ask(intent).catch(() => {}); }
}

export async function createRoom(name: string): Promise<{ id: string; host: string }> {
  const r = await api('/api/rooms', { method: 'POST', body: JSON.stringify({ name }) }).catch(() => { throw new Error("Couldn't reach the server."); });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error ?? "Couldn't make a room.");
  return d;
}
