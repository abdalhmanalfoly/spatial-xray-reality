import * as THREE from 'three';
import { LIMITS, type WristPose } from './handConstraints';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** Tracking-to-bone map: name, landmark from, landmark to (-1 = rigid with palm, -2 = forearm), rest centroid in arm.glb. */
export const BONES: [string, number, number, number, number, number][] = [
  ['thumb metacarpal', 1, 2, -.085, .13, -.002], ['thumb proximal', 2, 3, -.099, .097, -.004], ['thumb distal', 3, 4, -.103, .072, -.013],
  ['index metacarpal', 0, 5, -.065, .108, 0], ['index proximal', 5, 6, -.069, .054, -.007], ['index middle', 6, 7, -.072, .025, -.021], ['index distal', 7, 8, -.073, .009, -.034],
  ['middle metacarpal', 0, 9, -.046, .112, 0], ['middle proximal', 9, 10, -.043, .057, -.007], ['middle middle', 10, 11, -.039, .025, -.021], ['middle distal', 11, 12, -.037, .008, -.037],
  ['ring metacarpal', 0, 13, -.029, .117, -.001], ['ring proximal', 13, 14, -.019, .069, -.006], ['ring middle', 14, 15, -.011, .04, -.019], ['ring distal', 15, 16, -.008, .025, -.035],
  ['little metacarpal', 0, 17, -.015, .124, -.002], ['little proximal', 17, 18, .002, .086, -.007], ['little middle', 18, 19, .011, .064, -.018], ['little distal', 19, 20, .015, .05, -.032],
  ...([[-.061, .149, -.001], [-.069, .152, -.004], [-.057, .162, -.003], [-.039, .165, -.002], [-.033, .159, -.011], [-.032, .16, -.004], [-.034, .152, -.004], [-.05, .153, .001]] as const)
    .map(([x, y, z], i) => [`carpal ${i + 1}`, -1, -1, x, y, z] as [string, number, number, number, number, number]),
  ['radius', -2, -2, -.057, .278, .004], ['ulna', -2, -2, -.032, .289, .009],
];
/** Splits a mesh into connected pieces (vertices welded by position). Attributes are copied unchanged. */
export function split(g: THREE.BufferGeometry, offset: THREE.Vector3) {
  const p = g.attributes.position, index = g.index!.array, ids = new Map<string, number>(), parent: number[] = [];
  const weld = Array.from({ length: p.count }, (_, i) => {
    const k = `${p.getX(i).toFixed(5)},${p.getY(i).toFixed(5)},${p.getZ(i).toFixed(5)}`;
    if (!ids.has(k)) { ids.set(k, parent.length); parent.push(parent.length); }
    return ids.get(k)!;
  });
  const find = (x: number) => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
  for (let i = 0; i < index.length; i += 3) { const a = find(weld[index[i]]); for (const j of [1, 2]) parent[find(weld[index[i + j]])] = a; }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < index.length; i++) { const r = find(weld[index[i]]); (groups.get(r) ?? groups.set(r, []).get(r)!).push(index[i]); }
  return [...groups.values()].map(list => {
    const part = new THREE.BufferGeometry();
    for (const name in g.attributes) part.setAttribute(name, g.attributes[name]);
    part.setIndex(list);
    const box = new THREE.Box3(), v = V();
    for (const i of list) box.expandByPoint(v.fromBufferAttribute(p, i));
    return { geometry: part, box: box.translate(offset), offset };
  });
}
export type Piece = ReturnType<typeof split>[number];
/** Each table entry takes the piece whose centre is nearest. */
export function classify(pieces: Piece[]) {
  return BONES.map(([name, from, to, x, y, z]) => {
    const want = V(x, y, z), c = V();
    const piece = pieces.reduce((a, b) => a.box.getCenter(c).distanceTo(want) <= b.box.getCenter(c).distanceTo(want) ? a : b);
    if (piece.box.getCenter(c).distanceTo(want) > .004) throw new Error(`arm model: ${name} not found`);
    // rest axis runs from the end nearer the wrist (higher y) to the far end
    const p = piece.geometry.attributes.position, h = piece.box.max.y - piece.box.min.y;
    const end = (keep: (y: number) => boolean) => {
      const sum = V(), v = V(); let n = 0;
      for (const i of piece.geometry.index!.array) { v.fromBufferAttribute(p, i).add(piece.offset); if (keep(v.y)) { sum.add(v); n++; } }
      return sum.divideScalar(n);
    };
    return { name, from, to, piece, a: end(q => q >= piece.box.max.y - h * .12), b: end(q => q <= piece.box.min.y + h * .12), c: piece.box.getCenter(V()) };
  });
}
export type Bone = ReturnType<typeof classify>[number];
const basis = (dir: THREE.Vector3, normal: THREE.Vector3) => {
  const y = dir.clone().normalize(), z = normal.clone().addScaledVector(y, -normal.dot(y)).normalize();
  return new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z);
};
const palmNormal = (w: THREE.Vector3, i: THREE.Vector3, m: THREE.Vector3, l: THREE.Vector3) => i.clone().sub(l).cross(m.clone().sub(w)).normalize();
const around = (origin: THREE.Vector3, q: THREE.Quaternion) =>
  new THREE.Matrix4().makeTranslation(origin).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
    .multiply(new THREE.Matrix4().makeTranslation(origin.clone().negate()));

