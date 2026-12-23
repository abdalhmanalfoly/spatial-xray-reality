import { LANDMARK_COUNT, VISIBLE, type Landmark } from './types';
const unit = (v: number | undefined) => Number.isFinite(v) ? Math.min(1, Math.max(0, v!)) : 0;
/** Returns [] for a malformed pose. x,y are not clamped: off-frame points stay off-frame. */
export function normalize(raw: ReadonlyArray<Partial<Landmark>>): Landmark[] {
  if (raw.length !== LANDMARK_COUNT) return [];
  return raw.map(p => {
    const ok = Number.isFinite(p.x) && Number.isFinite(p.y);
    return { x: ok ? p.x! : 0, y: ok ? p.y! : 0, z: Number.isFinite(p.z) ? p.z! : 0, visibility: ok ? unit(p.visibility) : 0 };
  });
}
export const isTracked = (p: Landmark) =>
  p.visibility >= VISIBLE && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
/** Image space to a y-up orthographic space spanning 0..1. */
export const toScene = (p: Landmark): [number, number] => [p.x, 1 - p.y];
/** Mean visibility of shoulders, elbows, wrists, hips, knees, ankles. */
export const confidence = (l: Landmark[]) => {
  const ids = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  return l.length ? ids.reduce((s, i) => s + l[i].visibility, 0) / ids.length : 0;
};
