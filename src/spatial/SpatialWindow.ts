import * as THREE from 'three';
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
  color: 0x06232b, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
export class SpatialWindow {
  readonly group = new THREE.Group();
  private glow = new THREE.Mesh(new THREE.BufferGeometry(), material(0.25));
  private glass = new THREE.Mesh(new THREE.BufferGeometry(), material(0.5));
  private edge = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x1d7885, transparent: true, opacity: 0.9 }));
  private w = 0; private h = 0; private shown = 0;
  constructor() { this.group.add(this.glow, this.glass, this.edge); this.group.visible = false; }
  private resize(w: number, h: number) {
    if (Math.abs(w - this.w) < 0.01 && Math.abs(h - this.h) < 0.01) return;
    this.w = w; this.h = h;
    for (const o of [this.glow, this.glass, this.edge]) o.geometry.dispose();
    this.glass.geometry = new THREE.ShapeGeometry(rounded(w, h));
    this.glow.geometry = new THREE.ShapeGeometry(rounded(w + 0.14, h + 0.14, 0.2));
    this.edge.geometry = new THREE.BufferGeometry().setFromPoints(rounded(w, h).getPoints(8));
  }
  /** What is on screen right now, including easing and open/close scale. */
  get rendered() {
    const { position: p, rotation, scale } = this.group;
    return { shape: this.glass.geometry, w: this.w, h: this.h,
      frame: { x: p.x, y: p.y, z: p.z, w: this.w * scale.x, h: this.h * scale.x, yaw: rotation.y } };
  }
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
    (this.edge.material as THREE.LineBasicMaterial).color.set(active ? 0x35c9ae : 0x1d7885);
    this.glow.material.color.set(active ? 0x1f8f7d : 0x0b3d47);
    this.glow.material.opacity = active ? 0.45 : 0.25;
  }
  dispose() {
    for (const o of [this.glow, this.glass, this.edge]) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
  }
}
