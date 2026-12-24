import * as THREE from 'three';
/** x,y: offset in window half-sizes; z: world units; w,h: fraction of window; d: world units; angles in degrees. */
export const SCAN = { x: 0, y: 0, z: 0, w: 1, h: 1, d: 1.5, yaw: 0, pitch: 0, roll: 0, direction: 0, speed: 0.4, band: 0.3, trail: 0.5 };
export type Scan = typeof SCAN;
export const RANGES: [keyof Scan, string, number, number, number][] = [
  ['x', 'Position X', -1, 1, .05], ['y', 'Position Y', -1, 1, .05], ['z', 'Position Z', -1.5, 1.5, .05],
  ['w', 'Scan width', .1, 1.5, .05], ['h', 'Scan height', .1, 1.5, .05], ['d', 'Scan depth', .05, 3, .05],
  ['yaw', 'Yaw', -90, 90, 5], ['pitch', 'Pitch', -90, 90, 5], ['roll', 'Roll', -180, 180, 5],
  ['direction', 'Sweep direction', 0, 360, 15], ['speed', 'Sweep speed', 0, 2, .05],
  ['band', 'Slice thickness (max = all)', .05, 1, .05], ['trail', 'Fade trail', 0, 1.5, .05],
];
/** Fills the shader uniforms for this frame. phase is 0..1. */
export function scanVolume(s: Scan, panel: THREE.Matrix4, w: number, h: number, phase: number) {
  const r = THREE.MathUtils.degToRad;
  const matrix = panel.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(s.x * w / 2, s.y * h / 2, s.z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(r(s.pitch), r(s.yaw), r(s.roll))), new THREE.Vector3(1, 1, 1)));
  const half = new THREE.Vector3(s.w * w / 2, s.h * h / 2, s.d / 2);
  const dir = new THREE.Vector2(Math.sin(r(s.direction)), Math.cos(r(s.direction)));
  return { matrix, inverse: matrix.clone().invert(), half, dir,
    extent: Math.abs(dir.x) * half.x + Math.abs(dir.y) * half.y, at: phase * 2 - 1 };
}
const step = (a: number, b: number, x: number) => { const t = THREE.MathUtils.clamp((x - a) / (b - a || 1e-6), 0, 1); return t * t * (3 - 2 * t); };
/** CPU twin of the shader mask, used by the tests. */
export function reveal(point: THREE.Vector3, v: ReturnType<typeof scanVolume>, band: number, trail: number) {
  const p = point.clone().applyMatrix4(v.inverse);
  const box = (['x', 'y', 'z'] as const).reduce((m, k) => m * (1 - step(v.half[k] - .04, v.half[k], Math.abs(p[k]))), 1);
  if (band >= .999) return box;
  const off = (p.x * v.dir.x + p.y * v.dir.y) / v.extent - v.at;
  return box * (1 - step(band * .7, off > 0 ? band : band + trail, Math.abs(off)));
}