interface RestCache {
  ends: THREE.Vector3[]; wrist: THREE.Vector3; m: THREE.Vector3; rn: THREE.Vector3;
  up: THREE.Vector3; invRest: THREE.Matrix4[]; a: THREE.Vector3[]; b: THREE.Vector3[];
  rest: THREE.Vector3[];
}
const caches = new WeakMap<Bone[], { false: RestCache; true: RestCache }>();
/** Precomputes the rest-pose vectors and basis inverses once per asset, not per frame. */
function restCache(bones: Bone[], mirror: boolean): RestCache {
  let pair = caches.get(bones);
  if (!pair) { pair = { false: build(bones, false), true: build(bones, true) }; caches.set(bones, pair); }
  return pair[String(mirror) as 'true' | 'false'];
}
function build(bones: Bone[], mirror: boolean): RestCache {
  const flip = (v: THREE.Vector3) => mirror ? V(-v.x, v.y, v.z) : v.clone();
  const ends = [5, 9, 17].map(n => flip(bones.find(b => b.to === n && b.name.endsWith('metacarpal'))!.b));
  const wrist = flip(bones.filter(b => b.from === -1).reduce((s, b) => s.add(b.c), V()).divideScalar(8));
  const [i, m, l] = ends;
  const rn = palmNormal(wrist, i, m, l);
  const up = m.clone().sub(wrist);
  const reflect = new THREE.Matrix4().makeScale(mirror ? -1 : 1, 1, 1);
  return {
    ends, wrist, m, rn, up,
    invRest: bones.map(b => basis(flip(b.b).sub(flip(b.a)), rn).transpose()
      .multiply(new THREE.Matrix4().makeTranslation(flip(b.a).clone().negate())).multiply(reflect)),
    a: bones.map(b => flip(b.a)), b: bones.map(b => flip(b.b)),
    rest: bones.map(b => flip(b.b).sub(flip(b.a))),
  };
}

/** One matrix per bone from 21 world points. The asset is a RIGHT arm; the on-screen view is mirrored,
 *  so a physical Right hand looks like a left hand and needs the reflected asset.
 *  An optional `wrist` pose replaces the simple elbow bend with smooth carpal/forearm articulation. */
