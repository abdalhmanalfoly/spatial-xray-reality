import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AdaptiveHeadScale, ANCHOR_CENTROID, measureHead, rescaleSkullFit } from '../src/anatomy/headScale';
import { ANCHORS, fitSkull, jawMatrix } from '../src/anatomy/bones';
import { faceToWorld } from '../src/anatomy/faceTracking';
import { syntheticFace } from '../src/validation/synthetic';
import type { Landmark } from '../src/core/types';

const ASPECT = 16 / 9;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const bodyWithShoulders = (span: number): Landmark[] => {
  const out: Landmark[] = Array.from({ length: 33 }, () => ({ x: -1, y: -1, z: 0, visibility: 0 }));
  out[11] = { x: .5 - span / 2, y: .3, z: 0, visibility: 1 };
  out[12] = { x: .5 + span / 2, y: .3, z: 0, visibility: 1 };
  return out;
};

describe('adaptive skull scaling from measured head dimensions', () => {
  it.each([0.7, 1, 1.4, 2.5])('scales uniformly with head size (%.1fx) and preserves proportions', s => {
    const face = syntheticFace({ scale: s }, ASPECT)!;
    const world = faceToWorld(face, 0, ASPECT);
    const m = measureHead(world, face, bodyWithShoulders(.25));
    expect(m.valid).toBe(true);
    expect(m.estimatedScale).toBeCloseTo(s, 2);
    // All independent facial ratios must agree: no independent axis stretching.
    expect(Math.max(...m.ratios) - Math.min(...m.ratios)).toBeLessThan(.02);
    const fit = fitSkull(i => world[i]);
    expect(new THREE.Vector3().setFromMatrixScale(fit).x).toBeCloseTo(s, 2);
  });
  it('keeps the reference measurement rotation-invariant under head rotation', () => {
    const base = syntheticFace({ scale: 1.4 }, ASPECT)!;
    const baseM = measureHead(faceToWorld(base, 0, ASPECT), base, []);
    for (const o of [{ yaw: 30 }, { pitch: -15 }, { roll: 20 }, { yaw: -20, pitch: 12, roll: -10 }]) {
      const f = syntheticFace({ scale: 1.4, ...o }, ASPECT)!;
      const m = measureHead(faceToWorld(f, 0, ASPECT), f, []);
      expect(Math.abs(m.estimatedScale - baseM.estimatedScale) / baseM.estimatedScale).toBeLessThan(.08);
      expect(Math.abs(m.eyeSpanWorld - baseM.eyeSpanWorld) / baseM.eyeSpanWorld).toBeLessThan(.08);
    }
  });
  it('distinguishes camera distance from actual head size via the head-to-shoulder ratio', () => {
    const smaller = new AdaptiveHeadScale();
    const larger = new AdaptiveHeadScale();
    // Step 1: same apparent head size, same shoulders -> initialise.
    const f0 = syntheticFace({ scale: 2 }, ASPECT)!;
    const w0 = faceToWorld(f0, 0, ASPECT);
    const m0 = measureHead(w0, f0, bodyWithShoulders(.25));
    smaller.update(m0, 2, 1 / 60);
    larger.update(m0, 2, 1 / 60);
    // Step 2: camera distance changes -> face and shoulders co-scale, headRatio stays constant.
    const f1 = syntheticFace({ scale: 2.4 }, ASPECT)!;
    const distanceM = measureHead(faceToWorld(f1, 0, ASPECT), f1, bodyWithShoulders(.3));
    const f0b = syntheticFace({ scale: 2 }, ASPECT)!;
    const baseM = measureHead(faceToWorld(f0b, 0, ASPECT), f0b, bodyWithShoulders(.25));
    expect(Math.abs(distanceM.headRatio - baseM.headRatio) / baseM.headRatio).toBeLessThan(.02);
    const distanceState = smaller.update(distanceM, 2.4, 1 / 60);
    expect(distanceState.cause).toBe('distance');
    // Step 3: genuine head-size change -> headRatio changes with steady shoulders.
    const f2 = syntheticFace({ scale: 2.4 }, ASPECT)!;
    const sizeM = measureHead(faceToWorld(f2, 0, ASPECT), f2, bodyWithShoulders(.25));
    expect(Math.abs(sizeM.headRatio - distanceM.headRatio) / distanceM.headRatio).toBeGreaterThan(.1);
    const sizeState = larger.update(sizeM, 2.4, 1 / 60);
    expect(sizeState.cause).toBe('size');
    // Distance motion is followed faster than a genuine head-size change, both smoothly.
    expect(distanceState.scale - 2).toBeGreaterThan(sizeState.scale - 2);
    expect(sizeState.scale - 2).toBeLessThanOrEqual(.08 * 2);
  });
  it('rescales uniformly around the anchor centroid and keeps the mandible attached', () => {
    const face = syntheticFace({ scale: 2 }, ASPECT)!;
    const world = faceToWorld(face, 0, ASPECT);
    const fit = fitSkull(i => world[i]);
    const k = 1.25;
    const resized = rescaleSkullFit(fit, k);
    const s0 = new THREE.Vector3().setFromMatrixScale(fit), s1 = new THREE.Vector3().setFromMatrixScale(resized);
    expect(s1.x / s0.x).toBeCloseTo(k, 5);
    expect(s1.y / s0.y).toBeCloseTo(k, 5);
    expect(s1.z / s0.z).toBeCloseTo(k, 5);
    // Rotation and anchor centroid alignment remain unchanged.
    expect(ANCHOR_CENTROID.clone().applyMatrix4(resized).distanceTo(ANCHOR_CENTROID.clone().applyMatrix4(fit))).toBeLessThan(1e-5);
    for (const [, x, y, z] of ANCHORS) {
      const a = V(x, y, z).applyMatrix4(fit).sub(ANCHOR_CENTROID.clone().applyMatrix4(fit));
      const b = V(x, y, z).applyMatrix4(resized).sub(ANCHOR_CENTROID.clone().applyMatrix4(resized));
      expect(b.distanceTo(a.clone().multiplyScalar(k))).toBeLessThan(1e-5);
    }
    // Mandible + lower teeth share the same pose and hinge; articulation stays attached.
    const angle = .28;
    const jaw = jawMatrix(angle);
    const hinge = V(0, .205, -.02);
    const chin = V(0, .02, .21);
    expect(hinge.clone().applyMatrix4(jaw).distanceTo(hinge)).toBeLessThan(1e-5);
    const drawnClosed = chin.clone().applyMatrix4(resized);
    const drawnOpen = chin.clone().applyMatrix4(jaw).applyMatrix4(resized);
    expect(drawnOpen.y).toBeLessThan(drawnClosed.y); // jaw opens downward
    expect(resized.clone().multiply(jaw)).not.toEqual(resized);
  });
});
