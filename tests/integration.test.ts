import { describe, expect, it } from 'vitest';
import { HandStabilizer, type Hand } from '../src/core/hands';
import { PerfMonitor } from '../src/core/perf';
import { GestureController, type HandState } from '../src/gestures/GestureController';
import { WindowController } from '../src/spatial/WindowController';

/** Synthetic open or pinching hand at camera position x. */
function hand(pinch: boolean, x: number): Hand {
  const l = Array.from({ length: 21 }, () => ({ x, y: 0.7, z: 0, visibility: 1 }));
  const set = (i: number, dx: number, y: number) => Object.assign(l[i], { x: x + dx, y });
  [5, 9, 13, 17].forEach((m, f) => [0.55, 0.47, 0.41, 0.35].forEach((y, j) => set(m + j, -0.06 + f * 0.04, y)));
  set(4, pinch ? -0.06 : -0.16, pinch ? 0.36 : 0.52);
  return { side: 'Right', score: 0.9, stale: false, landmarks: l };
}
describe('hand frames to window (synthetic)', () => {
  it('opens, grabs, drags and releases through the real pipeline', () => {
    const s = new HandStabilizer(), g = new GestureController(), w = new WindowController();
    let t = 1000;
    const run = (pinch: boolean, x: number, frames: number) => { for (let i = 0; i < frames; i++) {
      g.update(s.apply([hand(pinch, x)], t += 33), t, 1); w.update(g.hands, t, 1); } };
    run(false, 0.53, 40); expect(w.state.mode).toBe('idle');
    run(true, 0.53, 10); expect(w.state.mode).toBe('dragging');
    run(true, 0.35, 20); expect(w.state.x).toBeGreaterThan(0.3); // mirrored
    run(false, 0.35, 10); expect(w.state.mode).toBe('idle');
  });
  it('does not regrab with a held pinch after a button reset', () => {
    const w = new WindowController(), h = { side: 'Right', gesture: 'pinch', candidate: 'pinch', size: 0.2,
      pinchPoint: { x: 0.5, y: 0.5 } } as HandState;
    w.setOpen(true); w.update([h], 33, 1); w.setOpen(true); w.update([h], 66, 1);
    expect(w.state.mode).toBe('idle');
  });
  it('counts dropped frames', () => {
    const p = new PerfMonitor(); p.sample(0); p.frame(1, 10, 12); p.frame(4, 20, 22);
    expect(p.sample(1000)).toMatchObject({ fps: 2, inference: 15, processing: 17, dropped: 2 });
  });
});
