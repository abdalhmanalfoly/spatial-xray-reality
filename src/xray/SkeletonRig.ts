import * as THREE from 'three';
import { isTracked } from '../core/coords';
import { HAND_CONNECTIONS, type Hand } from '../core/hands';
import type { Landmark } from '../core/types';
import type { FaceData } from './modes';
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
const MAX = 420;
const VIOLET = new THREE.Color(0x8b5cf6), LAVENDER = new THREE.Color(0xd8ccff), PALM = new THREE.Color(0x5b3fa8);
const material = (color: number, emissive: number) => new THREE.MeshPhongMaterial({
  color, emissive, shininess: 80, transparent: true, // transparent so it draws after the stencil mask
  stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc });

/** Instanced bones and joints: two draw calls, no per-frame geometry. */
export class SkeletonRig {
  readonly group = new THREE.Group();
  private bones = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.75, 0.75, 1, 8), material(0xffffff, 0x1c0d3a), MAX);
  private joints = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), material(0xffffff, 0x2a1a55), MAX);
  private o = new THREE.Object3D();
  private nb = 0; private nj = 0;
  constructor() {
    const light = new THREE.DirectionalLight(0xffffff, 2); light.position.set(-1, 2, 3);
    this.group.add(this.bones, this.joints, light, new THREE.AmbientLight(0xffffff, 0.8));
    for (const m of [this.bones, this.joints]) { m.frustumCulled = false; m.renderOrder = 2; m.count = 0; }
  }
  private joint(p: THREE.Vector3, r: number, color = LAVENDER) {
    if (this.nj >= MAX) return;
    this.o.position.copy(p); this.o.quaternion.identity(); this.o.scale.setScalar(r); this.o.updateMatrix();
    this.joints.setColorAt(this.nj, color);
    this.joints.setMatrixAt(this.nj++, this.o.matrix);
  }
  private bone([a, b, r]: Bone, color = VIOLET) {
    const d = b.clone().sub(a), len = d.length();
    if (!len || this.nb >= MAX) return;
    this.o.position.copy(a).addScaledVector(d, 0.5); this.o.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
    this.o.scale.set(r, len, r); this.o.updateMatrix();
    this.bones.setColorAt(this.nb, color);
    this.bones.setMatrixAt(this.nb++, this.o.matrix);
  }
  /** Head from the live face contours. Face z shares x's scale (image width), so depth and turning follow the head. */
  private head(face: FaceData, z: number, aspect: number, angle: number) {
    const links = face.contours;
    const q = place(face.points, face.points.map(p => ({ ...p, x: p.x * aspect, z: p.z * aspect })), links, z, aspect, angle);
    for (const [a, b] of links) if (q[a] && q[b]) this.bone([q[a]!, q[b]!, 0.009]);
  }
  update(body: Landmark[], world: Landmark[], hands: Hand[], face: FaceData | null, showHead: boolean, showHands: boolean, z: number, aspect: number, angle: number) {
    this.nb = this.nj = 0;
    if (showHead && face) this.head(face, z, aspect, angle);
    if (showHands) {
      // the pose is used only to set each wrist's estimated depth; no body geometry is drawn
      const p = place(body, world, [[11, 12], [11, 13], [12, 14]], z, aspect, angle);
      for (const h of hands) {
        const wrist = p[h.side === 'Left' ? 15 : 16];
        const q = place(h.landmarks, h.world, HAND_CONNECTIONS, z, aspect, angle, wrist ? wrist.z - z : 0);
        for (const [a, b] of HAND_CONNECTIONS) {
          const palm = a === 0 || (b - a === 4);
          if (q[a] && q[b]) this.bone([q[a]!, q[b]!, palm ? 0.018 : 0.03 - 0.004 * ((b - 1) % 4)], palm ? PALM : VIOLET);
        }
        q.forEach((v, i) => v && this.joint(v, i === 0 ? 0.055 : i % 4 === 0 ? 0.022 : 0.032 - 0.002 * ((i - 1) % 4)));
      }
    }
    this.bones.count = this.nb; this.joints.count = this.nj;
    for (const m of [this.bones, this.joints]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
  dispose() {
    for (const m of [this.bones, this.joints]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); }
  }
}
