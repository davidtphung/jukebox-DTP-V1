/**
 * Placeholder covers, drawn from the track itself. Hue follows the Camelot wheel, so covers that sit
 * near each other in colour mix well together. Tempo sets how tightly the pattern repeats. A track whose
 * key isn't known is drawn in grey, because a made-up colour would claim something the app doesn't know.
 */
export interface ArtInput { seed: string; bpm?: number; camelot?: string }

function random(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function hex(h: number, s: number, l: number) {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

const n = (x: number) => String(Math.round(x * 100) / 100);

/** A 200 by 200 SVG. Contains only shapes and numbers, never text from the track. */
export function coverArt({ seed, bpm = 0, camelot = '' }: ArtInput, size = 200): string {
  const r = random(seed), key = /^(\d+)([AB])$/.exec(camelot);
  const hue = key ? ((Number(key[1]) - 1) * 30 + 200) % 360 : 220, sat = key ? 1 : 0.06;
  const minor = key?.[2] !== 'B';
  const paper = hex(hue, 0.55 * sat, minor ? 0.2 : 0.86), ink = hex(hue, 0.85 * sat, minor ? 0.68 : 0.42), spark = hex((hue + 28) % 360, 0.9 * sat, minor ? 0.86 : 0.24);
  const count = Math.round(5 + Math.max(0, Math.min(1, ((bpm || 110) - 70) / 90)) * 9);
  const shapes: string[] = [], kind = Math.floor(r() * 5);
  if (kind === 0) {
    // Grooves around an off-centre spindle.
    const cx = 40 + r() * 120, cy = 40 + r() * 120;
    for (let i = count; i > 0; i--) shapes.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n((i * 190) / count)}" fill="none" stroke="${i % 4 === 1 ? spark : ink}" stroke-width="${n(60 / count)}"/>`);
    shapes.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="9" fill="${spark}"/>`);
  } else if (kind === 1) {
    // Level bars.
    const w = 200 / (count * 2 + 1);
    for (let i = 0; i < count; i++) { const h = 30 + r() * 140; shapes.push(`<rect x="${n(w + i * 2 * w)}" y="${n(100 - h / 2)}" width="${n(w)}" height="${n(h)}" rx="${n(w / 2)}" fill="${i % 5 === 2 ? spark : ink}"/>`); }
  } else if (kind === 2) {
    // Stacked waves.
    const amp = 8 + r() * 14, turns = 1 + Math.floor(r() * 3), step = 200 / turns / 2;
    for (let i = 0; i <= count; i++) {
      const y = (i * 200) / count;
      let d = `M0 ${n(y)}`;
      for (let k = 0; k < turns * 2; k++) d += `Q${n(step * (k + 0.5))} ${n(y + (k % 2 ? 2 : -2) * amp)} ${n(step * (k + 1))} ${n(y)}`;
      shapes.push(`<path d="${d}" fill="none" stroke="${i % 4 === 2 ? spark : ink}" stroke-width="${n(70 / count)}"/>`);
    }
  } else if (kind === 3) {
    // Half moons.
    const g = Math.max(2, Math.round(count / 3)), c = 200 / g;
    for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) {
      const px = x * c, py = y * c, up = r() > 0.5;
      shapes.push(`<path d="M${n(px)} ${n(py + c / 2)}A${n(c / 2)} ${n(c / 2)} 0 0 ${up ? 1 : 0} ${n(px + c)} ${n(py + c / 2)}Z" fill="${r() > 0.78 ? spark : ink}"/>`);
    }
  } else {
    // A sun over a horizon.
    const cy = 84 + r() * 30, rad = 46 + r() * 22;
    shapes.push(`<circle cx="100" cy="${n(cy)}" r="${n(rad)}" fill="${spark}"/>`);
    for (let i = 0; i < count; i++) { const y = cy + 6 + ((200 - cy) * i) / count; shapes.push(`<rect x="0" y="${n(y)}" width="200" height="${n(2 + (i / count) * 9)}" fill="${i % 2 ? paper : ink}"/>`); }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 200 200"><rect width="200" height="200" fill="${paper}"/>${shapes.join('')}</svg>`;
}
