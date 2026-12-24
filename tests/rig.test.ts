import { expect, it } from 'vitest';
import { place } from '../src/xray/SkeletonRig';
it('keeps image alignment and takes depth from world landmarks', () => {
  const image = [{ x: 0.25, y: 0.5, z: 0, visibility: 1 }, { x: 0.75, y: 0.5, z: 0, visibility: 1 }];
  const world = [{ x: -0.2, y: 0, z: -0.1, visibility: 1 }, { x: 0.2, y: 0, z: 0.1, visibility: 1 }];
  const [a, b] = place(image, world, [[0, 1]], 0, 1);
  expect(a!.z).toBeGreaterThan(b!.z); // nearer the camera
  expect(a!.x / (5 - a!.z)).toBeCloseTo(-b!.x / (5 - b!.z)); // same screen offset
  expect(place(image, undefined, [[0, 1]], 0, 1)).toEqual([]);
});
import { WindowController } from '../src/spatial/WindowController';
it('clamps slider resize to the pinch limits', () => {
  const w = new WindowController(); w.setOpen(true); w.resize(9, 0);
  expect([w.state.w, w.state.h]).toEqual([4, 0.7]);
});
