import { CONNECTIONS } from '../core/skeleton';
import { HAND_CONNECTIONS, type Hand } from '../core/hands';
import type { Landmark } from '../core/types';
export const MODES = { body: 'Body 3D skeleton', hand: 'Hand 3D skeleton', face: 'Face mesh',
  structure: 'Facial structure (landmark contours)', combined: 'Combined 3D tracking' };
export type Mode = keyof typeof MODES;
export type Links = ReadonlyArray<readonly [number, number]>;
export interface FaceData { points: Landmark[]; mesh: Links; contours: Links }
export interface Input { body: Landmark[]; hands: Hand[]; face: FaceData | null; world?: Landmark[] }
export interface Part { points: Landmark[]; links: Links; color: number; width: number; glow: number; joints: boolean }
export const needsFace = (m: Mode) => m === 'face' || m === 'structure' || m === 'combined';
export function partsFor(mode: Mode, { body, hands, face }: Input): Part[] {
  const parts: Part[] = [], all = mode === 'combined';
  const add = (points: Landmark[], links: Links, color: number, width: number, glow: number, joints: boolean) =>
    points.length && parts.push({ points, links, color, width, glow, joints });
  if (all || mode === 'body') add(body, CONNECTIONS, 0x5ff6ff, 0.025, 0.09, true);
  if (all || mode === 'hand') hands.forEach(h => add(h.landmarks, HAND_CONNECTIONS, 0x9dffb0, 0.015, 0.05, true));
  if (face && mode === 'face') add(face.points, face.mesh, 0x8a7cff, 0.004, 0, false);
  if (face && (all || mode === 'structure')) add(face.points, face.contours, 0xd69cff, 0.01, 0.03, false);
  return parts;
}
/** Turns the points about their centre using the model's ESTIMATED depth.
 *  Any angle other than 0 no longer lines up with the camera image. */
export function rotate(points: Landmark[], angle: number): Landmark[] {
  if (!angle || !points.length) return points;
  const mid = (k: 'x' | 'z') => points.reduce((s, p) => s + p[k], 0) / points.length;
  const cx = mid('x'), cz = mid('z'), c = Math.cos(angle), s = Math.sin(angle);
  return points.map(p => ({ ...p, x: cx + (p.x - cx) * c + (p.z - cz) * s,
    z: cz - (p.x - cx) * s + (p.z - cz) * c }));
}
