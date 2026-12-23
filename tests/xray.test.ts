import { describe, expect, it } from 'vitest';
import type { Landmark } from '../src/core/types';
import { viewToWorld } from '../src/spatial/mapping';
import { BodyRegionMapper, clipSegment, type Frame } from '../src/xray/BodyRegionMapper';

const mapper = new BodyRegionMapper(), ASPECT = 16 / 9;
/** Synthetic fixture: only the listed landmarks are confident. */
const body = (set: Record<number, [number, number]>, visibility = 0.9): Landmark[] =>
  Array.from({ length: 33 }, (_, i) => ({ x: set[i]?.[0] ?? 0.5, y: set[i]?.[1] ?? 0.5, z: 0, visibility: set[i] ? visibility : 0 }));
const frame = (x = 0, w = 2, h = 2, yaw = 0): Frame => ({ x, y: 0, z: 0, w, h, yaw });
const torso = body({ 11: [0.55, 0.45], 12: [0.45, 0.45], 23: [0.54, 0.6], 24: [0.46, 0.6] });
const square = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

describe('clipping', () => {
  it('cuts a crossing segment at both edges, in either winding', () => {
    for (const poly of [square, [...square].reverse()])
      expect(clipSegment({ x: -1, y: 0.5 }, { x: 2, y: 0.5 }, poly)).toEqual(
        [{ x: expect.closeTo(0), y: 0.5 }, { x: expect.closeTo(1), y: 0.5 }]);
  });
  it('rejects an outside segment', () => expect(clipSegment({ x: 2, y: 0 }, { x: 3, y: 1 }, square)).toBeNull());
});
describe('region mapping', () => {
  it('finds the torso', () => expect(mapper.map(torso, frame(), ASPECT)).toMatchObject({ status: 'visible', regions: ['torso'] }));
  it('reports outside when the window moves away, and returns', () => {
    expect(mapper.map(torso, frame(3, 1), ASPECT)).toMatchObject({ status: 'outside', segments: [], joints: [] });
    expect(mapper.map(torso, frame(), ASPECT).status).toBe('visible');
  });
  it('shows part of a limb', () => {
    const arm = body({ 11: [0.5, 0.5], 13: [0.05, 0.5] });
    const m = mapper.map(arm, frame(0, 1), ASPECT);
    expect(m.joints).toHaveLength(1);
    const end = viewToWorld(m.segments[0][1].x, 0.5, 0, ASPECT);
    expect(end.x).toBeCloseTo(0.5);
  });
  it('hides low-confidence and lost bodies', () => {
    expect(mapper.map(body({ 11: [0.5, 0.5] }, 0.2), frame(), ASPECT).status).toBe('lost');
    expect(mapper.map([], frame(), ASPECT).status).toBe('lost');
  });
  it('mirrors the camera', () => expect(mapper.map(body({ 11: [0.4, 0.5] }), frame(), ASPECT).joints[0].x).toBeCloseTo(0.6));
  it('follows body movement with a still window', () => {
    const at = (x: number) => mapper.map(body({ 11: [x, 0.5] }), frame(), ASPECT).joints[0].x;
    expect(at(0.45) - at(0.55)).toBeCloseTo(0.1);
  });
  it('handles a tilted window', () => expect(mapper.map(torso, frame(0, 2, 2, 0.4), ASPECT).status).toBe('visible'));
  it('maps 5000 frames quickly', () => {
    const t0 = performance.now();
    for (let i = 0; i < 5000; i++) mapper.map(torso, frame(), ASPECT);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});
