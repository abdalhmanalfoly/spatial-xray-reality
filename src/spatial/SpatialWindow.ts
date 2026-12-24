import * as THREE from 'three';
import { GlassRuler, rulerLayout } from './GlassRuler';
import type { WindowState } from './WindowController';
function rounded(w: number, h: number, r = 0.14) {
  const s = new THREE.Shape(), x = w / 2, y = h / 2;
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r);
  s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r);
  s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  return s;
}
const material = (opacity: number) => new THREE.MeshBasicMaterial({
  color: 0x6d28d9, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
export class SpatialWindow {
  readonly group = new THREE.Group();
  private glow = new THREE.Mesh(new THREE.BufferGeometry(), material(0.07));
  private glass = new THREE.Mesh(new THREE.BufferGeometry(), material(0.12));
  private edge = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.9 }));
  private ruler = new GlassRuler();
  private w = 0; private h = 0; private shown = 0;
  constructor() { this.group.add(this.glow, this.glass, this.edge, this.ruler.group); this.group.visible = false; }
  private resize(w: number, h: number) {
    if (Math.abs(w - this.w) < 0.01 && Math.abs(h - this.h) < 0.01) return;
    this.w = w; this.h = h;
    for (const o of [this.glow, this.glass, this.edge]) o.geometry.dispose();
    this.glass.geometry = new THREE.ShapeGeometry(rounded(w, h));
    this.glow.geometry = new THREE.ShapeGeometry(rounded(w + 0.14, h + 0.14, 0.2));
    this.edge.geometry = new THREE.BufferGeometry().setFromPoints(rounded(w, h).getPoints(8));
    this.ruler.update(w, h);
  }
  /** What is on screen right now, including easing and open/close scale. */
  get rendered() {
    const { position: p, rotation, scale } = this.group;
    return { shape: this.glass.geometry, w: this.w, h: this.h,
      frame: { x: p.x, y: p.y, z: p.z, w: this.w * scale.x, h: this.h * scale.x, yaw: rotation.y } };
  }
  get measurements() { return rulerLayout(this.w, this.h); }
  /** Eases towards the target state; dt in seconds. */
  update(s: WindowState, dt: number) {
    const k = 1 - Math.exp(-18 * dt), open = s.mode !== 'closed';
    this.shown += ((open ? 1 : 0) - this.shown) * k;
    this.group.visible = this.shown > 0.02;
    if (!open) { this.group.scale.setScalar(this.shown); return; }
    if (!this.w) this.group.position.set(s.x, s.y, s.z);
    this.group.position.lerp(new THREE.Vector3(s.x, s.y, s.z), k);
    this.group.rotation.y = -this.group.position.x * 0.1;
    this.group.scale.setScalar(this.shown);
    this.resize(s.w, s.h);
    const active = s.mode === 'dragging' || s.mode === 'resizing';
    (this.edge.material as THREE.LineBasicMaterial).color.set(active ? 0x35c9ae : 0xa78bfa);
    this.glow.material.color.set(active ? 0x8b5cf6 : 0x6d28d9);
    this.glow.material.opacity = active ? 0.2 : 0.07;
  }
  dispose() {
    for (const o of [this.glow, this.glass, this.edge]) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    this.ruler.dispose();
  }
}
