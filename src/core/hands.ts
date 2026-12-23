import { Smoother } from './smoothing';
import type { Landmark } from './types';
export type Side = 'Left' | 'Right';
export const SIDES: Side[] = ['Left', 'Right'];
/** score is the handedness score: MediaPipe gives no per-landmark confidence for hands. */
export interface Hand { side: Side; score: number; landmarks: Landmark[]; stale: boolean; world?: Landmark[] }
export interface HandTracker { detect(video: HTMLVideoElement, timestampMs: number): Hand[]; close(): void }
export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20],
];
export const HOLD_MS = 200;
/** Smooths each side separately and holds a lost hand briefly, marked stale. */
export class HandStabilizer {
  private slots = new Map<Side, { hand: Hand; seen: number; filter: Smoother }>();
  reset() { this.slots.clear(); }
  apply(hands: Hand[], now: number): Hand[] {
    for (const h of hands) {
      if (h.landmarks.length !== 21) continue;
      const filter = this.slots.get(h.side)?.filter ?? new Smoother();
      this.slots.set(h.side, { filter, seen: now,
        hand: { ...h, stale: false, landmarks: filter.apply(h.landmarks, now) } });
    }
    return SIDES.flatMap(side => {
      const s = this.slots.get(side);
      if (!s) return [];
      if (now - s.seen > HOLD_MS) { this.slots.delete(side); return []; }
      return [s.seen === now ? s.hand : { ...s.hand, stale: true }];
    });
  }
}
