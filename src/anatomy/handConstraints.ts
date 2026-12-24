import * as THREE from 'three';

const rad = THREE.MathUtils.degToRad;
const clamp = THREE.MathUtils.clamp;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Anatomically motivated limits, in degrees. Ranges are intentionally permissive:
 *  they reject inversions and hyperextension without blocking natural movement. */
export const LIMITS = {
  mcpFlex: [-15, 95],
  mcpSpread: { 5: 32, 9: 22, 13: 24, 17: 30 } as Record<number, number>,
  pipFlex: [-5, 110],
  dipFlex: [-5, 90],
  thumb: { cmcFlex: [-20, 60], cmcOpp: [-25, 75], mcp: [-10, 75], ip: [-10, 85] },
  wrist: { flex: [-40, 45], deviation: [-28, 28], carpalShare: 0.45, maxStepDeg: 35 },
  maxJointStepDeg: 30,
} as const;

export interface PalmFrame { radial: THREE.Vector3; forward: THREE.Vector3; palmar: THREE.Vector3 }
/** Stable orthonormal hand frame from the wrist and MCP knuckles.
 *  `palmar` is oriented towards the palm using the thumb CMC when depth is available. */
export function palmFrame(pts: THREE.Vector3[]): PalmFrame {
  const wrist = pts[0], index = pts[5], middle = pts[9], little = pts[17];
  const radial = index.clone().sub(little);
  const forward = middle.clone().sub(wrist);
  if (radial.lengthSq() < 1e-10 || forward.lengthSq() < 1e-10)
    return { radial: V(1, 0, 0), forward: V(0, 1, 0), palmar: V(0, 0, -1) };
  const n = radial.clone().cross(forward).normalize();
  radial.addScaledVector(n, -radial.dot(n)).normalize();
  forward.addScaledVector(n, -forward.dot(n)).normalize();
  // A thumb lying on the palmar side disambiguates dorsal vs palmar for rotated hands.
  const thumb = pts[2] ? pts[2].clone().sub(middle) : null;
  const sign = thumb && Math.abs(thumb.dot(n)) > 1e-4 ? Math.sign(thumb.dot(n)) : -1;
  return { radial, forward, palmar: n.multiplyScalar(sign) };
}

/** Rotates `dir` towards `target` around `axis`, clamping the signed angle to [min, max]. */
function hinge(dir: THREE.Vector3, target: THREE.Vector3, axis: THREE.Vector3, min: number, max: number): THREE.Vector3 {
  const flat = dir.clone().addScaledVector(axis, -dir.dot(axis));
  const goal = target.clone().addScaledVector(axis, -target.dot(axis));
  if (flat.lengthSq() < 1e-10 || goal.lengthSq() < 1e-10) return dir.clone();
  flat.normalize(); goal.normalize();
  // A fold past straight back is treated as a full curl, never as hyperextension.
  let angle = Math.atan2(flat.clone().cross(goal).dot(axis), flat.dot(goal));
  if (angle < rad(-90)) angle = max;
  return flat.applyAxisAngle(axis, clamp(angle, min, max)).normalize();
}

/** Rebuilds the 4 finger chains (MCP, PIP, DIP) and the 3 thumb joints (CMC, MCP, IP)
 *  from landmarks, preserving each measured segment length and rejecting inversions. */
