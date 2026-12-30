/** SHA-256 for pages opened over plain http on a local network, where crypto.subtle doesn't exist. */
const K = new Uint32Array(64);
const H0 = new Uint32Array(8);
{
  let n = 2, i = 0;
  const frac = (x: number) => ((x - Math.floor(x)) * 2 ** 32) >>> 0;
  while (i < 64) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (prime) { if (i < 8) H0[i] = frac(n ** 0.5); K[i++] = frac(Math.cbrt(n)); }
    n++;
  }
}

export function sha256js(data: Uint8Array): string {
  const h = H0.slice(), w = new Uint32Array(64);
  const total = Math.ceil((data.length + 9) / 64) * 64, tailAt = Math.floor(data.length / 64) * 64;
  const tail = new Uint8Array(total - tailAt);
  tail.set(data.subarray(tailAt));
  tail[data.length - tailAt] = 0x80;
  const tv = new DataView(tail.buffer);
  tv.setUint32(tail.length - 8, Math.floor((data.length * 8) / 2 ** 32));
  tv.setUint32(tail.length - 4, (data.length * 8) >>> 0);
  const body = new DataView(data.buffer, data.byteOffset, tailAt);
  for (let o = 0; o < total; o += 64) {
    const [v, at] = o < tailAt ? [body, o] : [tv, o - tailAt];
    for (let i = 0; i < 16; i++) w[i] = v.getUint32(at + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!, b = w[i - 2]!;
      w[i] = w[i - 16]! + w[i - 7]! + ((a >>> 7 | a << 25) ^ (a >>> 18 | a << 14) ^ a >>> 3) + ((b >>> 17 | b << 15) ^ (b >>> 19 | b << 13) ^ b >>> 10);
    }
    let [a, b, c, d, e, f, g, x] = h as unknown as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const t1 = (x + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + (e & f ^ ~e & g) + K[i]! + w[i]!) | 0;
      const t2 = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + (a & b ^ a & c ^ b & c)) | 0;
      x = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, x].forEach((v2, i) => { h[i] = h[i]! + v2; });
  }
  return [...h].map((v) => v.toString(16).padStart(8, '0')).join('');
}

export async function sha256(data: ArrayBuffer): Promise<string> {
  if (!globalThis.crypto?.subtle) return sha256js(new Uint8Array(data));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
