import type { Landmark } from '../core/types';
export type Gesture = 'none' | 'open' | 'fist' | 'pinch' | 'point';
export const T = { extended: 1.15, curled: 1.05, thumbOut: 1.1, pinchOn: 0.25, pinchOff: 0.4, reach: 1.15 };
const score = (margin: number) => Math.min(1, Math.max(0, 0.55 + margin * 2));
/** Geometric rules on one frame. Ratios make them independent of hand size.
 *  aspect = video width / height. confidence is a rule margin, not a probability. */
export function classify(l: Landmark[], aspect: number, pinching = false): { gesture: Gesture; confidence: number } {
  const d = (a: number, b: number) =>
    Math.hypot((l[a].x - l[b].x) * aspect, l[a].y - l[b].y, (l[a].z - l[b].z) * aspect);
  const palm = d(0, 9);
  if (!(palm > 0.02)) return { gesture: 'none', confidence: 0 };
  const gap = d(4, 8) / palm, limit = pinching ? T.pinchOff : T.pinchOn;
  // reach keeps a closed fist, where thumb and index also touch, from reading as a pinch
  const reach = d(0, 8) / d(0, 5);
  if (gap < limit && reach > T.reach) return { gesture: 'pinch', confidence: score(Math.min(limit - gap, reach - T.reach)) };
  const r = [8, 12, 16, 20].map(tip => d(0, tip) / d(0, tip - 2));
  const thumb = d(4, 17) / palm;
  const out = (v: number) => v - T.extended, inn = (v: number) => T.curled - v;
  const rules: [Gesture, number[]][] = [
    ['open', [...r.map(out), thumb - T.thumbOut]],
    ['point', [out(r[0]), ...r.slice(1).map(inn)]],
    ['fist', r.map(inn)],
  ];
  for (const [gesture, margins] of rules) {
    const m = Math.min(...margins);
    if (m > 0) return { gesture, confidence: score(m) };
  }
  return { gesture: 'none', confidence: 0 };
}
