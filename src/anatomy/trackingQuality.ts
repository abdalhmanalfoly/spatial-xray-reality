import type { Hand } from '../core/hands';
import type { Landmark } from '../core/types';
import type { TrackingFeedback } from './faceTracking';

const STABLE = [0, 5, 9, 13, 17];
const VISIBLE = 0.5;

/** Measurable hand landmark quality: in-frame coverage, handedness score from the tracker,
 *  and temporal jitter of the wrist/knuckles relative to palm span. No invented percentages. */
export function handQuality(h: Hand | undefined, prev: Landmark[] | null, aspect: number, stale = false): TrackingFeedback & {
  inFrame: number; jitterRatio: number; span: number; score: number;
} {
  const l = h?.landmarks ?? [];
  if (!h || l.length !== 21 || stale)
    return { status: 'unavailable', detail: 'hand not tracked', inFrame: 0, jitterRatio: 0, span: 0, score: 0 };
  let inFrame = 0;
  for (const p of l) if (Number.isFinite(p.x) && Number.isFinite(p.y) &&
    p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && p.visibility >= VISIBLE) inFrame++;
  const span = Math.hypot((l[9].x - l[0].x) * aspect, l[9].y - l[0].y);
  let jitter = 0;
  if (prev?.length === 21) for (const i of STABLE) jitter += Math.hypot((l[i].x - prev[i].x) * aspect, l[i].y - prev[i].y);
  const jitterRatio = jitter / STABLE.length / Math.max(span, 1e-4);
  const status = inFrame < 15 || span < 0.008 || h.score < 0.25 ? 'unavailable'
    : inFrame < 21 || jitterRatio > 0.09 || h.score < 0.6 ? 'unstable' : 'stable';
  const why = status === 'stable' ? 'steady' : status === 'unstable'
    ? (jitterRatio > 0.09 ? 'jittery landmarks' : inFrame < 21 ? 'partial landmarks' : 'low handedness confidence')
    : 'poor landmarks';
  return { status, detail: `${inFrame}/21 landmarks, ${why}`, inFrame, jitterRatio, span, score: h.score };
}

/** Per-side temporal jitter memory; holds the previous frame's landmarks for quality checks. */
export class HandQualityMonitor {
  private prev: (Landmark[] | null)[] = [null, null];
  check(slot: number, h: Hand | undefined, aspect: number): TrackingFeedback & { inFrame: number; jitterRatio: number; span: number; score: number } {
    const q = handQuality(h, this.prev[slot], aspect, h?.stale);
    this.prev[slot] = h && !h.stale ? h.landmarks : null;
    return q;
  }
  reset() { this.prev = [null, null]; }
}
