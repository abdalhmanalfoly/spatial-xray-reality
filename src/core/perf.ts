export interface Sample { fps: number; inference: number; processing: number; render: number; dropped: number }
/** Averages over 500 ms windows. dropped = camera frames presented but never processed (running total). */
export class PerfMonitor {
  private n = 0; private sum = [0, 0, 0]; private since = -1; private last = 0; private dropped = 0;
  frame(presented: number, inference: number, processing: number) {
    if (this.last && presented > this.last + 1) this.dropped += presented - this.last - 1;
    this.last = presented; this.n++; this.sum[0] += inference; this.sum[1] += processing;
  }
  render(ms: number) { this.sum[2] = this.sum[2] ? this.sum[2] * 0.9 + ms * 0.1 : ms; }
  sample(now: number): Sample | null {
    if (this.since < 0) this.since = now;
    const span = now - this.since;
    if (span < 500) return null;
    const n = this.n || 1;
    const s = { fps: this.n * 1000 / span, inference: this.sum[0] / n, processing: this.sum[1] / n,
      render: this.sum[2], dropped: this.dropped };
    this.n = 0; this.sum[0] = this.sum[1] = 0; this.since = now;
    return s;
  }
}
