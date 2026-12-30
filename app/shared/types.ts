/** Types shared by the server and every client. No runtime code lives here. */

export type SourceId = 'local' | 'spotify' | 'youtube';

/** What a source allows. The UI explains a missing capability instead of hiding it. */
export interface Capabilities {
  /** BPM, key and energy can be measured. Needs raw audio. */
  analyze: boolean;
  /** Can overlap with another track in the mixer. */
  blend: boolean;
  /** Volume can be ramped from code. */
  fade: boolean;
  /** Can prompt an OpenAI Jukebox render. */
  prime: boolean;
}

export interface Analysis {
  bpm: number;
  /** 0..1. Below MIN_BEAT_CONFIDENCE the grid is not used for mixing. */
  beatConfidence: number;
  /** Seconds of beat 0 and the constant beat length that best fit the track. */
  firstBeat: number;
  beatLength: number;
  /** Which beat (0..3) starts the first bar. */
  downbeat: number;
  /** Camelot code such as "8A", or "" when unknown. */
  camelot: string;
  keyName: string;
  keyConfidence: number;
  /** Mean level in dB per bar, from the first downbeat. */
  barEnergy: number[];
  /** Gain that brings the track to the shared loudness target. */
  gainDb: number;
  /** 0..1 peaks for drawing. */
  waveform: number[];
}

/** The part of an analysis that guests need in order to see and plan transitions. */
export type SharedAnalysis = Omit<Analysis, 'waveform'>;

export interface Track {
  /** Dedupe key: "youtube:<id>", "spotify:<id>" or "local:<sha-256>". */
  key: string;
  source: SourceId;
  title: string;
  artist: string;
  /** Remote artwork URL, or "" for a generated placeholder. */
  art: string;
  /** Seconds, 0 when unknown. */
  duration: number;
  /** Link back to the original, required by Spotify and YouTube. */
  link: string;
  analysis?: SharedAnalysis;
}

export type ItemStatus = 'pending' | 'queued' | 'held';

export interface QueueItem {
  id: string;
  track: Track;
  by: string;
  /** Server order of arrival. People can swap it between two of their own tracks. */
  order: number;
  status: ItemStatus;
  /** Set when the host moved it to the front. Lower plays sooner. */
  pin: number | null;
  reports: string[];
  /** For guest uploads: the file is waiting on the server for the host's player. */
  upload: boolean;
}

export interface Member {
  id: string;
  name: string;
  role: 'host' | 'guest';
  online: boolean;
  verified: boolean;
}

export type SequenceMode = 'fair' | 'flow';
export type TransitionPreference = 'auto' | 'fade' | 'cut';

export interface RoomSettings {
  mode: SequenceMode;
  transition: TransitionPreference;
  blendBars: 'auto' | 4 | 8 | 16;
  addLimit: number;
  /** Share of listeners online that must vote before a track is skipped. */
  skipShare: number;
  approval: boolean;
  requireSignIn: boolean;
  /** Opt-in. Logs scores and outcomes (never titles, names or addresses) so the mix can be tuned. */
  telemetry: boolean;
  allow: Record<SourceId, boolean>;
}

export interface RoomState {
  id: string;
  name: string;
  seq: number;
  settings: RoomSettings;
  members: Record<string, Member>;
  items: Record<string, QueueItem>;
  /** The track the host's player is on, and the one it has already prepared. */
  now: QueueItem | null;
  next: string | null;
  votes: string[];
  /** Now and then a track is tried out of turn-order fit, so that logged sessions can teach us something. */
  trial: string | null;
  /** Flow mode's weights, fixed by the server so an old tab can't sort the queue differently. */
  weights: { key: number; tempo: number; energy: number };
  /** Seconds of volume fade for the next streaming transition. */
  fade: number;
  /** Members' verdicts on the transition into the current track. */
  thumbs: Record<string, 1 | -1>;
  history: { key: string; title: string; by: string }[];
  /** Kept so that removing something can be undone. */
  removed: QueueItem[];
  spotifyReady: boolean;
}
