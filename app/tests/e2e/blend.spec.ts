import { expect, test } from '@playwright/test';

const DEV = 'http://127.0.0.1:5198';

test('a beat-matched blend lands every beat of both songs together, and joins without a click', async ({ page }) => {
  await page.goto(DEV);
  const r = await page.evaluate(async () => {
    const at = (p: string) => import(/* @vite-ignore */ p);
    const { scheduleBlend, makeDeck } = await at('/src/audio/mixer.ts'), { beatBlend } = await at('/src/audio/prepare.ts'), { planBeats } = await at('/shared/transition.ts');
    const sr = 44100, seconds = 60;
    const song = (bpm: number, first: number, toneOnly = false) => {
      const b = new AudioBuffer({ length: sr * seconds, sampleRate: sr, numberOfChannels: 1 }), d = b.getChannelData(0), beat = 60 / bpm;
      for (let i = 0; i < d.length; i++) { const t = i / sr, k = ((t - first) % beat + beat) % beat; d[i] = toneOnly ? 0.5 * Math.sin(2 * Math.PI * 200 * t) : (t >= first ? 0.8 * Math.exp(-k * 60) * Math.sin(2 * Math.PI * 1500 * k) : 0); }
      return b;
    };
    const info = (bpm: number, first: number) => ({ bpm, beatConfidence: 1, firstBeat: first, beatLength: 60 / bpm, downbeat: 0, camelot: '8A', keyName: '', keyConfidence: 1, gainDb: 0, barEnergy: Array(Math.floor(seconds / (240 / bpm))).fill(-12) });
    const out = [];
    for (const [ba, bb] of [[124, 126], [120, 128], [126, 122], [124, 124], [70, 138]] as const) {
      const a = song(ba, 0.31), b = song(bb, 0.17), ia = info(ba, 0.31), ib = info(bb, 0.17);
      const plan = planBeats(ia, seconds, ib, seconds, 'auto');
      const len = Math.ceil((seconds + 40) * sr), ctx = new OfflineAudioContext(2, len, sr), merge = ctx.createChannelMerger(2); merge.connect(ctx.destination);
      const side = (n: number) => { const g = ctx.createGain(); g.connect(merge, 0, n); return g; };
      const blend = await beatBlend(ctx, a, ia, b, ib, plan);
      const da = makeDeck(ctx, { id: 'a', buffer: a, gainDb: 0 }, side(0)), db = makeDeck(ctx, { id: 'b', buffer: b, gainDb: 0 }, side(1));
      const start = 5; da.piece(a, 0, blend.aStart - start, start);
      scheduleBlend(da, db, blend, start);
      const made = await ctx.startRendering(), end = start + blend.seconds;
      // Where each beat's attack sits: the first sample near full height for that beat.
      const beats = (d: Float32Array, from: number, to: number) => { const o: number[] = []; let i = Math.round(from * sr); while (i < to * sr) { let peak = 0; for (let k = i; k < i + sr * 0.3; k++) peak = Math.max(peak, Math.abs(d[k]!)); if (peak < 0.08) { i += Math.round(sr * 0.05); continue; } let k = i; while (Math.abs(d[k]!) < peak * 0.6 && k < i + sr * 0.3) k++; o.push(k / sr); i = k + Math.round(sr * 0.3); } return o; };
      const A = beats(made.getChannelData(0), start + 0.02, start + blend.seconds * 0.85), B = beats(made.getChannelData(1), start + blend.seconds * 0.15, end + 5);
      const gaps = A.filter((t) => t > start + blend.seconds * 0.2).map((t) => Math.min(...B.map((u) => Math.abs(u - t))));
      // The incoming song's own beats must carry on at its own tempo after the blend.
      const after = B.filter((t) => t > end - 0.01).slice(0, 8), drift = after.map((t, i) => Math.abs(t - after[0]! - (i * 60) / bb));

      // The same blend on a plain tone. A gap or a jump at either join would bend the wave sharply.
      const ta = song(ba, 0, true), tb = song(bb, 0, true), c2 = new OfflineAudioContext(1, len, sr), tone = await beatBlend(c2, ta, ia, tb, ib, plan);
      const xa = makeDeck(c2, { id: 'a', buffer: ta, gainDb: 0 }, c2.destination), xb = makeDeck(c2, { id: 'b', buffer: tb, gainDb: 0 }, c2.destination);
      xa.piece(ta, 0, tone.aStart - start, start); scheduleBlend(xa, xb, tone, start);
      const w = (await c2.startRendering()).getChannelData(0), smooth = 0.5 * ((2 * Math.PI * 200) / sr) ** 2;
      const bend = (at: number) => { let m = 0; for (let i = Math.round((at - 0.005) * sr); i < (at + 0.005) * sr; i++) m = Math.max(m, Math.abs(w[i + 1]! - 2 * w[i]! + w[i - 1]!)); return m / smooth; };
      out.push({ pair: `${ba} to ${bb}`, bars: plan.bars, seconds: blend.seconds, n: gaps.length, joinIn: bend(start), joinOut: bend(end), worst: Math.max(...gaps) * 1000, usual: [...gaps].sort((x, y) => x - y)[gaps.length >> 1]! * 1000, drift: Math.max(...drift) * 1000 });
    }
    return out;
  });
  // Two hits less than about ten milliseconds apart are heard as one.
  console.log(r);
  for (const x of r) { expect(x.n, x.pair).toBeGreaterThan(8); expect(x.usual, x.pair).toBeLessThan(5); expect(x.worst, x.pair).toBeLessThan(10); expect(x.drift, x.pair).toBeLessThan(1); expect(x.joinIn, x.pair).toBeLessThan(2); expect(x.joinOut, x.pair).toBeLessThan(2); }
});
