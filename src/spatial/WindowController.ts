import type { Side } from '../core/hands';
import type { HandState, Point } from '../gestures/GestureController';
import { clamp, depthFromSize, planeSize, viewToWorld, worldToView } from './mapping';
export const HOLD = { open: 700, fist: 1000 };
export type Mode = 'closed' | 'idle' | 'dragging' | 'resizing';
export interface WindowState { mode: Mode; x: number; y: number; z: number; w: number; h: number }
const START: WindowState = { mode: 'closed', x: 0, y: 0, z: 0, w: 2.4, h: 1.5 };
export class WindowController {
  state: WindowState = { ...START };
  private grab: { side: Side; off: Point; z: number; size: number } | null = null;
  private pair: { side: Side; dx: number; dy: number; w: number; h: number } | null = null;
  private pinching = new Set<Side>();
  private held: { g: 'open' | 'fist'; since: number } | null = null;
  reset() { this.state = { ...START }; this.grab = this.pair = this.held = null; this.pinching = new Set(); }
  /** On-screen controls: open (or reset to the centre) and close. */
  setOpen(open: boolean) {
    const held = this.pinching; // a pinch already held must not count as a new grab
    this.pinching = new Set(); this.reset(); this.pinching = held;
    if (open) this.state.mode = 'idle';
  }
  /** Slider resize, in world units, with the same limits as pinch resize. */
  resize(w: number, h: number) { this.state.w = clamp(w, 1, 4); this.state.h = clamp(h, 0.7, 3); }
  private hit(p: Point, aspect: number) {
    const s = this.state, q = viewToWorld(p.x, p.y, s.z, aspect);
    return Math.abs(q.x - s.x) <= s.w / 2 + 0.15 && Math.abs(q.y - s.y) <= s.h / 2 + 0.15;
  }
  private holdGrab(h: HandState, aspect: number) {
    const s = this.state, c = worldToView(s.x, s.y, s.z, aspect);
    this.grab = { side: h.side, off: { x: c.x - h.pinchPoint.x, y: c.y - h.pinchPoint.y }, z: s.z, size: h.size };
    s.mode = 'dragging';
  }
  update(hands: HandState[], now: number, aspect: number) {
    const s = this.state;
    const pinch = hands.filter(h => h.gesture === 'pinch');
    const fresh = pinch.filter(h => !this.pinching.has(h.side));
    this.pinching = new Set(pinch.map(h => h.side));

    const g = s.mode === 'closed' ? 'open' : s.mode === 'idle' ? 'fist' : null;
    if (g && hands.some(h => h.gesture === g && h.candidate === g)) {
      if (this.held?.g !== g) this.held = { g, since: now };
      if (now - this.held.since >= HOLD[g]) {
        this.state = { ...START, mode: g === 'open' ? 'idle' : 'closed' };
        this.held = null;
        return;
      }
    } else this.held = null;
    if (s.mode === 'closed') return;

    let owner = pinch.find(h => h.side === this.grab?.side);
    if (this.grab && !owner) { this.grab = this.pair = null; s.mode = 'idle'; } // release or lost hand
    if (!this.grab) {
      owner = fresh.find(h => this.hit(h.pinchPoint, aspect));
      if (owner) this.holdGrab(owner, aspect);
      return;
    }
    const other = pinch.find(h => h !== owner);
    if (other) {
      const plane = planeSize(s.z, aspect);
      const dx = Math.abs(other.pinchPoint.x - owner!.pinchPoint.x) * plane.w;
      const dy = Math.abs(other.pinchPoint.y - owner!.pinchPoint.y) * plane.h;
      if (this.pair?.side !== other.side) this.pair = { side: other.side, dx, dy, w: s.w, h: s.h };
      s.mode = 'resizing';
      // freeze while either pinch is opening
      if (owner!.candidate === 'pinch' && other.candidate === 'pinch') {
        s.w = clamp(this.pair.w + dx - this.pair.dx, 1, 4);
        s.h = clamp(this.pair.h + dy - this.pair.dy, 0.7, 3);
      }
    } else if (this.pair) {
      this.pair = null; this.holdGrab(owner!, aspect); // re-anchor so nothing jumps
    } else if (owner!.candidate === 'pinch') { // fingers opening: do not follow them
      const z = depthFromSize(this.grab.z, this.grab.size, owner!.size);
      const v = { x: clamp(owner!.pinchPoint.x + this.grab.off.x, 0, 1), y: clamp(owner!.pinchPoint.y + this.grab.off.y, 0, 1) };
      Object.assign(s, viewToWorld(v.x, v.y, z, aspect));
    }
  }
}
