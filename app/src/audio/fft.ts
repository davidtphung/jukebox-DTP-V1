/** Power spectrum of real frames. Radix-2, sized for analysis windows. */
export function fft(size: number) {
  const cos = new Float64Array(size / 2), sin = new Float64Array(size / 2), re = new Float64Array(size), im = new Float64Array(size);
  const win = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const rev = new Uint32Array(size);
  for (let i = 0; i < size / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / size); sin[i] = -Math.sin((2 * Math.PI * i) / size); }
  for (let i = 1; i < size; i++) rev[i] = (rev[i >> 1]! >> 1) | (i & 1 ? size >> 1 : 0);
  /** Fills `out` with power per bin. Samples past either end count as silence. */
  return (x: Float32Array, at: number, out: Float64Array) => {
    for (let i = 0; i < size; i++) { re[rev[i]!] = (x[at + i] ?? 0) * win[i]!; im[i] = 0; }
    for (let half = 1; half < size; half *= 2) {
      const step = size / 2 / half;
      for (let i = 0; i < size; i += half * 2) for (let j = 0; j < half; j++) {
        const a = i + j, b = a + half, c = cos[j * step]!, s = sin[j * step]!;
        const tr = re[b]! * c - im[b]! * s, ti = re[b]! * s + im[b]! * c;
        re[b] = re[a]! - tr; im[b] = im[a]! - ti; re[a] = re[a]! + tr; im[a] = im[a]! + ti;
      }
    }
    for (let i = 0; i < out.length; i++) out[i] = re[i]! ** 2 + im[i]! ** 2;
  };
}
