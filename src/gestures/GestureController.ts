import { SIDES, type Hand, type Side } from '../core/hands';
import { cameraToView } from '../spatial/mapping';
import { classify, type Gesture } from './classify';
export const C = { minConfidence: 0.6, confirmMs: 100, confirmFrames: 3, cooldownMs: 500, maxGapMs: 500 };
export interface Point { x: number; y: number }
/** Positions are 0..1 in the mirrored view, as the user sees it. */
export interface HandState {
  side: Side; gesture: Gesture; candidate: Gesture; confidence: number;
  pinchPoint: Point; pointer: Point; palm: Point;
  /** wrist to middle knuckle, relative to frame height */
  size: number;
}
/** release = deliberate end of a pinch (commit). cancel = tracking lost (abort). */
export interface GestureEvent {
  type: 'start' | 'end' | 'release' | 'cancel';
  gesture: Gesture; side: Side; position: Point; timestampMs: number;
}
interface Slot { state: HandState; since: number; frames: number; started: Partial<Record<Gesture, number>> }
export class GestureController {
  private slots = new Map<Side, Slot>();
  private listeners = new Set<(e: GestureEvent) => void>();
  private last = 0;
  subscribe(fn: (e: GestureEvent) => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  get hands(): HandState[] { return [...this.slots.values()].map(s => ({ ...s.state })); }
  private emit(type: GestureEvent['type'], s: HandState, timestampMs: number) {
    const e = { type, gesture: s.gesture, side: s.side, position: s.pinchPoint, timestampMs };
    this.listeners.forEach(fn => fn(e));
  }
  private drop(side: Side, now: number) {
    const s = this.slots.get(side);
    if (s && s.state.gesture !== 'none') this.emit('cancel', s.state, now);
    this.slots.delete(side);
  }
  reset(now = this.last) { SIDES.forEach(side => this.drop(side, now)); }
  update(hands: Hand[], now: number, aspect: number) {
    if (now - this.last > C.maxGapMs) this.reset(now);
    this.last = now;
    for (const side of SIDES) {
      const hand = hands.find(h => h.side === side);
      if (!hand) { this.drop(side, now); continue; }
      if (hand.stale) { // frozen: a gap never counts towards confirmation
        const held = this.slots.get(side);
        if (held) held.frames = 0;
        continue;
      }
      const l = hand.landmarks;
      const at = (...ids: number[]): Point => cameraToView(
        ids.reduce((s, i) => s + l[i].x, 0) / ids.length,
        ids.reduce((s, i) => s + l[i].y, 0) / ids.length);
      const size = Math.hypot((l[0].x - l[9].x) * aspect, l[0].y - l[9].y, (l[0].z - l[9].z) * aspect);
      const slot = this.slots.get(side) ?? { since: now, frames: 0, started: {},
        state: { side, gesture: 'none', candidate: 'none', confidence: 0 } as HandState };
      this.slots.set(side, slot);
      const s = slot.state;
      const raw = classify(l, aspect, s.gesture === 'pinch');
      const next = raw.confidence >= C.minConfidence ? raw.gesture : 'none';
      Object.assign(s, { size, pinchPoint: at(4, 8), pointer: at(8), palm: at(0, 5, 9, 13, 17), confidence: raw.confidence });
      if (next !== s.candidate || slot.frames === 0) { s.candidate = next; slot.since = now; slot.frames = 0; }
      slot.frames++;
      if (next === s.gesture || slot.frames < C.confirmFrames || now - slot.since < C.confirmMs) continue;
      if (s.gesture !== 'none') {
        this.emit('end', s, now);
        if (s.gesture === 'pinch') this.emit('release', s, now);
        s.gesture = 'none';
      }
      if (next !== 'none' && now - (slot.started[next] ?? -Infinity) >= C.cooldownMs) {
        s.gesture = next; slot.started[next] = now; this.emit('start', s, now);
      }
    }
  }
}
