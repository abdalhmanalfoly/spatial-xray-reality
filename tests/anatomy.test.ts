// @ts-nocheck -- runs under vitest (Node); the app tsconfig has no Node types
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { classify, fitHand, split } from '../src/anatomy/bones';

const file = readFileSync('public/models/arm.glb'), n = file.readUInt32LE(12);
const gltf = JSON.parse(file.subarray(20, 20 + n).toString()), bin = new Uint8Array(file.subarray(28 + n)).buffer;
const read = (i: number) => {
  const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView], at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const T = ({ 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array } as any)[a.componentType];
  return new THREE.BufferAttribute(new T(bin, at, a.count * (a.type === 'VEC3' ? 3 : 1)), a.type === 'VEC3' ? 3 : 1);
};
const bones = classify(gltf.nodes.flatMap((node: any) => {
  const p = gltf.meshes[node.mesh].primitives[0], g = new THREE.BufferGeometry();
  g.setAttribute('position', read(p.attributes.POSITION)); g.setIndex(read(p.indices));
  return split(g, new THREE.Vector3(...node.translation as [number, number, number]));
}));
// open hand, fingers up
const pts = [[0, 0], [-.4, .3], [-.6, .55], [-.75, .8], [-.85, 1], ...[-.3, 0, .25, .5].flatMap(x => [1, 1.4, 1.65, 1.85].map(y => [x, y]))]
  .map(([x, y]) => new THREE.Vector3(x, y, 0));

it('finds 29 distinct bones in the supplied asset', () => {
  expect(new Set(bones.map(b => b.piece)).size).toBe(29);
});
it.each([false, true])('puts fingertips on their landmarks (mirror %s)', mirror => {
  const p = mirror ? pts.map(v => new THREE.Vector3(-v.x, v.y, v.z)) : pts;
  const out = fitHand(bones, p, mirror);
  bones.forEach((b, i) => {
    expect(out[i].elements.every(Number.isFinite)).toBe(true);
    if (!b.name.endsWith('distal')) return;
    const start = b.a.clone().applyMatrix4(out[i]);
    expect(start.distanceTo(p[b.from])).toBeLessThan(1e-5);
    expect(b.b.clone().applyMatrix4(out[i]).distanceTo(p[b.to])).toBeLessThan(.25);
  });
});

import { ANCHORS, constrain, fitSkull, jawAngle, splitJaw } from '../src/anatomy/bones';
import { SCAN, reveal, scanVolume } from '../src/anatomy/volume';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

it('keeps finger lengths and refuses backward bends', () => {
  const bad = pts.map(p => p.clone()); bad[7].set(bad[6].x, bad[6].y + .1, .2);
  const out = constrain(bad);
  expect(out[7].distanceTo(out[6])).toBeCloseTo(bad[7].distanceTo(bad[6]));
  const a = out[6].clone().sub(out[5]), b = out[7].clone().sub(out[6]);
  expect(a.angleTo(b)).toBeLessThanOrEqual(THREE.MathUtils.degToRad(111));
});
it('recovers a turned, scaled, moved head', () => {
  const truth = new THREE.Matrix4().compose(V(1, 2, -1), new THREE.Quaternion().setFromEuler(new THREE.Euler(.3, .7, -.4)), V(2.5, 2.5, 2.5));
  const got = fitSkull(i => { const a = ANCHORS.find(x => x[0] === i)!; return V(a[1], a[2], a[3]).applyMatrix4(truth); });
  got.elements.forEach((x, i) => expect(x).toBeCloseTo(truth.elements[i], 4));
});
it('opens the jaw only when the lips part', () => {
  expect(jawAngle(0, 1)).toBe(0);
  expect(jawAngle(.2, 1)).toBeGreaterThan(.2);
});
it('masks by width, height, depth, rotation and sweep', () => {
  const at = (s: object, p: THREE.Vector3, phase = .5, band = 1) => reveal(p, scanVolume({ ...SCAN, ...s }, new THREE.Matrix4(), 2, 2, phase), band, .2);
  expect(at({}, V())).toBe(1);
  expect(at({ w: .2 }, V(.5))).toBe(0);
  expect(at({ h: .2 }, V(0, .5))).toBe(0);
  expect(at({ d: .2 }, V(0, 0, .5))).toBe(0);
  expect(at({ w: .2, roll: 90 }, V(0, .15))).toBe(1);
  expect(at({}, V(0, -.9), 0, .2)).toBeGreaterThan(.5);
  expect(at({}, V(0, .9), 0, .2)).toBe(0);
  expect(at({ direction: 90 }, V(-.9), 0, .2)).toBeGreaterThan(.5);
});
