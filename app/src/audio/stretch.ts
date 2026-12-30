/** Matching times in the source and in the output, both rising. Between the points it's a straight line. */
export interface TimeMap { src: number[]; out: number[] }

const SIZE = 2048, HOP = SIZE / 2, REACH = 441;

/**
 * Changes tempo without changing pitch (WSOLA): short windows are taken from where the map points, each
 * nudged by up to 10 ms so its wave lines up with the one before it.
 *
 * The first samples come out exactly as they were, so that end joins the untouched recording without a
 * seam. With `anchorEnd` the last ones do instead.
 */
export function stretch(channels: Float32Array[], sr: number, map: TimeMap, anchorEnd = false): Float32Array<ArrayBuffer>[] {
  if (anchorEnd) {
    const end = channels[0]!.length / sr, last = map.out[map.out.length - 1]!;
    const back = channels.map((c) => c.slice().reverse());
    return stretch(back, sr, { src: map.src.map((t) => end - t).reverse(), out: map.out.map((t) => last - t).reverse() }).map((c) => c.reverse());
  }
  const length = Math.round((map.out[map.out.length - 1]! - map.out[0]!) * sr), first = Math.round(map.src[0]! * sr);
  const out = channels.map(() => new Float32Array(length));
  const win = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  const n = channels[0]!.length, mono = new Float32Array(n);
  for (const c of channels) for (let i = 0; i < n; i++) mono[i]! += c[i]!;
  let seg = 0;
  /** Output sample to source sample. */
  const where = (o: number) => {
    const t = map.out[0]! + o / sr;
    while (seg < map.out.length - 2 && t > map.out[seg + 1]!) seg++;
    const a = map.out[seg]!, b = map.out[seg + 1]!, x = map.src[seg]!, y = map.src[seg + 1]!;
    return (x + ((t - a) / (b - a)) * (y - x)) * sr;
  };
  /** How alike two stretches are, on every fourth sample. 1 is identical. */
  const alike = (a: number, b: number) => {
    let d = 0, p = 1e-9, q = 1e-9;
    for (let i = 0; i < HOP; i += 4) { const u = mono[a + i] ?? 0, v = mono[b + i] ?? 0; d += u * v; p += u * u; q += v * v; }
    return d / Math.sqrt(p * q);
  };
  let from = first - HOP;
  for (let at = -HOP; at < length; at += HOP) {
    if (at > 0) {
      const ideal = Math.round(where(at)), next = from + HOP;
      let best = ideal, top = -Infinity;
      // Pulled a little towards the exact spot, so drums stay on the beat.
      const score = (d: number) => alike(next, ideal + d) - 0.12 * (d / REACH) ** 2;
      if (Math.abs(next - ideal) <= REACH) { best = next; top = score(next - ideal) + 0.02; }
      let coarse = best - ideal;
      for (let d = -REACH; d <= REACH; d += 9) { const s = score(d); if (s > top) { top = s; best = ideal + d; coarse = d; } }
      for (let d = Math.max(-REACH, coarse - 8); d <= Math.min(REACH, coarse + 8); d++) { const s = score(d); if (s > top) { top = s; best = ideal + d; } }
      from = best;
    } else if (at === 0) from = first;
    for (let c = 0; c < channels.length; c++) {
      const x = channels[c]!, y = out[c]!;
      for (let i = Math.max(0, -at), e = Math.min(SIZE, length - at); i < e; i++) y[at + i]! += (x[from + i] ?? 0) * win[i]!;
    }
  }
  return out;
}

/** Times of every beat of a blend: in A, in B, and in the mix, where the tempo glides from one to the other. */
export function blendMaps(o: { aStart: number; bStart: number; beatA: number; beatB: number; beats: number; glide: number[] }): { a: TimeMap; b: TimeMap; seconds: number } {
  const at = (from: number, step: number) => o.glide.map((_, i) => from + i * step);
  return { a: { src: at(o.aStart, o.beatA), out: o.glide }, b: { src: at(o.bStart, o.beatB), out: o.glide }, seconds: o.glide[o.beats]! };
}