export function constrain(pts: THREE.Vector3[]): THREE.Vector3[] {
  const out = pts.map(p => p.clone());
  if (pts.length < 21) return out;
  const { radial, forward, palmar } = palmFrame(pts);

  for (const m of [5, 9, 13, 17]) {
    const len = [0, 1, 2].map(k => Math.max(1e-5, pts[m + k].distanceTo(pts[m + k + 1])));
    const baseline = pts[m].clone().sub(pts[0]);
    baseline.addScaledVector(palmar, -baseline.dot(palmar));
    if (baseline.lengthSq() < 1e-10) baseline.copy(forward); else baseline.normalize();

    // MCP: splay in the palm plane around `palmar`, then flex towards the palm.
    const spreadAxis = palmar;
    const maxSpread = rad(LIMITS.mcpSpread[m]);
    let d1 = hinge(baseline, pts[m + 1].clone().sub(pts[m]), spreadAxis, -maxSpread, maxSpread);
    const bendAxis = d1.clone().cross(palmar).normalize();
    if (bendAxis.lengthSq() > 0.5) d1 = hinge(d1, pts[m + 1].clone().sub(pts[m]), bendAxis, rad(LIMITS.mcpFlex[0]), rad(LIMITS.mcpFlex[1]));
    out[m + 1].copy(out[m]).addScaledVector(d1, len[0]);

    // PIP and DIP: hinge within flexion limits, no backward bending.
    let prev = d1;
    for (const [j, limits] of [[m + 1, LIMITS.pipFlex], [m + 2, LIMITS.dipFlex]] as const) {
      const axis = prev.clone().cross(palmar);
      if (axis.lengthSq() < 1e-8) axis.copy(d1.clone().cross(palmar));
      if (axis.lengthSq() < 1e-8) axis.copy(spreadAxis.clone().cross(d1));
      axis.normalize();
      const dir = hinge(prev, pts[j + 1].clone().sub(pts[j]), axis, rad(limits[0]), rad(limits[1]));
      out[j + 1].copy(out[j]).addScaledVector(dir, len[j - m]);
      prev = dir;
    }
  }

  // Thumb: CMC opposition/abduction + flexion, then MCP and IP hinge flexion.
  const tLen = [0, 1, 2].map(k => Math.max(1e-5, pts[k + 1].distanceTo(pts[k + 2])));
  const cmcBase = radial.clone().multiplyScalar(0.85).addScaledVector(forward, 0.5).normalize();
  const cmcOppAxis = forward.clone().cross(palmar).normalize();
  let tDir = hinge(cmcBase, pts[2].clone().sub(pts[1]), cmcOppAxis, rad(LIMITS.thumb.cmcOpp[0]), rad(LIMITS.thumb.cmcOpp[1]));
  const cmcFlexAxis = tDir.clone().cross(palmar).normalize();
  if (cmcFlexAxis.lengthSq() > 0.5)
    tDir = hinge(tDir, pts[2].clone().sub(pts[1]), cmcFlexAxis, rad(LIMITS.thumb.cmcFlex[0]), rad(LIMITS.thumb.cmcFlex[1]));
  out[2].copy(out[1]).addScaledVector(tDir, tLen[0]);

  for (const [j, limits] of [[2, LIMITS.thumb.mcp], [3, LIMITS.thumb.ip]] as const) {
    const axis = tDir.clone().cross(palmar);
    if (axis.lengthSq() < 1e-8) axis.copy(cmcOppAxis);
    axis.normalize();
    tDir = hinge(tDir, pts[j + 1].clone().sub(pts[j]), axis, rad(limits[0]), rad(limits[1]));
    out[j + 1].copy(out[j]).addScaledVector(tDir, tLen[j - 1]);
  }
  return out;
}

export interface WristPose {
  /** Rotation about the wrist joint that blends forearm into palm for the carpals. */
  bend: THREE.Matrix4;
  /** Pronation/supination twist about the forearm axis through the wrist. */
  twist: THREE.Matrix4;
  /** Direction from wrist towards elbow (unit length). */
  forearmDir: THREE.Vector3;
  /** Measured wrist flexion/extension, deviation and twist in radians. */
  flex: number;
  deviation: number;
  pronation: number;
  /** True when the elbow landmark was available this frame. */
  hasElbow: boolean;
}
export interface ArticulatedHand { points: THREE.Vector3[]; wrist: WristPose; stable: boolean }

const angleStep = (from: number, to: number, maxStep: number) =>
  from + clamp(to - from, -maxStep, maxStep);
const around = (origin: THREE.Vector3, q: THREE.Quaternion) =>
  new THREE.Matrix4().makeTranslation(origin).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
    .multiply(new THREE.Matrix4().makeTranslation(origin.clone().negate()));

/** Stateful per-hand articulation: smooths wrist angles, caps angular velocity,
 *  preserves the last pose during tracking loss, and eases back on recovery. */
export class HandArticulator {
  private flex = 0;
  private deviation = 0;
  private pronation = 0;
  private forearmDir = V(0, 1, 0);
  private lastPalmNormal = V(0, 0, -1);
  private seen = 0;
  private everSeen = false;

