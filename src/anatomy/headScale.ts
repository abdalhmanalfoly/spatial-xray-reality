import * as THREE from 'three';
import { ANCHORS, ANCHOR_WEIGHTS } from './bones';
import type { Landmark } from '../core/types';

/** Uniform enlargement of the complete skull assembly, mandible and lower teeth included. */
export const SKULL_ENLARGE = 1.2;
/** Range of the user's skull size control (multiplier on the face fit). */
export const SKULL_RANGE = { min: .9, max: 1.6, step: .05 };

/** Reference distances in skull.glb model units, used to convert landmark spans to a uniform scale. */
export const REFERENCE = {
  outerEye: new THREE.Vector3(.092, .275, .135).distanceTo(new THREE.Vector3(-.092, .275, .135)),
  innerEye: new THREE.Vector3(.032, .275, .185).distanceTo(new THREE.Vector3(-.032, .275, .185)),
  cheek: new THREE.Vector3(.115, .225, .145).distanceTo(new THREE.Vector3(-.115, .225, .145)),
  forehead: new THREE.Vector3(0, .385, .185).distanceTo(new THREE.Vector3(0, .315, .202)),
  /** Typical adult interocular span / shoulder width; only a coarse visual reference. */
  nominalHeadRatio: .16,
};
/** Weighted centroid of the rigid upper-face anchors: the fixed point for uniform skull rescaling. */
export const ANCHOR_CENTROID = (() => {
  const c = new THREE.Vector3(), total = ANCHORS.reduce((s, [i]) => s + (ANCHOR_WEIGHTS[i] ?? 1), 0);
  for (const [i, x, y, z] of ANCHORS) c.addScaledVector(new THREE.Vector3(x, y, z), (ANCHOR_WEIGHTS[i] ?? 1) / total);
  return c;
})();

export interface HeadMeasurements {
  valid: boolean;
  /** Robust uniform scale from several 3D landmark ratios (rotation-invariant via faceToWorld z). */
  estimatedScale: number;
  /** 3D outer-eye span in world units at the glass plane. */
  eyeSpanWorld: number;
  /** 2D outer-eye span in normalized image units, for comparison with the body. */
  eyeSpanImage: number;
  /** 2D shoulder span from pose landmarks 11/12 (0 when not tracked). */
  shoulderSpanImage: number;
  /** Distance-invariant head-to-shoulder ratio (0 when shoulders are unavailable). */
  headRatio: number;
  /** Head size relative to the nominal head-to-shoulder ratio (0 when unavailable). */
  relativeSize: number;
  /** Individual normalized ratios; equal under uniform head scaling. */
  ratios: number[];
}

function span2(a: Landmark, b: Landmark) {
  if (a.visibility < .5 || b.visibility < .5) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y);
}
function median(list: number[]) { const s = [...list].sort((a, b) => a - b); return s[s.length >> 1]; }

/** Estimates head dimensions from multiple stable facial landmarks and an optional body reference.
 *  MediaPipe pose shoulder span changes with camera distance just like the face span, so their ratio
 *  cancels apparent distance changes and is the stable reference for head size. */
export function measureHead(world: THREE.Vector3[], face: { points: Landmark[] } | null,
  body: Landmark[]): HeadMeasurements {
  const empty: HeadMeasurements = { valid: false, estimatedScale: 0, eyeSpanWorld: 0, eyeSpanImage: 0,
    shoulderSpanImage: 0, headRatio: 0, relativeSize: 0, ratios: [] };
  if (!face || world.length < 468 || face.points.length < 468) return empty;
  const f = face.points;
  const d3 = (i: number, j: number) => world[i].distanceTo(world[j]);
  const ratios = [
    d3(33, 263) / REFERENCE.outerEye,
    d3(133, 362) / REFERENCE.innerEye,
    d3(116, 345) / REFERENCE.cheek,
    d3(10, 168) / REFERENCE.forehead,
  ];
  if (ratios.some(r => !Number.isFinite(r) || r <= 0)) return empty;
  const eyeSpanWorld = d3(33, 263), eyeSpanImage = span2(f[33], f[263]);
  const shoulderSpanImage = body.length > 12 ? span2(body[11], body[12]) : 0;
  const headRatio = eyeSpanImage > 0 && shoulderSpanImage > 0.03 ? eyeSpanImage / shoulderSpanImage : 0;
  return { valid: true, estimatedScale: median(ratios), eyeSpanWorld, eyeSpanImage,
    shoulderSpanImage, headRatio, relativeSize: headRatio ? headRatio / REFERENCE.nominalHeadRatio : 0, ratios };
}

