import { MAX_BEND, MIN_BEAT_CONFIDENCE, tempoRatio } from './scoring.ts';
import type { Capabilities, RoomSettings, SharedAnalysis, SourceId, Track } from './types.ts';

export const CAPABILITIES: Record<SourceId, Capabilities> = {
  local: { analyze: true, blend: true, fade: true, prime: true },
  spotify: { analyze: false, blend: false, fade: true, prime: false },
  youtube: { analyze: false, blend: false, fade: true, prime: false },
};

export type TransitionMode = 'beatmatch' | 'fade' | 'cut';

export interface BeatPlan {
  bars: number;
  /** Seconds in A where the blend starts. */
  aStart: number;
  /** Seconds in B where the blend starts and where B carries on alone. */
  bStart: number;
  bEnd: number;
  fold: 0.5 | 1 | 2;
}

export interface Transition { mode: TransitionMode; reason: string; beat?: BeatPlan }

export const MODE_LABEL: Record<TransitionMode, string> = { beatmatch: 'Beat-matched', fade: 'Fade', cut: 'Cut' };

/** Volume ramps are ignored on some platforms, so the player can narrow capabilities at runtime. */
export type CapabilityLookup = (s: SourceId) => Capabilities;

export function planTransition(
  a: Track, b: Track, settings: Pick<RoomSettings, 'transition' | 'blendBars'>,
  capabilities: CapabilityLookup = (s) => CAPABILITIES[s],
): Transition {
  const ca = capabilities(a.source), cb = capabilities(b.source);
  if (settings.transition === 'cut') return { mode: 'cut', reason: 'The host chose hard cuts.' };
  if (!ca.fade || !cb.fade) return { mode: 'cut', reason: "This device can't change the volume for that source." };
  const short = [a, b].some((t) => t.duration > 0 && t.duration < 20);
  if (short) return { mode: 'cut', reason: 'One of these is too short to fade.' };
  if (settings.transition === 'fade') return { mode: 'fade', reason: 'The host chose fades.' };
  const streaming = [a, b].find((t) => !capabilities(t.source).blend);
  if (streaming) {
    const name = streaming.source === 'spotify' ? 'Spotify' : 'YouTube';
    return { mode: 'fade', reason: `${name} audio is protected, so it can only fade out and in, never overlap.` };
  }
  if (!a.analysis || !b.analysis) return { mode: 'fade', reason: 'Still listening for the beat.' };
  const beat = planBeats(a.analysis, a.duration, b.analysis, b.duration, settings.blendBars);
  return typeof beat === 'string' ? { mode: 'fade', reason: beat }
    : { mode: 'beatmatch', beat, reason: `Both tracks play in time for ${beat.bars} bars and swap basslines halfway.` };
}

/** Returns a plan, or a sentence saying why these two cannot be beat-matched. */
export function planBeats(a: SharedAnalysis, aDur: number, b: SharedAnalysis, bDur: number, want: RoomSettings['blendBars']): BeatPlan | string {
  if (Math.min(a.beatConfidence, b.beatConfidence) < MIN_BEAT_CONFIDENCE) return "One of these has no steady beat to match.";
  const { fold, ratio } = tempoRatio(a.bpm, b.bpm);
  if (Math.abs(ratio - 1) > MAX_BEND) return `The tempos are too far apart (${Math.round(a.bpm)} and ${Math.round(b.bpm)} BPM).`;
  const barA = a.beatLength * 4, barB = b.beatLength * 4;
  const downA = a.firstBeat + a.downbeat * a.beatLength, downB = b.firstBeat + b.downbeat * b.beatLength;
  for (const bars of want === 'auto' ? [16, 8, 4] : [want, 8, 4].filter((n) => n <= want)) {
    const seconds = bars * barA;
    if (want === 'auto' && seconds > 24) continue;
    // B's own bars pass at `fold` times A's rate.
    const barsB = bars / fold;
    const lastBar = Math.floor((aDur - 0.1 - downA - seconds) / barA);
    const firstLanding = Math.ceil(barsB);
    const lastLanding = Math.min(Math.floor((bDur * 0.45 - downB) / barB), b.barEnergy.length - 1);
    if (lastBar * barA + downA < aDur * 0.5 || lastLanding < firstLanding) continue;
    const out = bestExit(a, lastBar, Math.ceil((aDur * 0.6 - downA) / barA));
    const land = bestLanding(b, firstLanding, lastLanding);
    return { bars, fold, aStart: downA + out * barA, bStart: downB + (land - barsB) * barB, bEnd: downB + land * barB };
  }
  return 'These tracks are too short to blend.';
}

const around = (e: number[], bar: number) => {
  const avg = (v: number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : -60);
  return avg(e.slice(bar, bar + 4)) - avg(e.slice(Math.max(0, bar - 4), bar));
};

/** Leave on a phrase boundary, as late as possible, ideally where A is about to thin out. */
function bestExit(a: SharedAnalysis, last: number, first: number): number {
  let best = Math.max(0, last), top = -Infinity;
  for (let bar = Math.max(1, first); bar <= last; bar++) {
    const score = (bar % 8 === 0 ? 3 : bar % 4 === 0 ? 2 : 0) + Math.max(0, Math.min(6, -around(a.barEnergy, bar))) * 0.5 + (bar / Math.max(1, last)) * 4;
    if (score > top) { top = score; best = bar; }
  }
  return best;
}

/** Finish the blend where B opens up: its drop, or the first vocal. */
function bestLanding(b: SharedAnalysis, first: number, last: number): number {
  let best = first, top = -Infinity;
  for (let bar = first; bar <= last; bar++) {
    const score = (bar % 8 === 0 ? 3 : bar % 4 === 0 ? 2 : 0) + Math.max(0, Math.min(6, around(b.barEnergy, bar))) - (bar - first) * 0.12;
    if (score > top) { top = score; best = bar; }
  }
  return best;
}