  get lastSeen() { return this.seen; }
  reset() { this.everSeen = false; this.seen = 0; }

  /** `dtMs` is the frame interval; an undefined elbow uses the previous forearm direction. */
  update(pts: THREE.Vector3[], elbow: THREE.Vector3 | undefined, now: number, dtMs = 33): ArticulatedHand {
    const points = constrain(pts);
    const frame = palmFrame(points);
    const step = rad(LIMITS.wrist.maxStepDeg) * clamp(dtMs / 33, 0.25, 3);
    const hasElbow = !!elbow && elbow.distanceTo(points[0]) > 1e-4;
    const palm = points[9].clone().sub(points[0]);
    if (palm.lengthSq() > 1e-10) palm.normalize(); else palm.copy(frame.forward);

    if (hasElbow) {
      const forearm = elbow!.clone().sub(points[0]).normalize(); // wrist → elbow
      const axis = forearm.clone().cross(palm);
      if (axis.lengthSq() > 1e-8) {
        axis.normalize();
        const angle = Math.atan2(axis.dot(frame.palmar), forearm.dot(palm));
        const targetFlex = clamp(angle, rad(LIMITS.wrist.flex[0]), rad(LIMITS.wrist.flex[1]));
        const devAxis = forearm.clone().cross(axis).normalize();
        const targetDev = clamp(Math.atan2(palm.dot(devAxis), palm.dot(forearm)),
          rad(LIMITS.wrist.deviation[0]), rad(LIMITS.wrist.deviation[1]));
        const maxDelta = rad(LIMITS.maxJointStepDeg) * clamp(dtMs / 33, 0.25, 3);
        this.flex = angleStep(this.flex, targetFlex, maxDelta);
        this.deviation = angleStep(this.deviation, targetDev, maxDelta);
        // Twist of the palm normal about the forearm axis: pronation/supination.
        const n = frame.palmar.clone().addScaledVector(forearm, -frame.palmar.dot(forearm));
        const ref = this.lastPalmNormal.clone().addScaledVector(forearm, -this.lastPalmNormal.dot(forearm));
        if (n.lengthSq() > 1e-8 && ref.lengthSq() > 1e-8) {
          n.normalize(); ref.normalize();
          const twist = Math.atan2(forearm.dot(ref.clone().cross(n)), ref.dot(n));
          this.pronation = angleStep(this.pronation, clamp(twist, -Math.PI, Math.PI), step);
        } else this.pronation = angleStep(this.pronation, 0, step);
        this.forearmDir.copy(forearm);
        this.lastPalmNormal.copy(n.lengthSq() > 1e-8 ? n : frame.palmar);
      }
    } else if (this.everSeen) {
      // During a lost elbow, relax towards neutral without snapping.
      this.flex = angleStep(this.flex, this.flex * 0.85, step * 0.5);
      this.deviation = angleStep(this.deviation, this.deviation * 0.85, step * 0.5);
    }

    const gap = now - this.seen;
    this.seen = now;
    this.everSeen = true;
    // Ease back after a tracking gap rather than jumping to the new pose.
    const ease = gap > 250 ? clamp(1 - (gap - 250) / 150, 0.25, 1) : 1;
    const flex = this.flex * ease, deviation = this.deviation * ease;

    // Build the carpal bend in the hand's own frame so it follows hand rotation.
    const flexAxis = frame.forward.clone().cross(frame.palmar).normalize();
    const qFlex = new THREE.Quaternion().setFromAxisAngle(flexAxis, flex * LIMITS.wrist.carpalShare);
    const qDev = new THREE.Quaternion().setFromAxisAngle(frame.palmar, deviation * LIMITS.wrist.carpalShare);
    const qTwist = new THREE.Quaternion().setFromAxisAngle(this.forearmDir, this.pronation);
    const qBend = qTwist.clone().multiply(qDev).multiply(qFlex);

    return {
      points,
      wrist: {
        bend: around(points[0], qBend),
        twist: around(points[0], qTwist),
        forearmDir: this.forearmDir.clone(),
        flex, deviation, pronation: this.pronation, hasElbow,
      },
      stable: hasElbow && gap <= 100,
    };
  }
}
