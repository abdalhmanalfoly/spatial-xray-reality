import * as THREE from 'three';
import { isTracked } from '../core/coords';
import type { Landmark } from '../core/types';
import { cameraToView, planeSize, viewToWorld } from '../spatial/mapping';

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
