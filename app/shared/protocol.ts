import type { Op } from './room.ts';
import type { RoomSettings, RoomState, SharedAnalysis, Track } from './types.ts';

/** What a client asks for. The server may refuse any of these. */
export type Intent =
  /** `ids` are the videos in a YouTube playlist, as read by YouTube's player in this browser. */
  | { t: 'addLink'; url: string; ids?: string[] }
  | { t: 'addTracks'; tracks: Track[] }
  | { t: 'remove'; id: string }
  | { t: 'restore'; id: string }
  | { t: 'approve'; id: string }
  | { t: 'playNext'; id: string }
  | { t: 'move'; id: string; by: 1 | -1 }
  | { t: 'unpin'; id: string }
  | { t: 'report'; id: string }
  | { t: 'block'; member: string }
  | { t: 'voteSkip' }
  | { t: 'thumb'; up: 1 | -1 }
  | { t: 'settings'; patch: Partial<RoomSettings> }
  | { t: 'rename'; what: 'me' | 'room'; name: string }
  /* player of record only */
  | { t: 'claimPlayer' }
  | { t: 'advance'; from: string | null; to: string | null; reason: 'ended' | 'skipped' | 'error' }
  | { t: 'prepare'; id: string | null }
  | { t: 'progress'; position: number; duration: number; playing: boolean }
  | { t: 'analysis'; key: string; analysis: SharedAnalysis; duration: number }
  | { t: 'spotify'; ready: boolean }
  | { t: 'resolved'; request: string; tracks: Track[]; error?: string }
  | { t: 'received'; id: string };

export interface Progress { position: number; duration: number; playing: boolean }

export type ServerMessage =
  | { m: 'hello'; you: string; token: string; role: 'host' | 'guest'; player: boolean; state: RoomState }
  | { m: 'op'; seq: number; op: Op }
  | { m: 'ack'; id: number; ok: boolean; note?: string }
  | { m: 'player'; you: boolean; online: boolean }
  | { m: 'progress'; progress: Progress }
  | { m: 'skip' }
  /** A guest's file is ready for the player to fetch. */
  | { m: 'file'; id: string }
  | { m: 'resolve'; request: string; kind: 'track' | 'playlist'; id: string }
  | { m: 'bye'; reason: string };

export interface ClientMessage { id: number; intent: Intent }

export interface Config {
  shareBase: string;
  /** False when the link only opens on this computer. */
  reachable: boolean;
  youtubeKey: boolean;
  spotifyClientId: string;
  googleClientId: string;
  /** The review copy: no server, everything in one browser. */
  preview?: boolean;
  /** The page this runs in blocks other sites, so links can't work. */
  walled?: boolean;
}
