import { describe, expect, it } from 'vitest';
import type { Side } from '../src/core/hands';
import type { Gesture } from '../src/gestures/classify';
import type { HandState } from '../src/gestures/GestureController';
import { depthFromSize, viewToWorld, worldToView } from '../src/spatial/mapping';
import { SpatialWindow } from '../src/spatial/SpatialWindow';
import { WindowController } from '../src/spatial/WindowController';

const hand = (gesture: Gesture, x = 0.5, y = 0.5, side: Side = 'Right', size = 0.2): HandState => ({
  side, gesture, candidate: gesture, confidence: 1, size,
  pinchPoint: { x, y }, pointer: { x, y }, palm: { x, y } });
function rig() {
  const c = new WindowController(); let t = 0;
  const run = (hands: HandState[], ms = 33) => c.update(hands, t += ms, 16 / 9);
  const open = () => { run([hand('open')]); run([hand('open')], 700); };
  return { c, run, open };
}
describe('mapping', () => {
  it('round-trips and keeps the centre at the origin', () => {
    const w = viewToWorld(0.8, 0.3, -1, 1.5), v = worldToView(w.x, w.y, -1, 1.5);
    expect([v.x, v.y]).toEqual([expect.closeTo(0.8), expect.closeTo(0.3)]);
    expect(viewToWorld(0.5, 0.5, 0, 1.5)).toEqual({ x: 0, y: 0, z: 0 });
  });
  it('limits depth and ignores small size changes', () => {
    expect(depthFromSize(0, 0.2, 0.21)).toBe(0);
    expect(depthFromSize(0, 0.2, 2)).toBe(1.5);
  });
});
describe('window', () => {
  it('opens only after a hold, once, and closes on a held fist', () => {
    const r = rig(); r.run([hand('open')]); expect(r.c.state.mode).toBe('closed');
    r.run([hand('open')], 700); const state = r.c.state;
    r.run([hand('open')], 2000); expect(r.c.state).toBe(state);
    r.run([hand('fist')]); r.run([hand('fist')], 1000); expect(r.c.state.mode).toBe('closed');
  });
  it('grabs without a jump, drags, and releases in place', () => {
    const r = rig(); r.open();
    r.run([hand('pinch', 0.55, 0.52)]); expect(r.c.state.x).toBe(0);
    r.run([hand('pinch', 0.7, 0.52)]); const { x } = r.c.state; expect(x).toBeGreaterThan(0);
    r.run([hand('none', 0.9, 0.9)]); expect(r.c.state).toMatchObject({ mode: 'idle', x });
  });
  it('ignores a pinch that starts outside and moves onto it', () => {
    const r = rig(); r.open(); r.run([hand('pinch', 0.02, 0.02)]); r.run([hand('pinch')]);
    expect(r.c.state.mode).toBe('idle');
  });
  it('keeps its position when tracking is lost mid-drag', () => {
    const r = rig(); r.open(); r.run([hand('pinch')]); r.run([hand('pinch', 0.3)]);
    const { x } = r.c.state; r.run([]);
    expect(r.c.state).toMatchObject({ mode: 'idle', x });
  });
  it('resizes with two pinches and does not jump afterwards', () => {
    const r = rig(); r.open(); r.run([hand('pinch', 0.45)]);
    const two = (x: number) => [hand('pinch', 0.45), hand('pinch', x, 0.5, 'Left')];
    r.run(two(0.55)); r.run(two(0.65));
    expect(r.c.state.w).toBeGreaterThan(2.4);
    r.run([hand('pinch', 0.45)]);
    expect(r.c.state).toMatchObject({ mode: 'dragging', x: 0 });
  });
  it('updates quickly (logic only, no GPU)', () => {
    const r = rig(); r.open(); const t0 = performance.now();
    for (let i = 0; i < 10000; i++) r.run([hand('pinch', 0.5 + (i % 9) / 100)]);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});
describe('panel object (no WebGL)', () => {
  it('appears, follows and disappears', () => {
    const p = new SpatialWindow(), s = { mode: 'idle' as const, x: 1, y: 0, z: 0, w: 2, h: 1 };
    p.update(s, 0.1); expect(p.group.visible).toBe(true); expect(p.group.position.x).toBe(1);
    for (let i = 0; i < 10; i++) p.update({ ...s, mode: 'closed' }, 0.1);
    expect(p.group.visible).toBe(false); p.dispose();
  });
});
