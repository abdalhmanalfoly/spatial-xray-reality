import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HAND_CONNECTIONS, SIDES, type Hand } from '../core/hands';
import { isTracked } from '../core/coords';
import type { Landmark } from '../core/types';
import type { FaceData } from '../xray/modes';
import { place } from '../xray/SkeletonRig';
import { cameraToView, planeSize, viewToWorld } from '../spatial/mapping';
import { Smoother } from '../core/smoothing';
import { classify, constrain, fitHand, fitSkull, jawAngle, jawMatrix, split, splitJaw, type Bone } from './bones';
import { material, scanUniforms } from './xrayMaterial';

const loader = new GLTFLoader();
let cache: Promise<{ bones: Bone[]; skull: THREE.Mesh[] }> | undefined;
const load = () => cache ??= Promise.all(['/models/arm.glb', '/models/skull.glb'].map(u => loader.loadAsync(u))).then(([arm, head]) => {
  const meshes = (root: THREE.Object3D) => { const out: THREE.Mesh[] = []; root.updateMatrixWorld(true); root.traverse(o => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); }); return out; };
  // arm.glb nodes carry a translation only
  const bones = classify(meshes(arm.scene).flatMap(m => split(m.geometry, m.getWorldPosition(new THREE.Vector3()))));
  const source = meshes(head.scene)[0];
  const { cranium, jaw } = splitJaw(split(source.geometry.clone().applyMatrix4(source.matrixWorld), new THREE.Vector3()));
  // two index lists over the untouched vertex data
  const skull = [cranium, jaw].map(list => {
    const g = new THREE.BufferGeometry();
    for (const name in list[0].geometry.attributes) g.setAttribute(name, list[0].geometry.attributes[name]);
    g.setIndex(list.flatMap(p => Array.from(p.geometry.index!.array)));
    return new THREE.Mesh(g, source.material);
  });
  return { bones, skull };
}).catch(e => { cache = undefined; throw e; });

function instance(meshes: THREE.Mesh[]) {
  const group = new THREE.Group(), alpha = { value: 0 }, depth = { value: 0 };
  const mat = material((meshes[0].material as THREE.MeshStandardMaterial).map, alpha, depth);
  const parts = meshes.map(m => { const x = new THREE.Mesh(m.geometry, mat); x.matrixAutoUpdate = false; x.frustumCulled = false; x.renderOrder = 2; group.add(x); return x; });
  group.visible = false;
  return { group, parts, alpha, depth, mat };
}
export interface AnatomyInput { hands: Hand[]; body: Landmark[]; face: FaceData | null }
export class AnatomyLayer {
  readonly group = new THREE.Group();
  private bones: Bone[] = [];
  private hands: ReturnType<typeof instance>[] = [];
  private head?: ReturnType<typeof instance>;
  private dead = false;
  private jaw = 0;
  // world landmarks were unfiltered; the +0.5 shift keeps them inside the filter's accepted range
  private filters = SIDES.map(() => new Smoother(1.5, 8));
  constructor() {
    load().then(({ bones, skull }) => {
      if (this.dead) return;
      this.bones = bones;
      const source = bones.map(b => new THREE.Mesh(b.piece.geometry, new THREE.MeshStandardMaterial()));
      this.hands = SIDES.map(() => instance(source));
      this.head = instance(skull);
      this.group.add(...this.hands.map(h => h.group), this.head.group);
    }).catch(e => console.error('Anatomy models failed to load', e));
  }
  /** Returns true when at least one anatomical model is tracked. */
  update(input: AnatomyInput, show: { head: boolean; hands: boolean }, z: number, aspect: number, dt: number, now = 0) {
    const ease = (o: ReturnType<typeof instance>, on: boolean) => {
      o.alpha.value += ((on ? 1 : 0) - o.alpha.value) * (1 - Math.exp(-12 * dt));
      o.group.visible = o.alpha.value > .01;
    };
    let tracked = false;
    this.hands.forEach((o, n) => {
      const h = input.hands.find(x => x.side === SIDES[n]);
      const shift = (list: Landmark[], d: number) => list.map(q => ({ ...q, x: q.x + d, y: q.y + d }));
      const world = h?.world && !h.stale ? shift(this.filters[n].apply(shift(h.world, .5), now), -.5) : h?.world;
      const pts = show.hands && h ? place(h.landmarks, world, HAND_CONNECTIONS, z, aspect) : [];
      const ok = pts.length === 21 && [0, 5, 9, 17].every(i => pts[i]);
      if (ok) {
        const p = constrain(pts.map(q => q ?? pts[0]!));
        const e = input.body[SIDES[n] === 'Left' ? 13 : 14];
        let elbow: THREE.Vector3 | undefined;
        if (e && isTracked(e)) { const v = cameraToView(e.x, e.y), q = viewToWorld(v.x, v.y, p[0].z, aspect); elbow = new THREE.Vector3(q.x, q.y, p[0].z); }
        fitHand(this.bones, p, SIDES[n] === 'Right', elbow).forEach((m, i) => {
          // a fingertip that left the frame hides only its own bones
          const b = this.bones[i];
          o.parts[i].visible = b.from < 0 || (!!pts[b.from] && !!pts[b.to]);
          o.parts[i].matrix.copy(m).multiply(new THREE.Matrix4().makeTranslation(b.piece.offset));
          o.parts[i].matrixWorldNeedsUpdate = true;
        });
        o.depth.value = p[9].z; tracked = true;
      }
      ease(o, ok);
    });
    if (this.head) {
      const f = show.head ? input.face?.points : undefined, ok = !!f && f.length > 454;
      if (ok) {
        const w = planeSize(z, aspect).w;
        const at = (i: number) => { const v = cameraToView(f![i].x, f![i].y), depth = z - f![i].z * w, q = viewToWorld(v.x, v.y, depth, aspect); return new THREE.Vector3(q.x, q.y, depth); };
        const pose = fitSkull(at);
        this.jaw += (jawAngle(at(13).distanceTo(at(14)), at(10).distanceTo(at(152))) - this.jaw) * (1 - Math.exp(-20 * dt));
        this.head.parts.forEach((part, i) => {
          part.matrix.copy(pose); if (i) part.matrix.multiply(jawMatrix(this.jaw));
          part.matrixWorldNeedsUpdate = true;
        });
        this.head.depth.value = z; tracked = true;
      }
      ease(this.head, ok);
    }
    return tracked;
  }
  dispose() {
    this.dead = true;
    for (const o of [...this.hands, ...(this.head ? [this.head] : [])]) o.mat.dispose();
  }
}
export { scanUniforms };
