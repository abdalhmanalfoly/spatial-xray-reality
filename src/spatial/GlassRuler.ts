import * as THREE from 'three';

/** Approximate visual reference only: 1 world unit of glass = 10 cm. Not a physical calibration. */
export const CM_PER_UNIT = 10;
export const RULER_PAD = 0.08;
export interface RulerTick { cm: number; major: boolean; x1: number; y1: number; x2: number; y2: number;
  label?: string; labelX?: number; labelY?: number }
export interface RulerLayout {
  horizontal: RulerTick[]; vertical: RulerTick[]; widthCm: number; heightCm: number; cmPerUnit: number;
}
/** Ticks and labels along the bottom (horizontal) and left (vertical) glass edges, in panel-local units. */
export function rulerLayout(w: number, h: number, cmPerUnit = CM_PER_UNIT, pad = RULER_PAD): RulerLayout {
  const horizontal: RulerTick[] = [], vertical: RulerTick[] = [];
  const left = -w / 2 + pad, bottom = -h / 2 + pad, right = w / 2 - pad, top = h / 2 - pad;
  const bottomY = bottom, leftX = left;
  for (let cm = 0; ; cm++) {
    const x = left + cm / cmPerUnit;
    if (x > right + 1e-6) break;
    const major = cm % 5 === 0;
    horizontal.push({ cm, major, x1: x, y1: bottomY, x2: x, y2: bottomY + (major ? .055 : .028),
      ...(major ? { label: `${cm} cm`, labelX: x + .012, labelY: bottomY + .088 } : {}) });
  }
  for (let cm = 0; ; cm++) {
    const y = bottom + cm / cmPerUnit;
    if (y > top + 1e-6) break;
    const major = cm % 5 === 0;
    // 0 cm is shown on the horizontal scale at the shared corner; skip it here to avoid overlap.
    const label = major && cm > 0 ? `${cm} cm` : undefined;
    vertical.push({ cm, major, x1: leftX, y1: y, x2: leftX + (major ? .055 : .028), y2: y,
      ...(label ? { label, labelX: leftX + .095, labelY: y + .024 } : {}) });
  }
  return { horizontal, vertical, widthCm: Math.max(0, (right - left) * cmPerUnit),
    heightCm: Math.max(0, (top - bottom) * cmPerUnit), cmPerUnit };
}

const MAX_TICKS = 120;
/** Draws the centimeter scales onto the existing glass panel; rebuilt only when glass size changes. */
export class GlassRuler {
  readonly group = new THREE.Group();
  private lines = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position',
      new THREE.BufferAttribute(new Float32Array(MAX_TICKS * 2 * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage)),
    new THREE.LineBasicMaterial({ color: 0xc4b5fd, transparent: true, opacity: .72, depthTest: false, depthWrite: false }));
  private textures = new Map<string, THREE.CanvasTexture>();
  private sprites = new Map<string, THREE.Sprite>();
  private key = '';
  constructor() {
    this.lines.renderOrder = 5;
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
  }
  private sprite(text: string) {
    let s = this.sprites.get(text);
    if (!s && typeof document !== 'undefined') {
      const c = document.createElement('canvas'); c.width = 256; c.height = 64;
      const x = c.getContext('2d')!;
      x.font = '600 42px system-ui, sans-serif'; x.fillStyle = '#d8ccff';
      x.textBaseline = 'middle'; x.fillText(text, 4, 34);
      const map = new THREE.CanvasTexture(c);
      map.colorSpace = THREE.SRGBColorSpace;
      s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, opacity: .85,
        depthTest: false, depthWrite: false }));
      s.center.set(0, .5); s.scale.set(.23, .058, 1); s.renderOrder = 6;
      this.textures.set(text, map); this.sprites.set(text, s); this.group.add(s);
    }
    return s;
  }
  update(w: number, h: number) {
    const key = `${w.toFixed(2)},${h.toFixed(2)}`;
    if (key === this.key) return;
    this.key = key;
    const layout = rulerLayout(w, h), pos = this.lines.geometry.attributes.position as THREE.BufferAttribute;
    let n = 0;
    const seg = (x1: number, y1: number, x2: number, y2: number) => {
      if (n + 6 > pos.array.length) return;
      pos.setXYZ(n++, x1, y1, 0); pos.setXYZ(n++, x2, y2, 0);
    };
    for (const t of [...layout.horizontal, ...layout.vertical]) seg(t.x1, t.y1, t.x2, t.y2);
    this.lines.geometry.setDrawRange(0, n);
    pos.clearUpdateRanges(); pos.addUpdateRange(0, n * 3); pos.needsUpdate = true;
    for (const s of this.sprites.values()) s.visible = false;
    for (const t of [...layout.horizontal, ...layout.vertical]) if (t.label) {
      const s = this.sprite(t.label);
      if (!s) continue;
      s.visible = true; s.position.set(t.labelX!, t.labelY!, 0);
    }
  }
  dispose() {
    this.lines.geometry.dispose(); (this.lines.material as THREE.Material).dispose();
    this.textures.forEach(t => t.dispose());
    this.sprites.forEach(s => (s.material as THREE.Material).dispose());
  }
}
