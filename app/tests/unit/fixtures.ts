import type { QueueItem, SharedAnalysis, SourceId, Track } from '../../shared/types.ts';

export const analysis = (o: Partial<SharedAnalysis> = {}): SharedAnalysis => {
  const bpm = o.bpm ?? 120;
  return { bpm, beatConfidence: 0.9, firstBeat: 0, beatLength: 60 / bpm, downbeat: 0, camelot: '8A', keyName: 'A minor',
    keyConfidence: 0.8, barEnergy: Array(90).fill(-14), gainDb: 0, ...o };
};
export const track = (key: string, source: SourceId = 'local', o: Partial<Track> = {}): Track =>
  ({ key: `${source}:${key}`, source, title: key, artist: 'Someone', art: '', duration: 180, link: '', ...o });
let order = 0;
export const item = (id: string, by: string, o: Partial<QueueItem> = {}): QueueItem =>
  ({ id, by, track: track(id), order: ++order, status: 'queued', pin: null, reports: [], upload: false, ...o });