export interface ScaleState { scale: number; relativeSize: number; cause: 'init' | 'distance' | 'size' | 'steady' | 'hold' }
/** Smooths the fitted skull scale, reacting faster to distance motion than to apparent head-size jumps. */
export class AdaptiveHeadScale {
  private scale = 0;
  private prev: HeadMeasurements | null = null;
  private relativeSize = 0;
  private cause: ScaleState['cause'] = 'init';

  reset() { this.scale = 0; this.prev = null; this.relativeSize = 0; this.cause = 'init'; }
  get current(): number { return this.scale; }
  /** `fitScale` is the similarity scale returned by fitSkull (apparent size at the glass plane). */
  update(m: HeadMeasurements, fitScale: number, dt: number): ScaleState {
    if (!m.valid || !(fitScale > 0)) {
      this.cause = 'hold';
      return { scale: this.scale, relativeSize: this.relativeSize, cause: 'hold' };
    }
    this.relativeSize = m.relativeSize;
    if (!this.scale) {
      this.scale = fitScale;
      this.prev = m;
      this.cause = 'init';
      return { scale: this.scale, relativeSize: this.relativeSize, cause: this.cause };
    }
    const prev = this.prev!;
    const rel = (a: number, b: number) => b > 1e-6 ? Math.abs(a - b) / b : 0;
    const dEye = rel(m.eyeSpanImage, prev.eyeSpanImage);
    const dShoulder = m.shoulderSpanImage > 0 && prev.shoulderSpanImage > 0
      ? rel(m.shoulderSpanImage, prev.shoulderSpanImage) : 0;
    const dRatio = m.headRatio > 0 && prev.headRatio > 0 ? rel(m.headRatio, prev.headRatio) : 0;
    // Both face and shoulders shrink/grow together -> camera distance, not a different head size.
    const distance = dShoulder > 0 && dEye > .02 && dRatio < .06 && Math.abs(dEye - dShoulder) < .12;
    // A changed head-to-shoulder ratio (or a large change with no body reference) -> genuine size change.
    const size = dRatio > .06 || (!dShoulder && dEye > .12);
    const tau = distance ? .09 : size ? .35 : .18;
    this.cause = distance ? 'distance' : size ? 'size' : 'steady';
    const next = this.scale + (fitScale - this.scale) * (1 - Math.exp(-Math.max(dt, 0) / tau));
    // Bound the per-frame step so a single bad frame or long pause cannot snap the skull.
    this.scale += THREE.MathUtils.clamp(next - this.scale, -.08 * this.scale, .08 * this.scale);
    this.prev = m;
    return { scale: this.scale, relativeSize: this.relativeSize, cause: this.cause };
  }
}

/** Uniformly rescales a fitted skull matrix around the rigid anchor centroid, preserving rotation,
 *  translation, anatomical proportions, and mandible/lower-teeth attachment. */
export function rescaleSkullFit(pose: THREE.Matrix4, factor: number) {
  if (Math.abs(factor - 1) < 1e-5) return pose;
  return pose.clone()
    .multiply(new THREE.Matrix4().makeTranslation(ANCHOR_CENTROID))
    .multiply(new THREE.Matrix4().makeScale(factor, factor, factor))
    .multiply(new THREE.Matrix4().makeTranslation(ANCHOR_CENTROID.clone().negate()));
}

