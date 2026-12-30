import { expect, test } from 'vitest';
import { coverArt } from '../../shared/art.ts';

test('the same track always gets the same cover', () => {
  const t = { seed: 'Night Ferry', bpm: 124, camelot: '8A' };
  expect(coverArt(t)).toBe(coverArt(t));
  expect(coverArt(t)).not.toBe(coverArt({ ...t, seed: 'Copper Sun' }));
});

test('a title can never put markup into the cover', () => {
  expect(coverArt({ seed: '"><script>alert(1)</script>' })).not.toContain('script');
});

test('an unknown key is drawn in grey, a known one in colour', () => {
  const chroma = (svg: string) => Math.max(...[...svg.matchAll(/#(..)(..)(..)/g)].map((m) => {
    const v = m.slice(1).map((h) => parseInt(h, 16));
    return Math.max(...v) - Math.min(...v);
  }));
  expect(chroma(coverArt({ seed: 'x' }))).toBeLessThan(25);
  expect(chroma(coverArt({ seed: 'x', camelot: '3B', bpm: 100 }))).toBeGreaterThan(80);
});
