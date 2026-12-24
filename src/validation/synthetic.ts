import * as THREE from 'three';
import type { Landmark } from '../core/types';
import type { Hand, Side } from '../core/hands';
import type { FaceData } from '../xray/modes';
import { jawMatrix } from '../anatomy/bones';
import { planeSize, worldToView } from '../spatial/mapping';

const rad = THREE.MathUtils.degToRad;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export type HandPose = 'open' | 'fist' | 'pinch' | 'spread' | 'rotated';

/** Canonical face landmarks in skull model units, centred on the head and with the eye plane at z=0.
 *  Semantic indices are placed on measured skull features; remaining indices form a front face surface.
 *  This generator is independent of ANCHORS so calibration can be validated against ground truth. */
const EYE_Z = (0.135 + 0.135 + 0.185 + 0.185) / 4;
const HEAD_CENTER_Y = 0.25;
const canonical = (x: number, y: number, z: number) => V(x, y - HEAD_CENTER_Y, z - EYE_Z);
const SEMANTIC: Record<number, THREE.Vector3> = {
  33: canonical(.092, .275, .135), 263: canonical(-.092, .275, .135),
  133: canonical(.032, .275, .185), 362: canonical(-.032, .275, .185),
  168: canonical(0, .315, .202), 10: canonical(0, .385, .185),
  2: canonical(0, .20, .222),
  116: canonical(.115, .225, .145), 345: canonical(-.115, .225, .145),
  234: canonical(.15, .21, .02), 454: canonical(-.15, .21, .02),
  13: canonical(0, .128, .205), 14: canonical(0, .102, .205), 152: canonical(0, .02, .21),
  70: canonical(.075, .275, .10), 300: canonical(-.075, .275, .10), // eye centres
  107: canonical(.05, .33, .19), 336: canonical(-.05, .33, .19),   // upper eyelids
  127: canonical(.11, .24, .13), 356: canonical(-.11, .24, .13),   // lower cheeks
  61: canonical(.036, .128, .218), 291: canonical(-.036, .128, .218), // mouth corners
};
const FACE_BASE: THREE.Vector3[] = Array.from({ length: 478 }, (_, i) => {
  if (SEMANTIC[i]) return SEMANTIC[i].clone();
  // Deterministic quasi-uniform surface over the front of a skull-shaped ellipsoid.
  const t = (i * 0.618033988749895) % 1;
  const phi = Math.acos(1 - 1.6 * ((i + 0.5) / 478));
  const theta = i * 2.399963229728653;
  const y = Math.cos(phi) * 0.24;
  const r = Math.sin(phi);
  const x = r * Math.cos(theta) * 0.16;
  const z = r * Math.sin(theta) * 0.21 + (t - 0.5) * 0.01;
  return canonical(x, y + HEAD_CENTER_Y, Math.max(z, -0.18) + EYE_Z);
});

export interface FaceOptions {
  yaw?: number; pitch?: number; roll?: number; distance?: number; jaw?: number;
  scale?: number; noise?: number; drop?: number; lost?: boolean; stale?: boolean;
}
/** Projects a known 3D head pose into MediaPipe-style face landmarks and its world-space twin. */
export function syntheticFace(o: FaceOptions = {}, aspect = 16 / 9): FaceData | null {
  if (o.lost) return null;
  const s = (o.scale ?? 1), jaw = o.jaw ?? 0;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(o.pitch ?? 0), rad(o.yaw ?? 0), rad(o.roll ?? 0)));
  const jitter = o.noise ?? 0;
  const project = (i: number) => {
    // Reconstruct uncentered model coordinates so the mandible hinge matches AnatomyLayer.
    const p = FACE_BASE[i].clone().add(V(0, HEAD_CENTER_Y, EYE_Z));
    const isLower = i === 14 || i === 152 || i === 61 || i === 291 || (i % 19 === 0 && p.y < 0.13);
    if (jaw > 0 && isLower) p.applyMatrix4(jawMatrix(jaw));
    p.sub(V(0, HEAD_CENTER_Y, EYE_Z));
    p.applyQuaternion(q).multiplyScalar(s).add(V(0, 0, o.distance ?? 0));
    return p;
  };
  const world = FACE_BASE.map((_, i) => project(i));
  const eyeZ = (world[33].z + world[263].z + world[133].z + world[362].z) / 4;
  const k = planeSize(0, aspect).w;
  const points: Landmark[] = world.map((p, i) => {
    const v = worldToView(p.x, p.y, 0, aspect);
    const drop = o.drop && i % 100 < o.drop;
    return {
      x: drop ? -1 : 1 - v.x + jitter * Math.sin(i * 13.7),
      y: drop ? -1 : v.y + jitter * Math.cos(i * 7.3),
      // MediaPipe face z: smaller (more negative) is closer to the camera.
      z: (eyeZ - p.z) / (k * 0.7) + jitter * Math.sin(i * 5.1),
      visibility: drop ? 0 : 1,
    };
  });
  return { points, mesh: [], contours: [] };
}

