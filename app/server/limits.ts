/** Token bucket: `size` actions at once, refilled over `perSeconds`. */
export class Bucket {
  private buckets = new Map<string, { tokens: number; at: number }>();
  private size: number;
  private perSeconds: number;
  constructor(size: number, perSeconds: number) { this.size = size; this.perSeconds = perSeconds; }

  take(key: string, now = Date.now(), cost = 1): boolean {
    const b = this.buckets.get(key) ?? { tokens: this.size, at: now };
    b.tokens = Math.min(this.size, b.tokens + ((now - b.at) / 1000) * (this.size / this.perSeconds));
    b.at = now;
    const ok = b.tokens >= cost;
    if (ok) b.tokens -= cost;
    this.buckets.set(key, b);
    if (this.buckets.size > 5000) this.sweep(now);
    return ok;
  }

  private sweep(now: number) {
    for (const [k, b] of this.buckets) if (now - b.at > this.perSeconds * 1000) this.buckets.delete(k);
  }
}
