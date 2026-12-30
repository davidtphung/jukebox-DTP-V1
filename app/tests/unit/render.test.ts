import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { buildCommand, fileName, MAX_NEW_SECONDS, problem, quote, STYLES, timeFor, toWav } from '../../src/render/command.ts';

test('titles can never break out of the command', () => {
  for (const s of ["it's; rm -rf ~", '$(whoami)', '`id`', 'a"b', 'new\nline', '--flag', "'"]) expect(execFileSync('sh', ['-c', `printf %s ${quote(s)}`]).toString()).toBe(s);
  expect(fileName("../../it's; $(whoami)", 60)).toBe('its-whoami-60s.wav');
  expect(fileName('--help', 60)).toBe('help-60s.wav');
  expect(fileName('夜', 60)).toBe('song-60s.wav');
});

test('the command asks for the prompt plus the new part', () => {
  const c = buildCommand({ title: 'Night Ferry', from: 220, seconds: 8, genre: 'Classic Pop', artist: 'Elvis Presley' });
  expect(c).toContain("--audio_file=night-ferry-220s.wav --prompt_length_in_seconds=12 --sample_length_in_seconds=20");
  expect(c).toContain("'--artist=Elvis Presley' '--genre=Classic Pop'");
});

test('the cap and the 12 seconds are enforced', () => {
  expect(problem({ from: 220, seconds: 20, duration: 300 })).toBeNull();
  expect(problem({ from: 220, seconds: MAX_NEW_SECONDS + 1, duration: 300 })).toMatch(/limit is 60/);
  expect(problem({ from: 11, seconds: 20, duration: 300 })).toMatch(/12 seconds/);
  expect(problem({ from: 301, seconds: 20, duration: 300 })).toMatch(/past the end/);
  expect(problem({ from: 20, seconds: NaN, duration: 300 })).toBeTruthy();
  expect(timeFor(20)).toBe('about 3 hours');
  expect(timeFor(90)).toBe('about 14 hours');
});

test('every style is in the vocabulary the model was trained with', () => {
  const ids = (f: string) => new Set(readFileSync(`../jukebox/data/ids/${f}`, 'utf8').split('\n').map((l) => l.split(';')[0]));
  const artists = ids('v2_artist_ids.txt'), genres = ids('v2_genre_ids.txt');
  // The same cleaning as jukebox/data/artist_genre_processor.py.
  const norm = (s: string) => [...s.toLowerCase()].map((c) => (/[a-z0-9]/.test(c) ? c : '_')).join('').replace(/_+/g, '_').replace(/^_|_$/g, '');
  for (const s of STYLES) { expect(artists, s.artist).toContain(norm(s.artist)); for (const w of norm(s.genre).split('_')) expect(genres, w).toContain(w); }
});

test('the prompt file is a plain WAV of just the part asked for', () => {
  const w = new DataView(toWav([Float32Array.from({ length: 1000 }, (_, i) => i / 1000)], 100, 2, 5));
  expect(w.byteLength).toBe(44 + 300 * 2);
  expect(w.getUint32(24, true)).toBe(100);
  expect(w.getInt16(44, true)).toBe(Math.trunc(0.2 * 32767));
});
