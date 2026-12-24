import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { material, scanUniforms } from '../src/anatomy/xrayMaterial';
import { SCAN, reveal, scanVolume } from '../src/anatomy/volume';
import { fitSkull } from '../src/anatomy/bones';
import { faceToWorld } from '../src/anatomy/faceTracking';
import { syntheticFace } from '../src/validation/synthetic';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const ASPECT = 16 / 9;
const at = (s: Partial<typeof SCAN>, p: THREE.Vector3, phase = .5, band = 1, trail = .5, panel = new THREE.Matrix4()) =>
  reveal(p, scanVolume({ ...SCAN, ...s }, panel, 2, 2, phase), band, trail);

describe('scan volume and shader coordinate space', () => {
  it('shares the same scan uniforms across every bone material', () => {
    const a = material({ value: 1 }, { value: 0 });
    const b = material({ value: 1 }, { value: 0 });
    expect(a.uniforms.uInv).toBe(b.uniforms.uInv);
    expect(a.uniforms.uVol).toBe(b.uniforms.uVol);
    expect(a.uniforms.uBox).toBe(b.uniforms.uBox);
    expect(a.uniforms.uDir).toBe(b.uniforms.uDir);
    expect(a.uniforms.uInv).toBe(scanUniforms.uInv);
    expect(a.fragmentShader).toContain('precision highp float');
    expect(a.fragmentShader).not.toContain('uMap'); // no painted atlas blocks
    expect(a.blending).toBe(THREE.AdditiveBlending);
    expect(a.depthWrite).toBe(false);
    a.dispose(); b.dispose();
  });

  it('aligns the volume with a rotated/translated XR glass panel', () => {
    const panel = new THREE.Matrix4().compose(V(.5, -.2, .3),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(.1, .35, .2)), V(1, 1, 1));
    const v = scanVolume(SCAN, panel, 2.4, 1.5, .5);
    // The glass centre and every point inside the box must reveal; a point far outside must not.
    expect(reveal(V(.5, -.2, .3), v, 1, .5)).toBe(1);
    const inside = V(.2, .1, .2).applyMatrix4(panel);
    expect(reveal(inside, v, 1, .5)).toBeGreaterThan(.9);
    const outside = V(2.5, 0, 0).applyMatrix4(panel);
    expect(reveal(outside, v, 1, .5)).toBe(0);
  });

  it('treats position, width, height and depth predictably', () => {
    expect(at({ x: .5 }, V(.5))).toBe(1);
    expect(at({ x: .5 }, V(-.5))).toBe(0);
    expect(at({ y: -.5 }, V(0, -.5))).toBe(1);
    expect(at({ z: 1 }, V(0, 0, 1))).toBe(1);
    expect(at({ z: 1 }, V(0, 0, 0))).toBe(0);
    expect(at({ w: .1, h: 1 }, V(.5))).toBe(0);
    expect(at({ w: 1, h: .1 }, V(0, .5))).toBe(0);
  });

  it('applies sweep direction, slice thickness and trailing reveal consistently', () => {
    expect(at({ direction: 0 }, V(0, -.9), .1, .2)).toBeGreaterThan(.5); // top-to-bottom
    expect(at({ direction: 90 }, V(-.9, 0), .1, .2)).toBeGreaterThan(.5); // left-to-right
    expect(at({ direction: 180 }, V(0, .9), .1, .2)).toBeGreaterThan(.5);
    expect(at({ direction: 270 }, V(.9, 0), .1, .2)).toBeGreaterThan(.5);
    // Ahead of the sweep is hidden; behind it fades with the trail.
    expect(at({}, V(0, .9), .1, .2, 0)).toBe(0);
    expect(at({}, V(0, -.9), .1, .2, 1.5)).toBeGreaterThan(.5);
    expect(at({}, V(0, .9), .1, .2, 1.5)).toBe(0);
    expect(at({}, V(0, .9), .9, .2, 1.5)).toBeGreaterThan(.5);
  });

  it('shows hand and skull in the same scan volume with identical rules', () => {
    const volume = { ...SCAN, band: 1, d: 2 };
    const v = scanVolume(volume, new THREE.Matrix4(), 2.4, 1.5, .5);
    const faceWorld = faceToWorld(syntheticFace({ scale: 2.5 }, ASPECT)!, 0, ASPECT);
    const skull = fitSkull(i => faceWorld[i]);
    const forehead = V(0, .385, .185).applyMatrix4(skull);
    const handPoint = V(-.4, -.1, 0);
    expect(reveal(forehead, v, volume.band, volume.trail)).toBe(1);
    expect(reveal(handPoint, v, volume.band, volume.trail)).toBe(1);
    const narrow = scanVolume({ ...volume, w: .1 }, new THREE.Matrix4(), 2.4, 1.5, .5);
    expect(reveal(forehead, narrow, 1, .5)).toBe(1);
    expect(reveal(handPoint, narrow, 1, .5)).toBe(0);
  });
});
