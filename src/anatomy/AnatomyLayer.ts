import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HAND_CONNECTIONS, SIDES, type Hand } from '../core/hands';
import { isTracked } from '../core/coords';
import type { Landmark } from '../core/types';
import type { FaceData } from '../xray/modes';
import { place } from '../xray/SkeletonRig';
import { cameraToView, viewToWorld } from '../spatial/mapping';
import { Smoother } from '../core/smoothing';
import { ANCHORS as ANCHOR_LIST, classify, constrain, fitHand, fitSkull, jawAngle, jawMatrix, split, splitJaw, type Bone } from './bones';
import { HandArticulator } from './handConstraints';
import { FaceStabilizer, type FaceFrame, type TrackingFeedback } from './faceTracking';
import { HandQualityMonitor } from './trackingQuality';
import { AdaptiveHeadScale, measureHead, rescaleSkullFit, SKULL_ENLARGE, type ScaleState } from './headScale';
import { auraMaterial, eyeLightMaterial, material, scanUniforms } from './xrayMaterial';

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

interface Instance {
  group: THREE.Group; parts: THREE.Mesh[]; alpha: { value: number }; depth: { value: number };
  mats: THREE.ShaderMaterial[];
}
/** `upper` marks which parts receive the V4.1 upper-cranium darkening (cranium only, never jaw/teeth). */
function instance(meshes: THREE.Mesh[], upper: boolean | boolean[] = false): Instance {
  const group = new THREE.Group(), alpha = { value: 0 }, depth = { value: 0 };
  const standard = material(alpha, depth, false), dark = material(alpha, depth, true);
  const used = new Set<boolean>(), aura = auraMaterial(alpha);
  const parts = meshes.map((m, i) => {
    const isUpper = Array.isArray(upper) ? !!upper[i] : upper;
    used.add(isUpper);
    const x = new THREE.Mesh(m.geometry, isUpper ? dark : standard);
    x.matrixAutoUpdate = false; x.frustumCulled = false; x.renderOrder = 2;
    const halo = new THREE.Mesh(m.geometry, aura); // shares the vertex buffers, follows the bone
    halo.matrixAutoUpdate = false; halo.frustumCulled = false; halo.renderOrder = 1;
    x.add(halo); group.add(x);
    return x;
  });
  const mats = [standard, dark].filter((_, i) => used.has(i === 1)).concat(aura);
  if (!used.has(false)) standard.dispose();
  if (!used.has(true)) dark.dispose();
  group.visible = false;
  return { group, parts, alpha, depth, mats };
}
export interface AnatomyInput { hands: Hand[]; body: Landmark[]; face: FaceData | null }
export interface AnatomyFeedback { hand: { Left: TrackingFeedback; Right: TrackingFeedback }; face: TrackingFeedback }

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export class AnatomyLayer {
  readonly group = new THREE.Group();
  private bones: Bone[] = [];
  private offsets: THREE.Matrix4[] = [];
  private hands: Instance[] = [];
  private head?: Instance;
  private dead = false;
  private jaw = 0;
  private lastNow = 0;
  // world landmarks were unfiltered; the +0.5 shift keeps them inside the filter's accepted range
  private filters = SIDES.map(() => new Smoother(1.5, 8));
  private articulators = SIDES.map(() => new HandArticulator());
  private faceFilter = new FaceStabilizer();
  private handQuality = new HandQualityMonitor();
  private headScale = new AdaptiveHeadScale();
  private lastFaceFrame: FaceFrame | null = null;
  private scaleState: ScaleState | null = null;
  private fitResidual = 0;
  private eyes: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[] = [];
  /** Set from the Skull size control. */
  skullSize = SKULL_ENLARGE;

  constructor() {
    load().then(({ bones, skull }) => {
      if (this.dead) return;
      this.bones = bones;
      this.offsets = bones.map(b => new THREE.Matrix4().makeTranslation(b.piece.offset));
      const source = bones.map(b => new THREE.Mesh(b.piece.geometry, new THREE.MeshStandardMaterial()));
      this.hands = SIDES.map(() => instance(source));
      this.head = instance(skull, [true, false]); // cranium, jaw + lower teeth
      const glow = eyeLightMaterial(this.head.alpha), quad = new THREE.PlaneGeometry(.11, .11);
      this.eyes = [.062, -.062].map(() => {
        const e = new THREE.Mesh(quad, glow);
        e.matrixAutoUpdate = false; e.frustumCulled = false; e.renderOrder = 3;
        return e;
      });
      this.head.group.add(...this.eyes);
      this.group.add(...this.hands.map(h => h.group), this.head.group);
    }).catch(e => console.error('Anatomy models failed to load', e));
  }
  /** Returns true when at least one anatomical model is tracked, and updates tracking feedback. */
  update(input: AnatomyInput, show: { head: boolean; hands: boolean }, z: number, aspect: number, dt: number,
    now = 0, feedback?: AnatomyFeedback): boolean {
    const dtMs = this.lastNow && now > this.lastNow ? Math.min(now - this.lastNow, 100) : 33;
    this.lastNow = now;
    const ease = (o: Instance, on: boolean) => {
      o.alpha.value += ((on ? 1 : 0) - o.alpha.value) * (1 - Math.exp(-12 * dt));
      o.group.visible = o.alpha.value > .01;
    };
    let tracked = false;
    this.hands.forEach((o, n) => {
      const h = input.hands.find(x => x.side === SIDES[n]);
      if (feedback) feedback.hand[SIDES[n]] = this.handQuality.check(n, h, aspect);
      if (!h || h.stale) {
        // Hold the last articulated pose briefly and relax visibility; never snap on recovery.
        if (!h && now - this.articulators[n].lastSeen > 300) this.articulators[n].reset();
        ease(o, false);
        return;
      }
      const shift = (list: Landmark[], d: number) => list.map(q => ({ ...q, x: q.x + d, y: q.y + d }));
      const world = h.world ? shift(this.filters[n].apply(shift(h.world, .5), now), -.5) : undefined;
      const pts = show.hands ? place(h.landmarks, world, HAND_CONNECTIONS, z, aspect) : [];
      const ok = pts.length === 21 && [0, 5, 9, 17].every(i => pts[i]);
      if (ok) {
        const p = constrain(pts.map(q => q ?? pts[0]!));
        const e = input.body[SIDES[n] === 'Left' ? 13 : 14];
        let elbow: THREE.Vector3 | undefined;
        if (e && isTracked(e)) {
          const v = cameraToView(e.x, e.y);
          const q = viewToWorld(v.x, v.y, p[0].z, aspect);
          elbow = V(q.x, q.y, p[0].z);
        }
        const articulated = this.articulators[n].update(p, elbow, now, dtMs);
        fitHand(this.bones, articulated.points, SIDES[n] === 'Right', elbow, articulated.wrist)
          .forEach((m, i) => {
            const b = this.bones[i];
            o.parts[i].visible = b.from < 0 || (!!pts[b.from] && !!pts[b.to]);
            o.parts[i].matrix.copy(m).multiply(this.offsets[i]);
            o.parts[i].matrixWorldNeedsUpdate = true;
          });
        o.depth.value = p[9].z; tracked = true;
      } else this.articulators[n].reset();
      ease(o, ok);
    });
    if (this.head) {
      const faceFrame = this.faceFilter.apply(show.head ? input.face : null, z, aspect, now, this.fitResidual);
      this.lastFaceFrame = faceFrame;
      const ok = !!faceFrame.data && faceFrame.world.length > 454;
      if (ok) {
        const at = (i: number) => faceFrame.world[i];
        const fit = fitSkull(at);
        const fitScale = new THREE.Vector3().setFromMatrixScale(fit).x;
        // Adaptive uniform scale from measured head dimensions; distinguishes distance motion
        // (face and shoulders co-scale) from a different head size (head-to-shoulder ratio changes).
        const state = this.headScale.update(measureHead(faceFrame.world, faceFrame.data, input.body), fitScale, dt);
        this.scaleState = state;
        const fitted = rescaleSkullFit(fit, fitScale > 0 ? state.scale / fitScale : 1);
        // One enlargement for the whole assembly: the jaw is posed from the same matrix below.
        const pose = rescaleSkullFit(fitted, this.skullSize);
        this.eyes.forEach((e, i) => {
          e.matrix.copy(pose).multiply(new THREE.Matrix4().makeTranslation(i ? -.062 : .062, .275, .15));
          e.matrixWorldNeedsUpdate = true;
        });
        // Residual is measured before enlargement, so the deliberate 8% is not counted as fit error.
        let err = 0;
        for (const [i, x, y, sz] of ANCHOR_LIST) err += V(x, y, sz).applyMatrix4(fitted).distanceTo(at(i));
        this.fitResidual = err / ANCHOR_LIST.length;
        if (feedback) feedback.face = { status: faceFrame.feedback.status,
          detail: state.relativeSize > 0
            ? `${faceFrame.feedback.detail} · ${state.relativeSize.toFixed(2)}× reference`
            : faceFrame.feedback.detail };
        const targetJaw = jawAngle(at(13).distanceTo(at(14)), at(10).distanceTo(at(152)));
        this.jaw += (targetJaw - this.jaw) * (1 - Math.exp(-20 * dt));
        const jaw = jawMatrix(this.jaw);
        this.head.parts.forEach((part, i) => {
          part.matrix.copy(pose); if (i) part.matrix.multiply(jaw);
          part.matrixWorldNeedsUpdate = true;
        });
        this.head.depth.value = z; tracked = true;
      } else {
        this.fitResidual = 0;
        if (!faceFrame.data) { this.headScale.reset(); this.scaleState = null; }
        if (feedback) feedback.face = faceFrame.feedback;
      }
      ease(this.head, ok);
    }
    return tracked;
  }
  get face(): FaceFrame | null { return this.lastFaceFrame; }
  get skullScale(): ScaleState | null { return this.scaleState; }
  resetTracking() {
    this.filters.forEach(f => f.reset());
    this.articulators.forEach(a => a.reset());
    this.faceFilter.reset();
    this.headScale.reset();
    this.lastFaceFrame = null; this.scaleState = null;
    this.jaw = 0; this.fitResidual = 0;
  }
  get ready(): boolean { return !!this.head && this.hands.length === 2; }
  dispose() {
    this.dead = true;
    for (const o of [...this.hands, ...(this.head ? [this.head] : [])]) o.mats.forEach(m => m.dispose());
    this.eyes[0]?.geometry.dispose(); this.eyes[0]?.material.dispose();
  }
}
export { scanUniforms };
