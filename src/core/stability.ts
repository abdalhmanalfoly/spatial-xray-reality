import type { Landmark } from './types';
/** Stops joints flickering: show above 0.6, hide below 0.4, and hold a lost body for 200 ms. */
export class StableBody {
  private shown: boolean[] = [];
  private last: Landmark[] = [];
  private seen = 0;
  apply(points: Landmark[], now: number): Landmark[] {
    if (!points.length) {
      if (now - this.seen <= 200) return this.last;
      this.shown = [];
      return this.last = [];
    }
    this.seen = now;
    return this.last = points.map((p, i) => {
      const on = this.shown[i] = p.visibility >= (this.shown[i] ? 0.4 : 0.6);
      return { ...p, visibility: on ? Math.max(p.visibility, 0.5) : Math.min(p.visibility, 0.49) };
    });
  }
}
