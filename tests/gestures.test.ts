import { describe, expect, it } from 'vitest';
import { HandStabilizer, type Hand, type Side } from '../src/core/hands';
import { classify } from '../src/gestures/classify';
import { GestureController } from '../src/gestures/GestureController';
import { toHands } from '../src/tracking/MediaPipeHandTracker';

type Pose = 'open' | 'fist' | 'point' | 'pinch';
/** Synthetic hand geometry, not recorded from a real hand. */
function shape(pose: Pose, noise = 0) {
  const l = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8, z: 0, visibility: 1 }));
  const set = (i: number, x: number, y: number) =>
    Object.assign(l[i], { x: x + noise * Math.sin(i * 7), y: y + noise * Math.cos(i * 5) });
  set(0, 0.5, 0.8);
  [5, 9, 13, 17].forEach((mcp, f) => {
    const x = 0.44 + f * 0.04;
    const up = pose === 'open' || (f === 0 && pose !== 'fist');
    set(mcp, x, 0.65); set(mcp + 1, x, 0.57);
    set(mcp + 2, x, up ? 0.51 : 0.63); set(mcp + 3, x, up ? 0.45 : 0.69);
  });
  set(4, ...(pose === 'open' ? [0.34, 0.62] : pose === 'pinch' ? [0.44, 0.46] : [0.48, 0.67]) as [number, number]);
  return l;
}
const hand = (pose: Pose, side: Side = 'Right', noise = 0): Hand =>
  ({ side, score: 0.9, stale: false, landmarks: shape(pose, noise) });
function rig() {
  const c = new GestureController(), log: string[] = [];
  c.subscribe(e => log.push(`${e.side} ${e.gesture} ${e.type}`));
  let t = 1000;
  const run = (hands: Hand[], frames = 5) => { for (let i = 0; i < frames; i++) c.update(hands, t += 33, 1); };
  return { c, log, run };
}
describe('classification', () => {
  it.each(['open', 'fist', 'point', 'pinch'] as const)('detects %s', p =>
    expect(classify(shape(p), 1).gesture).toBe(p));
  it.each(['open', 'fist', 'point', 'pinch'] as const)('tolerates small noise for %s', p =>
    expect(classify(shape(p, 0.004), 1).gesture).toBe(p));
});
describe('controller', () => {
  it('ignores a single-frame gesture', () => {
    const r = rig(); r.run([hand('open')], 1); r.run([hand('point')], 1); r.run([hand('open')], 1);
    expect(r.log).toEqual([]);
  });
  it('starts once while held, then releases a pinch', () => {
    const r = rig(); r.run([hand('pinch')], 30); r.run([hand('open')], 30);
    expect(r.log).toEqual(['Right pinch start', 'Right pinch end', 'Right pinch release', 'Right open start']);
  });
  it('keeps a pinch through a one-frame glitch', () => {
    const r = rig(); r.run([hand('pinch')]); r.run([hand('open')], 1); r.run([hand('pinch')]);
    expect(r.log).toEqual(['Right pinch start']);
  });
  it('delays a repeat until the cooldown ends', () => {
    const r = rig(); r.run([hand('pinch')], 5); r.run([hand('open')], 5); r.run([hand('pinch')], 5);
    const starts = () => r.log.filter(e => e === 'Right pinch start').length;
    expect(starts()).toBe(1);
    r.run([hand('pinch')], 6);
    expect(starts()).toBe(2);
  });
  it('cancels, never releases, when tracking is lost', () => {
    const r = rig(); r.run([hand('pinch')]); r.run([], 1);
    expect(r.log).toEqual(['Right pinch start', 'Right pinch cancel']);
  });
  it('tracks two hands independently', () => {
    const r = rig(); r.run([hand('fist', 'Left'), hand('point')]);
    expect(r.c.hands.map(h => `${h.side} ${h.gesture}`)).toEqual(['Left fist', 'Right point']);
  });
});
describe('hand tracking', () => {
  it('holds a lost hand briefly, then drops it', () => {
    const s = new HandStabilizer(); s.apply([hand('open')], 1000);
    expect(s.apply([], 1100)[0].stale).toBe(true);
    expect(s.apply([], 1300)).toEqual([]);
  });
  it('swaps handedness and separates duplicate labels', () => {
    const label = [{ categoryName: 'Left', score: 0.9 }];
    expect(toHands([shape('open'), shape('open')], [label, label]).map(h => h.side)).toEqual(['Right', 'Left']);
  });
});