export function fitHand(bones: Bone[], pts: THREE.Vector3[], mirror: boolean, elbow?: THREE.Vector3, wrist?: WristPose): THREE.Matrix4[] {
  const r = restCache(bones, mirror);
  const tn = palmNormal(pts[0], pts[5], pts[9], pts[17]);
  const s = pts[9].distanceTo(pts[0]) / r.m.distanceTo(r.wrist);
  const tUp = pts[9].clone().sub(pts[0]);
  const turn = basis(tUp, tn).multiply(basis(r.up, r.rn).transpose());
  const palm = (v: THREE.Vector3) => v.clone().sub(r.wrist).applyMatrix4(turn).multiplyScalar(s).add(pts[0]);
  const place = (i: number, ta: THREE.Vector3, tb: THREE.Vector3, stretch = true) => {
    const rest = r.rest[i], goal = tb.clone().sub(ta);
    const k = stretch ? THREE.MathUtils.clamp(goal.length() / rest.length(), s * .7, s * 1.3) : s;
    return new THREE.Matrix4().makeTranslation(ta).multiply(basis(goal, tn)).multiply(new THREE.Matrix4().makeScale(s, k, s))
      .multiply(r.invRest[i]);
  };
  const forearmDir = wrist?.hasElbow ? wrist.forearmDir : elbow ? elbow.clone().sub(pts[0]).normalize() : tUp.clone().normalize().negate();
  return bones.map((b, i) => {
    const a = r.a[i], z = r.b[i];
    if (b.from >= 0) return place(i, b.from === 0 ? palm(a) : pts[b.from], pts[b.to]);
    if (b.from === -1) {
      const m = place(i, palm(a), palm(z), false);
      if (wrist) return wrist.bend.clone().multiply(m);
      if (!elbow) return m;
      const bend = new THREE.Quaternion().setFromUnitVectors(tUp.clone().normalize().negate(), forearmDir);
      return around(pts[0], new THREE.Quaternion().slerp(bend, LIMITS.wrist.carpalShare)).multiply(m);
    }
    const start = palm(z), len = a.distanceTo(z) * s;
    const m = place(i, start, start.clone().addScaledVector(forearmDir, len), false);
    return wrist ? wrist.twist.clone().multiply(m) : m;
  });
}
const rad = THREE.MathUtils.degToRad;
/** Rebuilds each finger as a connected chain with bone lengths kept: PIP/DIP bend only as hinges within limits. */
export function constrain(pts: THREE.Vector3[]) {
  const out = pts.map(p => p.clone()), n = palmNormal(pts[0], pts[5], pts[9], pts[17]);
  for (const m of [5, 9, 13, 17]) {
    let dir = pts[m + 1].clone().sub(pts[m]).normalize();
    // hinge axis across the finger; positive rotation curls towards the palm
    const axis = pts[m].clone().sub(pts[0]).normalize().cross(n).normalize();
    for (const [j, max] of [[m + 1, 110], [m + 2, 90]]) {
      const want = pts[j + 1].clone().sub(pts[j]), len = want.length();
      want.addScaledVector(axis, -want.dot(axis)).normalize();
      const flat = dir.clone().addScaledVector(axis, -dir.dot(axis)).normalize();
      let bend = Math.atan2(flat.clone().cross(want).dot(axis), flat.dot(want));
      // a fold past straight back is read as a full curl, never as hyperextension
      if (bend < rad(-90)) bend = rad(max);
      dir = flat.applyAxisAngle(axis, THREE.MathUtils.clamp(bend, rad(-10), rad(max)));
      out[j + 1].copy(out[j]).addScaledVector(dir, len);
    }
  }
  return out;
}
/** Upper-face anchors: face-mesh index -> point on skull.glb (model units).
 *  Calibrated against the supplied asset: orbit rims y≈0.275, glabella y≈0.315/z≈0.202,
 *  zygomatic arches y≈0.225/x≈±0.115, forehead y≈0.385/z≈0.185, nasal spine y≈0.20/z≈0.222.
 *  Jaw/chin landmarks are excluded from the rigid cranium fit so the mandible can articulate. */
export const ANCHORS: [number, number, number, number][] = [
  [33, .092, .275, .135], [263, -.092, .275, .135],          // lateral orbital rims (outer eye corners)
  [133, .032, .275, .185], [362, -.032, .275, .185],        // medial orbital rims (inner eye corners)
  [168, 0, .315, .202], [10, 0, .385, .185],                // glabella, forehead
  [2, 0, .20, .222],                                         // nasal spine (soft nose tip projects beyond bone)
  [116, .115, .225, .145], [345, -.115, .225, .145],        // zygomatic / cheekbones
  [234, .15, .21, .02], [454, -.15, .21, .02],              // temporal / side face
];
/** Relative trust in each anchor: eye sockets and cheekbones dominate, the nose tip is soft tissue. */
export const ANCHOR_WEIGHTS: Record<number, number> = {
  33: 1.5, 263: 1.5, 133: 1.2, 362: 1.2, 168: 1.4, 10: 1.2,
  2: 0.4, 116: 1.0, 345: 1.0, 234: 0.7, 454: 0.7,
};
/** Weighted least-squares similarity transform with robust reweighting (polar decomposition).
 *  Zero-residual inputs (including all existing synthetic fixtures) recover the exact transform. */
