import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DEFAULTS } from '../src/spatial/SpatialScene';
import { PALETTE, material } from '../src/anatomy/xrayMaterial';
import { RANGES, SCAN, reveal, scanVolume } from '../src/anatomy/volume';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

describe('default slice thickness and scan behavior', () => {
  it('defaults the Slice Thickness control and scan shader to exactly 1', () => {
    expect(SCAN.band).toBe(1);
    expect(DEFAULTS.volume.band).toBe(1);
    const slider = RANGES.find(([k]) => k === 'band')!;
    expect(slider[0]).toBe('band');
    expect(slider[3]).toBe(1); // max allows exactly 1
    expect(slider[4]).toBeLessThanOrEqual(1); // step divides 1
  });
  it('reveals the full volume at band 1 and narrows the sweep as band decreases', () => {
    const v = scanVolume(SCAN, new THREE.Matrix4(), 2.4, 1.5, .1);
    const ahead = V(0, .6, 0), behind = V(0, -.6, 0);
    expect(reveal(ahead, v, SCAN.band, SCAN.trail)).toBe(1);
    expect(reveal(behind, v, SCAN.band, SCAN.trail)).toBe(1);
    const thin = reveal(ahead, v, .2, SCAN.trail);
    expect(thin).toBe(0);
    expect(reveal(behind, v, .2, SCAN.trail)).toBeGreaterThan(.5);
  });
});

describe('dark black-violet bone appearance on the original geometry', () => {
  it('defines three coordinated dark effects without extra geometry or atlas textures', () => {
    // A. very dark base, B. deep dark-purple surface, C. subtle black-violet internal emission.
    expect(Math.max(...PALETTE.base.toArray())).toBeLessThan(.05);
    expect(PALETTE.surface.z).toBeGreaterThan(PALETTE.surface.x);
    expect(PALETTE.surface.x).toBeGreaterThan(PALETTE.surface.y);
    expect(Math.max(...PALETTE.surface.toArray())).toBeLessThan(.2);
    expect(PALETTE.emission.z).toBeGreaterThan(PALETTE.emission.x);
    expect(Math.max(...PALETTE.emission.toArray())).toBeLessThan(.15);
    expect(PALETTE.rim.z).toBeGreaterThan(PALETTE.rim.x);
  });
  it('implements all three effects in one shared material with scan masking and fade', () => {
    const a = material({ value: 1 }, { value: 0 }), b = material({ value: 0 }, { value: 0 });
    const f = a.fragmentShader;
    expect(f).toContain('precision highp float');
    expect(f).toContain('uBase'); expect(f).toContain('uSurface'); expect(f).toContain('uEmission');
    expect(f).toContain('uRim'); expect(f).toContain('uDepth'); expect(f).toContain('uShade');
    expect(f).toContain('uGlow'); expect(f).toContain('uAlpha'); expect(f).toContain('uOn');
    expect(f).toContain('uBand'); expect(f).toContain('uTrail');
    expect(f).not.toContain('uMap'); // no painted atlas blocks
    expect(a.uniforms.uBase).toBe(b.uniforms.uBase);
    expect(a.uniforms.uSurface).toBe(b.uniforms.uSurface);
    expect(a.uniforms.uEmission).toBe(b.uniforms.uEmission);
    expect(a.blending).toBe(THREE.AdditiveBlending);
    expect(a.depthWrite).toBe(false);
    expect(a.depthTest).toBe(false);
    expect(a.transparent).toBe(true);
    expect(a.side).toBe(THREE.DoubleSide);
    a.dispose(); b.dispose();
  });
});
