import { EXPLORE, FADE_CHOICES } from '../server/room.ts';
import type { Decision } from '../server/telemetry.ts';
import { pickBest, TUNING, weigh, type Fit, type Weights } from '../shared/scoring.ts';
import { seeded, type Policy } from './replay.ts';

/** Made-up listeners, for testing the loop. Never evidence about real ones. */
export interface World {
  /** What these listeners really care about. */
  taste: Weights;
  /** 0 means they skip at random, whatever comes next. */
  strength: number;
  bestFade: number;
}

export function synthesize(sessions: number, world: World, seed = 7, policy: Policy = TUNING): Decision[] {
  const r = seeded(seed), out: Decision[] = [], hex = () => Math.floor(r() * 2 ** 32).toString(16).padStart(8, '0');
  for (let s = 0; s < sessions; s++) {
    const session = hex() + hex(), mood = (r() - 0.5) * 0.2, songs = 8 + Math.floor(r() * 18);
    for (let n = 0; n < songs; n++) {
      const streaming = r() < 0.4, count = 2 + Math.floor(r() * 6);
      const fits = Array.from({ length: count }, (): Fit => ({ key: Math.round(r() * 100) / 100, tempo: Math.round(r() * 100) / 100, energy: Math.round(r() * 100) / 100 }));
      const best = pickBest(fits, policy.weights), chosen = r() < EXPLORE ? Math.floor(r() * count) : best;
      const seconds = r() < EXPLORE ? FADE_CHOICES[Math.floor(r() * FADE_CHOICES.length)]! : policy.fadeSeconds;
      const good = streaming ? 1 - Math.abs(Math.log2(seconds / world.bestFade)) / 2 : weigh(fits[chosen]!, world.taste);
      const skip = r() < Math.min(0.9, Math.max(0.02, 0.35 - mood - world.strength * (good - 0.5)));
      const early = skip && r() < 0.6, voted = r() < 0.3;
      out.push({
        v: 1, session, n, tuning: TUNING.version,
        next: streaming ? null : { fits, chosen, propensity: EXPLORE / count + (chosen === best ? 1 - EXPLORE : 0) },
        fade: streaming ? { seconds, propensity: EXPLORE / FADE_CHOICES.length + (seconds === policy.fadeSeconds ? 1 - EXPLORE : 0) } : null,
        outcome: { completion: early ? r() * 0.1 : skip ? 0.1 + r() * 0.8 : 1, earlySkip: early, thumbs: voted ? (skip ? -1 : 1) : null, wait: r() * 40 },
      });
    }
  }
  return out;
}
