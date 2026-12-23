import { isTracked } from './coords';
import type { Landmark } from './types';
const alpha = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
/** One Euro filter: heavy smoothing when still, low lag when moving.
 *  A lost point is not filtered and restarts fresh when it returns. */
export class Smoother {
  private state: ({ v: number[]; d: number[] } | null)[] = [];
  private last = 0;
  constructor(private minCutoff = 1.5, private beta = 8) {}
  reset() { this.state = []; }
  apply(points: Landmark[], timestampMs: number): Landmark[] {
    const dt = Math.max((timestampMs - this.last) / 1000, 1e-3);
    this.last = timestampMs;
    if (!points.length || dt > 0.5) this.reset();
    return points.map((p, i) => {
      if (!isTracked(p)) { this.state[i] = null; return p; }
      const raw = [p.x, p.y, p.z];
      const s = this.state[i] ??= { v: raw.slice(), d: [0, 0, 0] };
      raw.forEach((x, k) => {
        s.d[k] += alpha(1, dt) * ((x - s.v[k]) / dt - s.d[k]);
        s.v[k] += alpha(this.minCutoff + this.beta * Math.abs(s.d[k]), dt) * (x - s.v[k]);
      });
      return { x: s.v[0], y: s.v[1], z: s.v[2], visibility: p.visibility };
    });
  }
}