export function fitSkull(p: (i: number) => THREE.Vector3, weights?: (i: number) => number) {
  const w = ANCHORS.map(a => Math.max(1e-4, weights ? weights(a[0]) : ANCHOR_WEIGHTS[a[0]] ?? 1));
  const src = ANCHORS.map(a => V(a[1], a[2], a[3]));
  const dst = ANCHORS.map(a => p(a[0]).clone());
  const mean = (l: THREE.Vector3[]) => {
    const sum = V(), total = w.reduce((s, x) => s + x, 0);
    l.forEach((v, k) => sum.addScaledVector(v, w[k]));
    return sum.divideScalar(total);
  };
  let cs = mean(src), cd = mean(dst);
  const solve = (ws: number[]) => {
    cs = V(); cd = V(); const total = ws.reduce((s, x) => s + x, 0);
    src.forEach((v, k) => cs.addScaledVector(v, ws[k])); cs.divideScalar(total);
    dst.forEach((v, k) => cd.addScaledVector(v, ws[k])); cd.divideScalar(total);
    const h = Array(9).fill(0); let norm = 0;
    src.forEach((s, k) => {
      const a = s.clone().sub(cs).toArray(), b = dst[k].clone().sub(cd).toArray();
      norm += ws[k] * (a[0] ** 2 + a[1] ** 2 + a[2] ** 2);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) h[r * 3 + c] += ws[k] * b[r] * a[c];
    });
    const H = new THREE.Matrix3().set(...h as [number, number, number, number, number, number, number, number, number]);
    const R = H.clone().multiplyScalar(1 / Math.cbrt(Math.abs(H.determinant()) || 1));
    for (let k = 0; k < 20; k++) {
      const t = R.clone().invert().transpose();
      R.elements.forEach((x, i) => R.elements[i] = (x + t.elements[i]) / 2);
    }
    const scale = R.elements.reduce((sum, x, i) => sum + x * H.elements[i], 0) / (norm || 1);
    return { R, scale, norm };
  };
  let ws = w.slice(), fit = solve(ws);
  for (let iter = 0; iter < 2; iter++) {
    const { R, scale } = fit;
    const residuals = src.map((s, k) => s.clone().sub(cs).multiplyScalar(scale).applyMatrix3(R).add(cd).distanceTo(dst[k]));
    const median = [...residuals].sort((a, b) => a - b)[residuals.length >> 1] || 1e-3;
    const tau = Math.max(median * 2.5, 1e-4);
    ws = w.map((wk, k) => wk / (1 + (residuals[k] / tau) ** 2));
    fit = solve(ws);
  }
  const { R, scale } = fit;
  return new THREE.Matrix4().setFromMatrix3(R).scale(V(scale, scale, scale))
    .setPosition(cd.sub(cs.clone().applyMatrix3(R).multiplyScalar(scale)));
}
/** Separates the mandible (second largest piece) and the lower teeth from the cranium. */
export function splitJaw(pieces: Piece[]) {
  const bySize = [...pieces].sort((a, b) => b.geometry.index!.count - a.geometry.index!.count);
  const isJaw = (p: Piece) => p === bySize[1] || (p !== bySize[0] && p.box.max.y < .115);
  return { cranium: pieces.filter(p => !isJaw(p)), jaw: pieces.filter(isJaw) };
}
/** Temporal mandibular condyles measured from skull.glb (mandible hinges at y≈0.205, z≈-0.02). */
export const HINGE = V(0, .205, -.02);
export const jawAngle = (lipGap: number, faceHeight: number) => THREE.MathUtils.clamp((lipGap / faceHeight - .02) * 1.6, 0, .45);
export const jawMatrix = (angle: number) => new THREE.Matrix4().makeTranslation(HINGE)
  .multiply(new THREE.Matrix4().makeRotationX(angle)).multiply(new THREE.Matrix4().makeTranslation(HINGE.clone().negate()));
