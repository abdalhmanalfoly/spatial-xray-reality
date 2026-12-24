import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { jawMatrix } from '../src/anatomy/bones';
import { SKULL_ENLARGE, rescaleSkullFit } from '../src/anatomy/headScale';
import { material } from '../src/anatomy/xrayMaterial';

describe('V4.1 full skull scaling', () => {
  it('enlarges cranium and jaw by the same factor at any jaw angle', () => {
    const fit = new THREE.Matrix4(), big = rescaleSkullFit(fit, SKULL_ENLARGE);
    const a = new THREE.Vector3(0, .05, .2), b = new THREE.Vector3(0, .4, .18);
    for (const angle of [0, .3]) {
      const dist = (pose: THREE.Matrix4) => a.clone().applyMatrix4(pose.clone().multiply(jawMatrix(angle)))
        .distanceTo(b.clone().applyMatrix4(pose));
      expect(dist(big) / dist(fit)).toBeCloseTo(SKULL_ENLARGE);
    }
  });
  it('applies the upper look to the cranium material only', () => {
    expect(material({ value: 1 }, { value: 0 }, true).uniforms.uUpper.value).toBe(1);
    expect(material({ value: 1 }, { value: 0 }).uniforms.uUpper.value).toBe(0);
  });
});
