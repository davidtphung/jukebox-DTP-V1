import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Fit } from '../shared/scoring.ts';

/**
 * One line per finished track. Deliberately narrow: scores and outcomes only. There is no
 * field for a title, link, name, address or account, so none can leak into the log.
 */
export interface Outcome {
  /** Fraction of the track that was played. */
  completion: number;
  /** Skipped within 30 seconds of the transition. */
  earlySkip: boolean;
  /** Mean of thumbs on the transition, -1..1, null when nobody voted. */
  thumbs: number | null;
  /** Minutes the track waited in the queue. */
  wait: number;
}

export interface Decision {
  v: 1;
  session: string;
  n: number;
  /** What flow mode could have picked, and how likely each pick was. Null when flow mode didn't choose. */
  next: { fits: (Fit | null)[]; chosen: number; propensity: number } | null;
  /** Fade length used into this track, when it was a volume fade. */
  fade: { seconds: number; propensity: number } | null;
  tuning: number;
  outcome: Outcome;
}

export class TelemetryLog {
  private folder: string;
  constructor(data: string) { this.folder = join(data, 'sessions'); }

  async write(d: Decision): Promise<void> {
    if (!/^[0-9a-f]{16}$/.test(d.session)) return;
    await mkdir(this.folder, { recursive: true });
    await appendFile(join(this.folder, `${d.session}.jsonl`), JSON.stringify(d) + '\n');
  }
}