/** Canonical 21-joint right hand in metres (wrist at origin, fingers along +y, palm facing -z). */
const HAND_BASE: THREE.Vector3[] = [
  V(0, 0, 0),
  V(-.035, .03, -.01), V(-.055, .055, -.015), V(-.072, .075, -.012), V(-.088, .09, -.005), // thumb 1..4
  V(-.035, .085, 0), V(-.04, .125, 0), V(-.042, .155, -.005), V(-.043, .18, -.008),       // index 5..8
  V(-.012, .09, 0), V(-.013, .135, 0), V(-.013, .17, -.005), V(-.013, .198, -.008),       // middle 9..12
  V(.012, .086, 0), V(.015, .128, 0), V(.017, .16, -.005), V(.018, .185, -.008),          // ring 13..16
  V(.033, .078, 0), V(.042, .112, 0), V(.048, .14, -.005), V(.052, .162, -.008),          // little 17..20
];
export interface HandOptions {
  side?: Side; pose?: HandPose; yaw?: number; roll?: number; distance?: number;
  scale?: number; noise?: number; lost?: boolean; stale?: boolean;
}
/** Projects a known 3D hand pose into image + metric world landmarks. */
export function syntheticHand(o: HandOptions = {}, aspect = 16 / 9): Hand | null {
  if (o.lost) return null;
  const side = o.side ?? 'Right';
  const pose = o.pose ?? 'open';
  const s = (o.scale ?? 1) * (side === 'Left' ? -1 : 1);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(o.roll ?? 0), rad(o.yaw ?? 0), 0));
  const pts = HAND_BASE.map(p => p.clone());
  if (pose === 'fist') for (const m of [5, 9, 13, 17]) for (let j = 1; j <= 3; j++)
    pts[m + j].set(pts[m].x + j * .004, pts[m].y - (j === 1 ? .01 : j * .028), pts[m].z - j * .03);
  if (pose === 'pinch') {
    pts[4].copy(pts[8]).add(V(-.005, .004, -.008));
    for (const m of [9, 13, 17]) for (let j = 1; j <= 3; j++)
      pts[m + j].set(pts[m].x + j * .003, pts[m].y - j * .02, pts[m].z - j * .025);
  }
  if (pose === 'spread') for (const [m, dx] of [[5, -.025], [13, .018], [17, .035]] as const)
    for (let j = 1; j <= 3; j++) pts[m + j].x += dx * j / 3;
  const world: THREE.Vector3[] = pts.map(p => p.clone().multiply(V(s, s, s)).applyQuaternion(q).add(V(side === 'Left' ? .4 : -.4, -.12, o.distance ?? 0)));
  const k = planeSize(0, aspect).w;
  const landmarks: Landmark[] = world.map((p, i) => {
    const v = worldToView(p.x, p.y, 0, aspect);
    return { x: 1 - v.x + (o.noise ?? 0) * Math.sin(i * 11.3),
      y: v.y + (o.noise ?? 0) * Math.cos(i * 5.7),
      z: p.z / k + (o.noise ?? 0) * Math.sin(i * 3.1), visibility: 1 };
  });
  return { side, score: 0.95, stale: !!o.stale, landmarks, world: world.map(p => ({ x: p.x, y: p.y, z: p.z, visibility: 1 })) };
}

/** Ground-truth transform of a synthetic head pose, used to score skull calibration in tests. */
export function headTransform(o: FaceOptions = {}) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(o.pitch ?? 0), rad(o.yaw ?? 0), rad(o.roll ?? 0)));
  return new THREE.Matrix4().compose(V(0, 0, o.distance ?? 0), q, V(o.scale ?? 1, o.scale ?? 1, o.scale ?? 1));
}

/** Utility used by tests: converts a world point to unmirrored camera coordinates. */
export function worldToCamera(p: THREE.Vector3, aspect: number): Landmark {
  const v = worldToView(p.x, p.y, 0, aspect);
  return { x: 1 - v.x, y: v.y, z: p.z / planeSize(0, aspect).w, visibility: 1 };
}
