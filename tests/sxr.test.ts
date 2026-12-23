import { describe, expect, it, vi } from 'vitest';
import { CameraManager, cameraError } from '../src/camera/CameraManager';
import { isTracked, normalize, toScene } from '../src/core/coords';
import { CONNECTIONS } from '../src/core/skeleton';
import { Smoother } from '../src/core/smoothing';
import { statusFor } from '../src/app/status';

const point = (x = 0.5, visibility = 0.9) => ({ x, y: 0.25, z: 0, visibility });
const fake = () => {
  const stop = vi.fn();
  return { stop, stream: { getTracks: () => [{ stop }] } as unknown as MediaStream };
};
const media = (get: () => Promise<MediaStream>) => ({ getUserMedia: get, enumerateDevices: async () => [] });

describe('camera lifecycle (simulated)', () => {
  it('stops tracks on stop', async () => {
    const f = fake(), c = new CameraManager(media(async () => f.stream));
    await c.start(); c.stop();
    expect(f.stop).toHaveBeenCalledOnce();
  });
  it('releases a stream that arrives after stop', async () => {
    const f = fake(); let done!: (s: MediaStream) => void;
    const c = new CameraManager(media(() => new Promise(r => { done = r; })));
    const pending = c.start(); c.stop(); done(f.stream);
    expect(await pending).toBeNull();
    expect(f.stop).toHaveBeenCalledOnce();
  });
  it('explains permission denial', async () => {
    const c = new CameraManager(media(async () => { throw Object.assign(new Error(), { name: 'NotAllowedError' }); }));
    expect(cameraError(await c.start().catch(e => e))).toMatch(/denied/);
  });
});
describe('landmarks and coordinates', () => {
  it('rejects a wrong count and hides invalid values', () => {
    expect(normalize([point()])).toEqual([]);
    const l = normalize([...Array(32).fill(point()), { x: NaN, y: 0, visibility: 2 }]);
    expect(l[32].visibility).toBe(0);
  });
  it('treats off-frame points as lost', () => expect(isTracked(point(1.2))).toBe(false));
  it('flips y for the scene', () => expect(toScene(point())).toEqual([0.5, 0.75]));
});
describe('skeleton', () => {
  it('has unique, in-range connections', () => {
    expect(CONNECTIONS.every(([a, b]) => a !== b && a >= 0 && b >= 0 && a < 33 && b < 33)).toBe(true);
    expect(new Set(CONNECTIONS.map(c => [...c].sort().join())).size).toBe(CONNECTIONS.length);
  });
});
describe('smoothing, loss and recovery (simulated)', () => {
  it('reduces a small jump', () => {
    const s = new Smoother(); s.apply([point(0.5)], 1000);
    const x = s.apply([point(0.52)], 1033)[0].x;
    expect(x).toBeGreaterThan(0.5); expect(x).toBeLessThan(0.52);
  });
  it('does not drag a recovered point from its old position', () => {
    const s = new Smoother(); s.apply([point(0.1)], 1000);
    s.apply([point(0.1, 0)], 1033);
    expect(s.apply([point(0.9)], 1066)[0].x).toBe(0.9);
  });
  it('switches status on loss and recovery', () =>
    expect([statusFor(33, 0.9), statusFor(0, 0), statusFor(33, 0.8)]).toEqual(['tracking', 'searching', 'tracking']));
});
