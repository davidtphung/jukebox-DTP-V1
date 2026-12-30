import type { Analysis } from '../../shared/types.ts';
import { findDownbeat, fitGrid, onsets } from './grid.ts';

/** The two parts of Essentia this app uses. */
export interface Listener { ticks(x: Float32Array): Float32Array; key(x: Float32Array): { key: string; scale: string; strength: number } }

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS: Record<string, string> = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' };

/** "A", "minor" to "8A". Neighbours on the Camelot wheel are a fifth apart. */
export function toCamelot(key: string, scale: string): string {
  const pc = NOTES.indexOf(FLATS[key] ?? key);
  if (pc < 0 || !/^(minor|major)$/.test(scale)) return '';
  const minor = scale === 'minor';
  return `${(((pc - (minor ? 9 : 0) + 12) * 7 + 7) % 12) + 1}${minor ? 'A' : 'B'}`;
}

const dB = (power: number) => 10 * Math.log10(Math.max(1e-10, power));
const TARGET = -16;

/** Everything the jukebox knows about a song. `x` is mono at 44.1 kHz. `peak` is the loudest sample on either channel. */
export function analyze(x: Float32Array, sr: number, listen: Listener, peak = 1): Analysis {
  const duration = x.length / sr, onset = onsets(x, sr);
  const grid = fitGrid(listen.ticks(x), onset, sr, duration);
  const { key, scale, strength } = listen.key(x);
  const beatLength = grid?.beatLength ?? 0.5, firstBeat = grid?.firstBeat ?? 0;
  const downbeat = grid ? findDownbeat(x, sr, grid) : 0;
  const barEnergy: number[] = [], bar = beatLength * 4;
  for (let t = firstBeat + downbeat * beatLength; t + bar <= duration; t += bar) {
    let s = 0;
    const a = Math.max(0, Math.round(t * sr)), b = Math.round((t + bar) * sr);
    for (let i = a; i < b; i++) s += x[i]! ** 2;
    barEnergy.push(Math.round(dB(s / (b - a)) * 10) / 10);
  }
  // Loudness of the parts people hear as "the song", leaving out quiet intros and breaks.
  const block = Math.round(0.4 * sr), blocks: number[] = [];
  for (let i = 0; i + block <= x.length; i += block) { let s = 0; for (let j = i; j < i + block; j++) s += x[j]! ** 2; blocks.push(s / block); }
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length), audible = blocks.filter((p) => dB(p) > -60);
  const loud = dB(mean(audible.filter((p) => dB(p) > dB(mean(audible)) - 10)));
  const waveform = Array.from({ length: 240 }, (_, i) => {
    let top = 0;
    for (let j = Math.floor((i * x.length) / 240); j < Math.floor(((i + 1) * x.length) / 240); j++) top = Math.max(top, Math.abs(x[j]!));
    return Math.round(top * 1000) / 1000;
  });
  const camelot = strength >= 0.35 ? toCamelot(key, scale) : '';
  return {
    bpm: grid ? Math.round((60 / beatLength) * 100) / 100 : 0, beatConfidence: Math.round((grid?.confidence ?? 0) * 1000) / 1000,
    firstBeat, beatLength, downbeat, camelot, keyName: camelot ? `${key} ${scale}` : '', keyConfidence: Math.min(1, Math.max(0, strength)),
    barEnergy, gainDb: audible.length ? Math.round(Math.max(-14, Math.min(9, TARGET - loud, -0.5 - 20 * Math.log10(Math.max(1e-4, peak)))) * 10) / 10 : 0, waveform,
  };
}
