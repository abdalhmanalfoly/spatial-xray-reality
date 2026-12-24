import * as THREE from 'three';
import { viewToWorld } from '../spatial/mapping';
import type { Mapping } from './BodyRegionMapper';
export interface Layer { map: Mapping; color: number; width: number; glow: number; joints: boolean }
export interface Label { text: string; x: number; y: number }
export interface Look { glow: boolean; scan: boolean; depth: boolean }
/** Fragments pass only where the window shape wrote 1 into the stencil buffer. */
const stencil = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
  stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc };
const flat = (color: number, opacity: number) =>
  new THREE.MeshBasicMaterial({ ...stencil, color, opacity, side: THREE.DoubleSide });
const MAX = 3200; // quads; the face mesh is the largest part
function quads(opacity: number) {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'color'])
    g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(MAX * 18), 3).setUsage(THREE.DynamicDrawUsage));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ ...stencil, opacity, vertexColors: true, side: THREE.DoubleSide }));
  mesh.frustumCulled = false; mesh.renderOrder = 2;
  return mesh;
}
export class XRayRenderer {
  readonly mask = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
    colorWrite: false, depthWrite: false, depthTest: false, transparent: true, side: THREE.DoubleSide,
    stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp }));
  readonly scan = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.03), flat(0xa78bfa, 0.6));
  readonly dot = new THREE.Mesh(new THREE.CircleGeometry(0.045, 16), flat(0xffb454, 1));
  readonly glow = quads(0.3);
  readonly bones = quads(1);
  readonly labels = new THREE.Group();
  private textures = new Map<string, THREE.Sprite>();
  private empty = this.mask.geometry;
  private color = new THREE.Color();
  constructor() { this.mask.renderOrder = 1; this.scan.renderOrder = this.dot.renderOrder = 2; }
  private sprite(text: string) {
    let s = this.textures.get(text);
    if (!s) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 48;
      const x = c.getContext('2d')!; x.font = '28px sans-serif'; x.fillStyle = '#fff'; x.fillText(text, 4, 34);
      s = new THREE.Sprite(new THREE.SpriteMaterial({ ...stencil, map: new THREE.CanvasTexture(c) }));
      s.center.set(0, 0.5); s.scale.set(0.8, 0.15, 1); s.renderOrder = 3;
      this.textures.set(text, s); this.labels.add(s);
    }
    return s;
  }
  update(layers: Layer[], labels: Label[], shape: THREE.BufferGeometry, w: number, h: number, z: number,
    aspect: number, time: number, look: Look, fade: number) {
    this.mask.geometry = shape; // same shape as the glass, so the clip matches it exactly
    this.scan.visible = look.scan;
    this.scan.position.y = ((time / 2500) % 1 - 0.5) * h;
    this.dot.position.set(w / 2 - 0.14, h / 2 - 0.14, 0);
    this.dot.material.color.set(layers.some(l => l.map.status === 'visible') ? 0x5ff6ff : 0xffb454);
    for (const [mesh, isGlow] of [[this.glow, true], [this.bones, false]] as const) {
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      const col = mesh.geometry.attributes.color as THREE.BufferAttribute;
      let n = 0;
      if (!isGlow || look.glow) for (const l of layers) {
        const width = isGlow ? l.glow : l.width;
        if (!width) continue;
        const pts = l.map.segments.flat();
        const midZ = pts.reduce((s, p) => s + (p.z ?? 0), 0) / (pts.length || 1);
        const quad = (a: { x: number; y: number; z?: number }, b: typeof a, t: number) => {
          const p = viewToWorld(a.x, a.y, z, aspect), q = viewToWorld(b.x, b.y, z, aspect);
          const len = Math.hypot(q.x - p.x, q.y - p.y);
          if (!len || n >= MAX * 6) return;
          const dx = (p.y - q.y) / len * t / 2, dy = (q.x - p.x) / len * t / 2;
          // brighter where the estimated depth is nearer the camera (smaller z)
          const near = look.depth ? Math.min(1, Math.max(0.3, 0.7 - ((a.z ?? 0) + (b.z ?? 0) - 2 * midZ) * 2)) : 1;
          this.color.set(l.color).multiplyScalar(near * fade);
          for (const [x, y] of [[p.x + dx, p.y + dy], [p.x - dx, p.y - dy], [q.x + dx, q.y + dy],
            [q.x + dx, q.y + dy], [p.x - dx, p.y - dy], [q.x - dx, q.y - dy]]) {
            col.setXYZ(n, this.color.r, this.color.g, this.color.b); pos.setXYZ(n++, x, y, z);
          }
        };
        for (const [a, b] of l.map.segments) quad(a, b, width);
        if (l.joints) for (const j of l.map.joints) quad({ ...j, x: j.x - width / 12 }, { ...j, x: j.x + width / 12 }, width * 2);
      }
      mesh.geometry.setDrawRange(0, n);
      for (const a of [pos, col]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 3); a.needsUpdate = true; }
    }
    this.textures.forEach(s => s.visible = false);
    for (const l of labels) {
      const s = this.sprite(l.text), p = viewToWorld(l.x, l.y, z, aspect);
      s.visible = true; s.position.set(p.x + 0.05, p.y, z);
    }
  }
  dispose() {
    this.empty.dispose(); this.mask.material.dispose();
    for (const o of [this.scan, this.dot, this.glow, this.bones]) { o.geometry.dispose(); o.material.dispose(); }
    this.textures.forEach(s => { s.material.map?.dispose(); s.material.dispose(); });
  }
}
