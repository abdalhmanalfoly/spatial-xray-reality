import { isTracked } from '../core/coords';
import { CONNECTIONS } from '../core/skeleton';
import type { Landmark } from '../core/types';
import type { Point } from '../gestures/GestureController';
import { cameraToView, worldToView } from '../spatial/mapping';
/** The window as currently rendered: centre, size and rotation about y. */
export interface Frame { x: number; y: number; z: number; w: number; h: number; yaw: number }
export type Region = 'head' | 'torso' | 'arms' | 'legs';
export interface Mapping {
  status: 'lost' | 'outside' | 'visible';
  segments: [Depth, Depth][]; joints: Depth[]; regions: Region[]; uncertain: number;
}
/** z is the model's estimate, not a measurement. */
export type Depth = Point & { z?: number };
export function frameCorners(f: Frame, aspect: number): Point[] {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
    const lx = sx * f.w / 2;
    return worldToView(f.x + lx * Math.cos(f.yaw), f.y + sy * f.h / 2, f.z - lx * Math.sin(f.yaw), aspect);
  });
}
/** Cyrus-Beck: the part of segment a-b inside a convex polygon of either winding, or null. */
export function clipSegment(a: Depth, b: Depth, poly: Point[]): [Depth, Depth] | null {
  const area = poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p.x * q.y - q.x * p.y; }, 0);
  const side = Math.sign(area);
  let t0 = 0, t1 = 1;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const dist = (r: Point) => side * ((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
    const da = dist(a), db = dist(b);
    if (da < 0 && db < 0) return null;
    if (da < 0) t0 = Math.max(t0, da / (da - db));
    else if (db < 0) t1 = Math.min(t1, da / (da - db));
  }
  const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
    z: a.z === undefined ? undefined : a.z + ((b.z ?? a.z) - a.z) * t });
  return t0 <= t1 ? [at(t0), at(t1)] : null;
}
const regionOf = (a: number, b: number): Region => {
  const hi = Math.max(a, b);
  if (hi <= 10) return 'head';
  if ([a, b].every(i => [11, 12, 23, 24].includes(i))) return 'torso';
  return hi <= 22 ? 'arms' : 'legs';
};
export class BodyRegionMapper {
  map(body: Landmark[], frame: Frame, aspect: number, links = CONNECTIONS): Mapping {
    const poly = frameCorners(frame, aspect);
    const view = body.map(p => isTracked(p) ? { ...cameraToView(p.x, p.y), z: p.z } : null);
    const segments: [Depth, Depth][] = [], regions = new Set<Region>();
    for (const [a, b] of links) {
      const p = view[a], q = view[b];
      const part = p && q && clipSegment(p, q, poly);
      if (part) { segments.push(part); regions.add(regionOf(a, b)); }
    }
    const joints = view.filter((p): p is Point & { z: number } => !!p && !!clipSegment(p, p, poly));
    return {
      status: !view.some(Boolean) ? 'lost' : segments.length || joints.length ? 'visible' : 'outside',
      segments, joints, regions: [...regions], uncertain: view.filter(p => !p).length,
    };
  }
}
