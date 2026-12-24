import * as THREE from 'three';
import { Smoother } from '../core/smoothing';
import type { Landmark } from '../core/types';
import { cameraToView, planeSize, viewToWorld } from '../spatial/mapping';
import type { FaceData } from '../xray/modes';

export type TrackStatus = 'unavailable' | 'unstable' | 'stable';
export interface TrackingFeedback { status: TrackStatus; detail: string }
export interface FaceQuality extends TrackingFeedback {
  inFrame: number; total: number; jitterRatio: number; eyeSpan: number; residual: number;
}
export interface FaceFrame { data: FaceData | null; world: THREE.Vector3[]; feedback: TrackingFeedback; stale: boolean }

const STABLE = [33, 263, 133, 362, 168, 10, 152];
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Face coordinate system: x,y come from the perspective plane at `z`, while z is scaled by the
 *  measured interocular span. This keeps head rotation and depth consistent as camera distance changes. */
export function faceToWorld(face: FaceData, z: number, aspect: number): THREE.Vector3[] {
  const f = face.points;
  if (f.length < 468) return [];
  const p = planeSize(z, aspect);
  const z0 = (f[33].z + f[263].z + f[133].z + f[362].z) / 4;
  // MediaPipe's z is in the same weak-perspective units as x (plane widths); the 0.7 gain
  // matches the tracker's depth calibration. This keeps head rotation rigid as distance changes.
  return f.map(q => {
    const v = cameraToView(q.x, q.y);
    const w = viewToWorld(v.x, v.y, z, aspect);
    return V(w.x, w.y, z - (q.z - z0) * p.w * 0.7);
  });
}

/** Measurable landmark quality: in-frame coverage, temporal jitter relative to eye span, and
 *  interocular size. No confidence percentages are invented. */
export function faceQuality(raw: FaceData | null, world: THREE.Vector3[], prev: THREE.Vector3[] | null,
  residual = 0, stale = false): FaceQuality {
  const f = raw?.points ?? [];
  if (!f.length || world.length < 468 || stale)
    return { status: 'unavailable', detail: 'face not tracked', inFrame: 0, total: f.length, jitterRatio: 0, eyeSpan: 0, residual: 0 };
  let inFrame = 0;
  for (const q of f) if (Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) &&
    q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1) inFrame++;
  const eyeSpan = world[33].distanceTo(world[263]);
  let jitter = 0, n = 0;
  if (prev && prev.length === world.length) for (const i of STABLE) jitter += world[i].distanceTo(prev[i]), n++;
  const jitterRatio = n ? jitter / n / Math.max(eyeSpan, 1e-4) : 0;
  const coverage = inFrame / Math.max(f.length, 1);
  const badFit = residual > 0.4 * eyeSpan;
  const status: TrackStatus = coverage >= 0.95 && eyeSpan > 0.05 && jitterRatio < 0.06 && !badFit
    ? 'stable' : coverage >= 0.78 && eyeSpan > 0.02 && jitterRatio < 0.18 && !badFit ? 'unstable' : 'unavailable';
  const detail = status === 'stable' ? `${inFrame}/${f.length} in frame`
    : `${inFrame}/${f.length} in frame, ${status === 'unstable' ? 'unstable landmarks' : 'poor landmarks'}`;
  return { status, detail, inFrame, total: f.length, jitterRatio, eyeSpan, residual };
}

const HOLD_MS = 300;
/** Smooths face landmarks, holds a briefly lost face as stale, and reports measured tracking quality. */
export class FaceStabilizer {
  private filter = new Smoother();
  private last: FaceFrame = { data: null, world: [], feedback: { status: 'unavailable', detail: 'face not tracked' }, stale: false };
  private prevWorld: THREE.Vector3[] | null = null;
  private seen = 0;

  reset() {
    this.filter.reset(); this.last = { data: null, world: [], feedback: { status: 'unavailable', detail: 'face not tracked' }, stale: false };
    this.prevWorld = null; this.seen = 0;
  }
  /** `residual` is the mean skull-fit error in world units from the previous frame. */
  apply(face: FaceData | null, z: number, aspect: number, now: number, residual = 0): FaceFrame {
    if (face && face.points.length >= 468) {
      const points = this.filter.apply(face.points as Landmark[], now);
      const data: FaceData = { ...face, points };
      const world = faceToWorld(data, z, aspect);
      const quality = faceQuality(data, world, this.prevWorld, residual, false);
      this.prevWorld = world;
      this.seen = now;
      return this.last = { data, world, feedback: { status: quality.status, detail: quality.detail }, stale: false };
    }
    if (this.last.data && now - this.seen <= HOLD_MS) {
      return { ...this.last, stale: true,
        feedback: { status: 'unstable', detail: 'tracking briefly lost' } };
    }
    this.reset();
    return this.last;
  }
}
