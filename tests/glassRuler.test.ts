import { describe, expect, it } from 'vitest';
import { CM_PER_UNIT, RULER_PAD, rulerLayout } from '../src/spatial/GlassRuler';

describe('approximate centimeter markings on the XR glass', () => {
  it('labels 0 cm, 5 cm, 10 cm with major and minor ticks aligned to the glass edges', () => {
    const w = 2.4, h = 1.5, l = rulerLayout(w, h);
    const hLabels = l.horizontal.filter(t => t.label).map(t => t.label);
    const vLabels = l.vertical.filter(t => t.label).map(t => t.label);
    expect(hLabels).toContain('0 cm');
    expect(hLabels).toContain('5 cm');
    expect(hLabels).toContain('10 cm');
    expect(vLabels).toContain('5 cm');
    expect(vLabels).toContain('10 cm');
    expect(l.horizontal.some(t => !t.major)).toBe(true);
    expect(l.vertical.some(t => !t.major)).toBe(true);
    expect(l.horizontal.every(t => Math.abs(t.y1 - (-h / 2 + RULER_PAD)) < 1e-6)).toBe(true);
    expect(l.vertical.every(t => Math.abs(t.x1 - (-w / 2 + RULER_PAD)) < 1e-6)).toBe(true);
    expect(l.horizontal[1].x1 - l.horizontal[0].x1).toBeCloseTo(.01 * CM_PER_UNIT, 6); // 1 cm per minor tick
    expect(l.widthCm).toBeCloseTo((w - 2 * RULER_PAD) * CM_PER_UNIT, 6);
    expect(l.heightCm).toBeCloseTo((h - 2 * RULER_PAD) * CM_PER_UNIT, 6);
  });
  it('updates ticks and labels when the glass dimensions change', () => {
    const small = rulerLayout(2.4, 1.5), large = rulerLayout(3.5, 2.1);
    expect(large.horizontal.length).toBeGreaterThan(small.horizontal.length);
    expect(large.vertical.length).toBeGreaterThan(small.vertical.length);
    expect(large.horizontal.map(t => t.label)).toContain('20 cm');
    expect(large.vertical.map(t => t.label)).toContain('15 cm');
    expect(small.horizontal[0].x1).toBeCloseTo(-2.4 / 2 + RULER_PAD, 6);
    expect(large.horizontal[0].x1).toBeCloseTo(-3.5 / 2 + RULER_PAD, 6);
    expect(small.vertical[0].y1).toBeCloseTo(-1.5 / 2 + RULER_PAD, 6);
    expect(large.vertical[0].y1).toBeCloseTo(-2.1 / 2 + RULER_PAD, 6);
    // Consistent mapping regardless of glass size: 5 cm is always 0.5 world units apart.
    for (const l of [small, large]) {
      const a = l.horizontal.find(t => t.label === '5 cm')!;
      const b = l.horizontal.find(t => t.label === '10 cm')!;
      expect(b.x1 - a.x1).toBeCloseTo(5 / CM_PER_UNIT, 6);
    }
  });
});
