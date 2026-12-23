/** camera: 0..1, unmirrored. view: 0..1, mirrored (what the user sees). world: Three.js units, y up. */
export const CAM = { fov: 50, distance: 5 };
export const DEPTH = { gain: 2.5, deadZone: 0.08, min: -2, max: 1.5 };
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const cameraToView = (x: number, y: number) => ({ x: 1 - x, y });
/** Size of the visible plane at depth z. */
export function planeSize(z: number, aspect: number) {
  const h = 2 * Math.tan(CAM.fov * Math.PI / 360) * (CAM.distance - z);
  return { w: h * aspect, h };
}
export function viewToWorld(x: number, y: number, z: number, aspect: number) {
  const p = planeSize(z, aspect);
  return { x: (x - 0.5) * p.w, y: (0.5 - y) * p.h, z };
}
export function worldToView(x: number, y: number, z: number, aspect: number) {
  const p = planeSize(z, aspect);
  return { x: x / p.w + 0.5, y: 0.5 - y / p.h };
}
/** Relative depth from apparent hand size. A heuristic, not a distance measurement. */
export function depthFromSize(startZ: number, startSize: number, size: number) {
  const r = Math.log(size / startSize) || 0;
  const move = Math.sign(r) * Math.max(0, Math.abs(r) - DEPTH.deadZone);
  return clamp(startZ + DEPTH.gain * move, DEPTH.min, DEPTH.max);
}
