import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ANCHORS, fitSkull, jawAngle, jawMatrix } from '../src/anatomy/bones';
import { faceToWorld } from '../src/anatomy/faceTracking';
import { headTransform, syntheticFace } from '../src/validation/synthetic';

const ASPECT = 16 / 9;
const HEAD_CENTER_Y = 0.25, EYE_Z = 0.16;
const model = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const centered = (x: number, y: number, z: number) => new THREE.Vector3(x, y - HEAD_CENTER_Y, z - EYE_Z);

describe('skull calibration against independent synthetic head poses', () => {
  it.each([
    { name: 'neutral', o: {} },
    { name: 'yaw 25', o: { yaw: 25 } },
    { name: 'pitch -15', o: { pitch: -15 } },
    { name: 'roll 18', o: { roll: 18 } },
    { name: 'combined rotation', o: { yaw: -20, pitch: 12, roll: -10 } },
    { name: 'closer distance', o: { distance: -0.6, scale: 1.2 } },
    { name: 'farther distance', o: { distance: 0.8, scale: 0.8 } },
  ])('aligns eye sockets, cheeks and forehead: $name', ({ o }) => {
    const face = syntheticFace(o, ASPECT)!;
    const world = faceToWorld(face, 0, ASPECT);
    const fit = fitSkull(i => world[i]);
    // Absolute camera distance is not observable from normalized landmarks; check rotation and scale.
    const truth = headTransform({ ...o, distance: 0 });
    let maxErr = 0;
    for (const [, x, y, z] of ANCHORS) {
      const got = model(x, y, z).applyMatrix4(fit);
      const want = centered(x, y, z).applyMatrix4(truth);
      maxErr = Math.max(maxErr, got.distanceTo(want));
    }
    expect(maxErr).toBeLessThan(0.06);
    // Fitted position must not depend on unobservable absolute camera distance.
    const near = fitSkull(i => faceToWorld(syntheticFace({ ...o, distance: -0.5 }, ASPECT)!, 0, ASPECT)[i]);
    expect(new THREE.Vector3().setFromMatrixPosition(near).distanceTo(new THREE.Vector3().setFromMatrixPosition(fit))).toBeLessThan(1e-6);
  });
  it('recovers a jittered pose within tolerance', () => {
    const o = { yaw: 15, pitch: -8, noise: 0.002 };
    const world = faceToWorld(syntheticFace(o, ASPECT)!, 0, ASPECT);
    const fit = fitSkull(i => world[i]);
    const want = centered(.092, .275, .135).applyMatrix4(headTransform(o));
    expect(model(.092, .275, .135).applyMatrix4(fit).distanceTo(want)).toBeLessThan(0.08);
  });
  it('opens the mandible hinge without changing the cranium transform', () => {
    const closed = faceToWorld(syntheticFace({ jaw: 0 }, ASPECT)!, 0, ASPECT);
    const open = faceToWorld(syntheticFace({ jaw: 0.3 }, ASPECT)!, 0, ASPECT);
    expect(jawAngle(open[13].distanceTo(open[14]), open[10].distanceTo(open[152]))).toBeGreaterThan(0.15);
    const fitClosed = fitSkull(i => closed[i]);
    const fitOpen = fitSkull(i => open[i]);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++)
      expect(fitOpen.elements[r * 4 + c]).toBeCloseTo(fitClosed.elements[r * 4 + c], 2);
    const chin = model(0, .02, .21);
    expect(chin.clone().applyMatrix4(jawMatrix(0.3)).y).toBeLessThan(chin.y);
  });
});
