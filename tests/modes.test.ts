import { describe, expect, it } from 'vitest';
import { StableBody } from '../src/core/stability';
import { needsFace, partsFor, rotate, type Input } from '../src/xray/modes';
import { BodyRegionMapper } from '../src/xray/BodyRegionMapper';

const p = (x = 0.5, visibility = 1, z = 0) => ({ x, y: 0.5, z, visibility });
/** Synthetic fixtures. */
const input: Input = { body: Array(33).fill(p()), hands: [{ side: 'Left', score: 1, stale: false, landmarks: Array(21).fill(p()) }],
  face: { points: Array(478).fill(p()), mesh: [[0, 1], [1, 2]], contours: [[0, 1]] } };
const window_ = { x: 0, y: 0, z: 0, w: 2, h: 2, yaw: 0 };
describe('modes', () => {
  it('selects the right parts for each mode', () => {
    const count = (['body', 'hand', 'face', 'structure', 'combined'] as const).map(m => partsFor(m, input).length);
    expect(count).toEqual([1, 1, 1, 1, 3]);
    expect([needsFace('body'), needsFace('hand'), needsFace('face')]).toEqual([false, false, true]);
  });
  it('copes with missing face and body', () => expect(partsFor('combined', { body: [], hands: [], face: null })).toEqual([]));
  it('keeps estimated depth through clipping', () => {
    const m = new BodyRegionMapper().map([p(0.5, 1, 0), p(0.05, 1, 1)], window_, 1, [[0, 1]]);
    expect(m.segments[0][1].z).toBeGreaterThan(0);
    expect(m.segments[0][1].z).toBeLessThan(1);
  });
  it('leaves points alone at angle 0 and turns them otherwise', () => {
    const pts = [p(0.4, 1, -0.1), p(0.6, 1, 0.1)];
    expect(rotate(pts, 0)).toBe(pts);
    expect(rotate(pts, 0.5)[0].x).not.toBeCloseTo(0.4);
  });
  it('clips a face-mesh-sized part quickly', () => {
    const links = Array.from({ length: 2600 }, (_, i) => [i % 478, (i + 1) % 478] as const);
    const mapper = new BodyRegionMapper(), t0 = performance.now();
    for (let i = 0; i < 100; i++) mapper.map(input.face!.points, window_, 1, links);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
describe('stable body', () => {
  it('does not flicker near the threshold', () => {
    const s = new StableBody(), seen = [0.7, 0.45, 0.3, 0.55, 0.65].map((v, i) => s.apply([p(0.5, v)], i * 33)[0].visibility >= 0.5);
    expect(seen).toEqual([true, true, false, false, true]);
  });
  it('holds briefly, drops, then recovers', () => {
    const s = new StableBody(); s.apply([p()], 1000);
    expect(s.apply([], 1100)).toHaveLength(1);
    expect(s.apply([], 1300)).toEqual([]);
    expect(s.apply([p()], 1400)).toHaveLength(1);
  });
});
