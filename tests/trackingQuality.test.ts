import { describe, expect, it } from 'vitest';
import { faceQuality, faceToWorld, FaceStabilizer } from '../src/anatomy/faceTracking';
import { HandQualityMonitor, handQuality } from '../src/anatomy/trackingQuality';
import { syntheticFace, syntheticHand } from '../src/validation/synthetic';

const ASPECT = 16 / 9;
describe('face tracking quality and graceful loss', () => {
  const face = syntheticFace({ scale: 2.5 }, ASPECT)!;
  const world = faceToWorld(face, 0, ASPECT);
  it('reports stable for complete, steady landmarks', () => {
    const q = faceQuality(face, world, world, 0, false);
    expect(q.status).toBe('stable');
    expect(q.inFrame).toBe(478);
    expect(q.detail).toContain('478/478');
  });
  it('degrades with dropped landmarks and jitter, then becomes unavailable', () => {
    const dropped = syntheticFace({ drop: 12 }, ASPECT)!;
    expect(faceQuality(dropped, faceToWorld(dropped, 0, ASPECT), null, 0).status).toBe('unstable');
    const noisy = syntheticFace({ scale: 2.5, noise: 0.006 }, ASPECT)!;
    expect(faceQuality(noisy, faceToWorld(noisy, 0, ASPECT), world, 0).status).toBe('unstable');
    const severe = syntheticFace({ scale: 2.5, noise: 0.02 }, ASPECT)!;
    expect(faceQuality(severe, faceToWorld(severe, 0, ASPECT), world, 0).status).toBe('unavailable');
    expect(faceQuality(null, [], null, 0).status).toBe('unavailable');
    expect(faceQuality(face, world, null, 10).status).toBe('unavailable'); // poor skull fit residual
    expect(faceQuality(face, world, world, 0, true).status).toBe('unavailable');
  });
  it('holds a briefly lost face as unstable and recovers without snapping', () => {
    const s = new FaceStabilizer();
    const first = s.apply(face, 0, ASPECT, 1000);
    expect(first.feedback.status).toBe('stable');
    const held = s.apply(null, 0, ASPECT, 1200);
    expect(held.stale).toBe(true);
    expect(held.feedback.status).toBe('unstable');
    expect(held.world.length).toBe(478);
    const gone = s.apply(null, 0, ASPECT, 1400);
    expect(gone.stale).toBe(false);
    expect(gone.data).toBeNull();
    const back = s.apply(face, 0, ASPECT, 1500);
    expect(back.feedback.status).toBe('stable');
    expect(back.world[10].distanceTo(first.world[10])).toBeLessThan(0.2);
  });
});

describe('hand tracking quality', () => {
  it('classifies complete, steady hands as stable and reports measured details', () => {
    const h = syntheticHand({ side: 'Right', scale: 2.5 }, ASPECT)!;
    const q = handQuality(h, h.landmarks, ASPECT, false);
    expect(q.status).toBe('stable');
    expect(q.inFrame).toBe(21);
    expect(q.detail).toContain('21/21');
    expect(q.jitterRatio).toBeLessThan(0.09);
  });
  it('degrades on jitter, stale holds and missing hands', () => {
    const h = syntheticHand({ side: 'Right', scale: 2.5 }, ASPECT)!;
    const prev = syntheticHand({ side: 'Right', scale: 2.5, noise: 0.02 }, ASPECT)!;
    expect(handQuality(h, prev.landmarks, ASPECT, false).status).toBe('unstable');
    expect(handQuality(h, h.landmarks, ASPECT, true).status).toBe('unavailable');
    expect(handQuality(undefined, null, ASPECT, false).status).toBe('unavailable');
    const m = new HandQualityMonitor();
    expect(m.check(0, h, ASPECT).status).toBe('stable');
    expect(m.check(0, { ...h, stale: true }, ASPECT).status).toBe('unavailable');
    expect(m.check(0, h, ASPECT).status).toBe('stable');
  });
});
