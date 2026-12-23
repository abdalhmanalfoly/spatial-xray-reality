import * as THREE from 'three';
import { isTracked } from '../core/coords';
import { CONNECTIONS } from '../core/skeleton';
import { HAND_CONNECTIONS, type Hand } from '../core/hands';
import type { Landmark } from '../core/types';
import { cameraToView, planeSize, viewToWorld } from '../spatial/mapping';

type Bone = [THREE.Vector3, THREE.Vector3, number];
/** x,y follow the image so the model lines up with the video; z is the model's world-landmark ESTIMATE (metres). */
export function place(image: Landmark[], world: Landmark[] | undefined, links: ReadonlyArray<readonly [number, number]>,
  z: number, aspect: number, angle = 0, anchor = 0): (THREE.Vector3 | null)[] {
  if (!image.length || world?.length !== image.length) return [];
  const plane = planeSize(z, aspect);
  let flat = 0, metres = 0;
  for (const [a, b] of links) {
    if (!isTracked(image[a]) || !isTracked(image[b])) continue;
    flat += Math.hypot((image[a].x - image[b].x) * plane.w, (image[a].y - image[b].y) * plane.h);
    metres += Math.hypot(world[a].x - world[b].x, world[a].y - world[b].y);
  }
  if (!metres) return [];
  const scale = flat / metres;
  const out = image.map((p, i) => {
    if (!isTracked(p)) return null;
    const v = cameraToView(p.x, p.y), depth = z + anchor - world[i].z * scale;
    const q = viewToWorld(v.x, v.y, depth, aspect);
    return new THREE.Vector3(q.x, q.y, depth);
  });
  const seen = out.filter(p => !!p);
  if (angle && seen.length) {
    const mid = seen.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(seen.length);
    seen.forEach(p => p.sub(mid).applyAxisAngle(UP, angle).add(mid));
  }
  return out;
}
const UP = new THREE.Vector3(0, 1, 0);
const MAX = 160;
const material = (color: number, emissive: number) => new THREE.MeshPhongMaterial({
  color, emissive, shininess: 80, transparent: true, // transparent so it draws after the stencil mask
  stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc });

/** Instanced bones and joints: two draw calls, no per-frame geometry. */
export class SkeletonRig {
  readonly group = new THREE.Group();
  private bones = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.75, 0.75, 1, 8), material(0x2aa6b8, 0x06343c), MAX);
  private joints = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), material(0xbffcff, 0x1b6f7a), MAX);
  private o = new THREE.Object3D();
  private nb = 0; private nj = 0;
  constructor() {
    const light = new THREE.DirectionalLight(0xffffff, 2); light.position.set(-1, 2, 3);
    this.group.add(this.bones, this.joints, light, new THREE.AmbientLight(0xffffff, 0.8));
    for (const m of [this.bones, this.joints]) { m.frustumCulled = false; m.renderOrder = 2; m.count = 0; }
  }
  private joint(p: THREE.Vector3, r: number, sy = 1) {
    if (this.nj >= MAX) return;
    this.o.position.copy(p); this.o.quaternion.identity(); this.o.scale.set(r, r * sy, r); this.o.updateMatrix();
    this.joints.setMatrixAt(this.nj++, this.o.matrix);
  }
  private bone([a, b, r]: Bone) {
    const d = b.clone().sub(a), len = d.length();
    if (!len || this.nb >= MAX) return;
    this.o.position.copy(a).addScaledVector(d, 0.5); this.o.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
    this.o.scale.set(r, len, r); this.o.updateMatrix();
    this.bones.setMatrixAt(this.nb++, this.o.matrix);
  }
  private body(p: (THREE.Vector3 | null)[]) {
    // limbs: [from, to, radius]
    for (const [a, b, r] of [[11,12,.035],[11,13,.055],[13,15,.042],[12,14,.055],[14,16,.042],[23,24,.05],
      [23,25,.07],[25,27,.052],[24,26,.07],[26,28,.052],[27,31,.03],[28,32,.03]]) if (p[a] && p[b]) this.bone([p[a]!, p[b]!, r]);
    for (const i of [11,12,13,14,15,16,23,24,25,26,27,28]) if (p[i]) this.joint(p[i]!, i < 15 || i > 22 ? 0.07 : 0.045);
    if (p[7] && p[8]) this.joint(p[7].clone().lerp(p[8], 0.5), p[7].distanceTo(p[8]) * 0.6, 1.25);
    const [ls, rs, lh, rh] = [p[11], p[12], p[23], p[24]];
    if (!ls || !rs) return;
    const neck = ls.clone().lerp(rs, 0.5);
    if (p[7] && p[8]) this.bone([neck, p[7].clone().lerp(p[8], 0.5), 0.035]);
    if (!lh || !rh) return;
    const pelvis = lh.clone().lerp(rh, 0.5), spine = pelvis.clone().sub(neck);
    for (let i = 0; i < 9; i++) this.joint(neck.clone().addScaledVector(spine, i / 9), 0.038, 0.7);
    // stylised ribcage, inferred from shoulders and hips
    const side = ls.clone().sub(rs).multiplyScalar(0.5), front = side.clone().cross(spine).normalize().multiplyScalar(side.length() * 0.55);
    for (let k = 0; k < 4; k++) {
      const c = neck.clone().addScaledVector(spine, 0.14 + k * 0.12), w = 0.65 + 0.2 * Math.sin((k + 1) * 0.7);
      const ring = Array.from({ length: 13 }, (_, i) => {
        const t = i * Math.PI / 6;
        return c.clone().addScaledVector(side, Math.cos(t) * w).addScaledVector(front, Math.sin(t));
      });
      for (let i = 0; i < 12; i++) this.bone([ring[i], ring[i + 1], 0.016]);
    }
  }
  update(body: Landmark[], world: Landmark[], hands: Hand[], showBody: boolean, showHands: boolean, z: number, aspect: number, angle: number) {
    this.nb = this.nj = 0;
    const p = place(body, world, CONNECTIONS, z, aspect, angle);
    if (showBody && p.length) this.body(p);
    if (showHands) for (const h of hands) {
      const wrist = p[h.side === 'Left' ? 15 : 16];
      const q = place(h.landmarks, h.world, HAND_CONNECTIONS, z, aspect, angle, wrist ? wrist.z - z : 0);
      for (const [a, b] of HAND_CONNECTIONS) if (q[a] && q[b]) this.bone([q[a]!, q[b]!, 0.022]);
      q.forEach(v => v && this.joint(v, 0.028));
    }
    this.bones.count = this.nb; this.joints.count = this.nj;
    this.bones.instanceMatrix.needsUpdate = this.joints.instanceMatrix.needsUpdate = true;
  }
  dispose() {
    for (const m of [this.bones, this.joints]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); }
  }
}
