import { tempoGlide } from '../../shared/crossfade.ts';
import type { BeatPlan } from '../../shared/transition.ts';
import type { SharedAnalysis } from '../../shared/types.ts';
import { whole, type Blend } from './mixer.ts';
import { blendMaps, type TimeMap } from './stretch.ts';
import { quick } from './work.ts';

const PAD = 0.5;

/** Cuts out the overlap and warps it in the worker. When the tempo doesn't change there's nothing to do. */
async function warp(ctx: BaseAudioContext, buffer: AudioBuffer, map: TimeMap, anchorEnd: boolean): Promise<AudioBuffer | null> {
  if (map.src.every((t, i) => Math.abs(t - map.src[0]! - map.out[i]!) < 1e-4)) return null;
  const sr = buffer.sampleRate, lo = Math.max(0, Math.floor((map.src[0]! - PAD) * sr)), hi = Math.min(buffer.length, Math.ceil((map.src.at(-1)! + PAD) * sr));
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c).slice(lo, hi));
  const out = await quick({ t: 'stretch', channels, map: { src: map.src.map((t) => t - lo / sr), out: map.out }, anchorEnd }, channels.map((c) => c.buffer));
  const made = ctx.createBuffer(out.length, out[0]!.length, sr);
  out.forEach((c, i) => made.copyToChannel(c, i));
  return made;
}

export async function beatBlend(ctx: BaseAudioContext, a: AudioBuffer, aa: SharedAnalysis, b: AudioBuffer, ab: SharedAnalysis, plan: BeatPlan): Promise<Blend> {
  const beats = plan.bars * 4, beatB = ab.beatLength / plan.fold;
  const aStart = whole(plan.aStart), bEnd = whole(plan.bEnd), bStart = bEnd - beats * beatB;
  const maps = blendMaps({ aStart, bStart, beatA: aa.beatLength, beatB, beats, glide: tempoGlide(aa.beatLength, beatB, beats) });
  const [wa, wb] = await Promise.all([warp(ctx, a, maps.a, false), warp(ctx, b, maps.b, true)]);
  return { seconds: whole(maps.seconds), aStart, bStart, bEnd, a: wa, b: wb, beats };
}

/** A plain crossfade for local songs without a common beat. */
export function plainBlend(a: AudioBuffer, b: AudioBuffer, seconds: number): Blend {
  const s = whole(Math.min(seconds, a.duration / 3, b.duration / 3));
  return { seconds: s, aStart: whole(a.duration - s), bStart: 0, bEnd: s, a: null, b: null, beats: 0 };
}
