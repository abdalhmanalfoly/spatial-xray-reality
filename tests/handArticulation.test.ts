import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LIMITS, HandArticulator, constrain, palmFrame } from '../src/anatomy/handConstraints';
import { syntheticHand, type HandPose } from '../src/validation/synthetic';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const ASPECT = 16 / 9;
const rad = THREE.MathUtils.degToRad;

function world(pose: HandPose, noise = 0, side: 'Left' | 'Right' = 'Right') {
  return syntheticHand({ pose, noise, side }, ASPECT)!.world!.map(p => V(p.x, p.y, p.z));
}

describe('hand joint constraints (synthetic landmarks)', () => {
  it.each(['open', 'fist', 'pinch', 'spread', 'rotated'] as const)(
    'preserves every segment length for %s', pose => {
      const src = world(pose), out = constrain(src);
      for (let i = 0; i < 21; i++) {
        if (i === 0 || i === 1 || i === 5 || i === 9 || i === 13 || i === 17) continue;
        const parent = i === 4 ? 3 : i === 8 ? 7 : i === 12 ? 11 : i === 16 ? 15 : i === 20 ? 19 : i - 1;
        expect(out[i].distanceTo(out[parent])).toBeCloseTo(src[i].distanceTo(src[parent]), 5);
      }
    });

  it.each(['open', 'fist', 'pinch', 'spread', 'rotated'] as const)(
    'never hyperextends MCP, PIP or DIP joints for %s', pose => {
      const src = world(pose), out = constrain(src);
      const frame = palmFrame(out);
      for (const m of [5, 9, 13, 17]) {
        // MCP flexion is measured in the palm-normal direction from the baseline knuckle ray.
        const base = out[m].clone().sub(out[0]).normalize();
        const d1 = out[m + 1].clone().sub(out[m]).normalize();
        const axis = base.clone().cross(frame.palmar);
        if (axis.lengthSq() > 1e-8) {
          axis.normalize();
          const flex = Math.atan2(frame.palmar.dot(d1), base.dot(d1));
          expect(flex).toBeGreaterThanOrEqual(rad(LIMITS.mcpFlex[0]) - 1e-3);
          expect(flex).toBeLessThanOrEqual(rad(LIMITS.mcpFlex[1]) + 1e-3);
        }
        for (const j of [m + 1, m + 2]) {
          const a = out[j].clone().sub(out[j - 1]).normalize();
          const b = out[j + 1].clone().sub(out[j]).normalize();
          const bend = Math.atan2(frame.palmar.dot(b), a.dot(b));
          expect(bend).toBeGreaterThanOrEqual(rad(LIMITS.pipFlex[0]) - 1e-3);
          expect(bend).toBeLessThanOrEqual(rad(LIMITS.pipFlex[1]) + 1e-3);
        }
      }
    });

  it('rejects impossible thumb inversions and keeps opposition within anatomical limits', () => {
    const src = world('open');
    // Corrupt the thumb chain with a backward fold.
    src[2].set(-.12, .02, .2); src[3].set(-.2, -.06, .3); src[4].set(-.28, -.12, .4);
    const out = constrain(src);
    const frame = palmFrame(out);
    // CMC combines opposition and flexion about two axes; MCP and IP are single hinges.
    for (const [j, k, limits] of [[1, 2, [-25, 135]], [2, 3, LIMITS.thumb.mcp], [3, 4, LIMITS.thumb.ip]] as const) {
      expect(out[k].distanceTo(out[j])).toBeCloseTo(src[k].distanceTo(src[j]), 5);
      const a = out[j].clone().sub(out[j - 1]).normalize(), b = out[k].clone().sub(out[j]).normalize();
      const bend = Math.atan2(frame.palmar.dot(b), a.dot(b));
      expect(bend).toBeGreaterThanOrEqual(rad(limits[0]) - 1e-3);
      expect(bend).toBeLessThanOrEqual(rad(limits[1]) + 1e-3);
    }
    expect(out[4].z).toBeGreaterThan(src[4].z); // impossible dorsal inversion corrected
  });

  it('caps MCP finger spreading', () => {
    const src = world('open');
    src[18].x += 1.5; src[19].x += 1.7; src[20].x += 2.0; // impossible splay
    const out = constrain(src);
    const frame = palmFrame(out);
    const base = out[17].clone().sub(out[0]).normalize();
    const d1 = out[18].clone().sub(out[17]).normalize();
    const splay = Math.abs(Math.asin(THREE.MathUtils.clamp(frame.palmar.dot(base.clone().cross(d1)), -1, 1)));
    expect(splay).toBeLessThanOrEqual(rad(LIMITS.mcpSpread[17]) + 1e-3);
  });
});

describe('wrist and carpal articulation', () => {
  it('bends carpals smoothly across a partial elbow bend without snapping', () => {
    const a = new HandArticulator();
    const pts = world('open');
    const wrist = pts[0];
    let t = 0, prev = 0, maxStep = 0;
    for (let i = 0; i < 30; i++) {
      t += 33;
      const elbow = wrist.clone().add(V(0, .25 - i * .005, -.05 + i * .008));
      const pose = a.update(pts, elbow, t, 33);
      maxStep = Math.max(maxStep, Math.abs(pose.wrist.flex - prev));
      prev = pose.wrist.flex;
      expect(pose.wrist.hasElbow).toBe(true);
      expect(pose.wrist.bend.elements.every(Number.isFinite)).toBe(true);
    }
    expect(maxStep).toBeLessThan(rad(LIMITS.wrist.maxStepDeg) + 1e-4);
    expect(Math.abs(prev)).toBeGreaterThan(0.05);
  });

  it('holds the wrist pose on tracking loss and eases on recovery', () => {
    const a = new HandArticulator();
    const pts = world('open');
    const elbow = pts[0].clone().add(V(0, .25, -.1));
    let t = 0;
    for (let i = 0; i < 10; i++) a.update(pts, elbow, t += 33, 33);
    const before = a.update(pts, elbow, t += 33, 33).wrist.flex;
    const lost = a.update(pts, undefined, t += 33, 33).wrist.flex;
    expect(Math.abs(lost - before)).toBeLessThan(0.08); // no snap
    // recovery with a large elbow jump is rate-limited
    const jump = a.update(pts, pts[0].clone().add(V(0, -.25, .2)), t += 33, 33).wrist.flex;
    expect(Math.abs(jump - lost)).toBeLessThanOrEqual(rad(LIMITS.maxJointStepDeg) + 1e-4);
    for (let i = 0; i < 40; i++) a.update(pts, pts[0].clone().add(V(0, -.25, .2)), t += 33, 33);
    const settled = a.update(pts, pts[0].clone().add(V(0, -.25, .2)), t += 33, 33).wrist.flex;
    expect(settled).not.toBeCloseTo(before, 1); // followed the recovered pose
  });

  it('smooths noisy joints without sudden inversions', () => {
    const a = new HandArticulator();
    let t = 0, maxJump = 0, prevFlex = 0;
    for (let i = 0; i < 30; i++) {
      const p = world('open', 0.015);
      const elbow = p[0].clone().add(V(0, .25, -.05 + 0.03 * Math.sin(i)));
      const r = a.update(p, elbow, t += 33, 33);
      maxJump = Math.max(maxJump, Math.abs(r.wrist.flex - prevFlex));
      prevFlex = r.wrist.flex;
      for (let j = 1; j < 21; j++) expect(r.points[j].distanceTo(r.points[j - 1])).toBeGreaterThan(1e-4);
    }
    expect(maxJump).toBeLessThan(rad(LIMITS.maxJointStepDeg) + 1e-4);
  });
});
