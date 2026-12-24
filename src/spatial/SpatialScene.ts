import * as THREE from 'three';
import type { Input, Mode } from '../xray/modes';
import { BodyRegionMapper } from '../xray/BodyRegionMapper';
import { XRayRenderer, type Look } from '../xray/XRayRenderer';
import type { HandState } from '../gestures/GestureController';
import { AnatomyLayer, scanUniforms, type AnatomyFeedback } from '../anatomy/AnatomyLayer';
import { SCAN, scanVolume, type Scan } from '../anatomy/volume';
import { SKULL_ENLARGE } from '../anatomy/headScale';
import { CAM, viewToWorld } from './mapping';
import { SpatialWindow } from './SpatialWindow';
import type { WindowState } from './WindowController';
export interface Settings extends Look { mode: Mode; volume: Scan; skull: number }
export const DEFAULTS: Settings = { mode: 'combined', glow: true, scan: true, depth: true, volume: SCAN, skull: SKULL_ENLARGE };
export interface SceneStats { calls: number; triangles: number; geometries: number; textures: number; cpuMs: number }

export class SpatialScene {
  private mode: Mode = 'body';
  private fade = 1;
  private wasIdle = false;
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private panel = new SpatialWindow();
  private ring = new THREE.RingGeometry(0.05, 0.075, 24);
  private cursors = [0, 1].map(() => new THREE.Mesh(this.ring, new THREE.MeshBasicMaterial({ depthTest: false })));
  private mapper = new BodyRegionMapper();
  private xray = new XRayRenderer();
  private anatomy = new AnatomyLayer();
  private feedback: AnatomyFeedback = {
    hand: { Left: { status: 'unavailable', detail: 'hand not tracked' }, Right: { status: 'unavailable', detail: 'hand not tracked' } },
    face: { status: 'unavailable', detail: 'face not tracked' },
  };
  private phase = 0;
  private cpuMs = 0;
  private box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(2, 2, 2)),
    new THREE.LineBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: .45, depthTest: false }));
  constructor(canvas: HTMLCanvasElement, width: number, height: number) {
    this.gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, stencil: true });
    this.gl.setSize(width, height, false);
    this.camera = new THREE.PerspectiveCamera(CAM.fov, width / height, 0.1, 50);
    this.camera.position.z = CAM.distance;
    this.scene.add(this.panel.group, ...this.cursors);
    const x = this.xray;
    this.panel.group.add(x.mask, x.scan, x.dot);
    this.scene.add(x.glow, x.bones, x.labels, this.anatomy.group, this.box);
    this.box.matrixAutoUpdate = false;
  }
  render(state: WindowState, hands: HandState[], dt: number, input: Input, time = 0, set: Settings = DEFAULTS): boolean {
    const t0 = performance.now();
    // nothing on screen and nothing changing: skip the GPU work
    const idle = state.mode === 'closed' && !this.panel.group.visible && !hands.length;
    if (idle && this.wasIdle) { this.cpuMs = performance.now() - t0; return false; }
    this.wasIdle = idle;
    this.panel.update(state, dt);
    this.cursors.forEach((c, i) => {
      const h = hands[i];
      c.visible = !!h;
      if (!h) return;
      const p = viewToWorld(h.pinchPoint.x, h.pinchPoint.y, state.z, this.camera.aspect);
      c.position.set(p.x, p.y, p.z);
      c.material.color.set(h.gesture === 'pinch' ? 0x9dffb0 : 0xffffff);
    });
    const r = this.panel.rendered, aspect = this.camera.aspect;
    if (set.mode !== this.mode) { this.mode = set.mode; this.fade = 0; }
    this.fade = Math.min(1, this.fade + dt * 3);
    const open = this.panel.group.visible;
    const m = set.mode, u = scanUniforms;
    this.anatomy.skullSize = set.skull;
    const tracked = this.anatomy.update(input, { head: m !== 'hand', hands: m !== 'face' }, r.frame.z, aspect, dt, time, this.feedback);
    this.panel.group.updateMatrixWorld();
    u.uInv.value.copy(this.panel.group.matrixWorld).invert();
    u.uHalf.value.set(r.w / 2, r.h / 2);
    const s = set.volume;
    this.phase = (this.phase + dt * s.speed) % 1;
    const v = scanVolume(s, this.panel.group.matrixWorld, r.w, r.h, this.phase);
    u.uVol.value.copy(v.inverse); u.uBox.value.copy(v.half); u.uDir.value.copy(v.dir);
    u.uExtent.value = v.extent; u.uTime.value = time / 1000; u.uScan.value = v.at; u.uBand.value = s.band; u.uTrail.value = s.trail;
    this.box.visible = open && set.scan;
    this.box.matrix.copy(v.matrix).scale(v.half);
    // no window or no scan means no anatomy
    u.uOn.value = open && set.scan ? 1 : 0; u.uShade.value = set.depth ? 1 : 0; u.uGlow.value = set.glow ? 1 : 0;
    // Flat landmark layers are intentionally not drawn; the GLB bone meshes are the only anatomy.
    // The status dot reflects actual body landmarks inside the window, not synthetic geometry.
    const body = open && (m === 'combined' || m === 'body')
      && this.mapper.map(input.body, r.frame, aspect).status === 'visible';
    this.xray.update([], [], r.shape, r.w, r.h, r.frame.z, aspect, time, { ...set, scan: false }, this.fade);
    this.xray.labels.visible = false;
    this.gl.render(this.scene, this.camera);
    this.cpuMs = performance.now() - t0;
    return open && (tracked || body);
  }
  get tracking(): AnatomyFeedback { return this.feedback; }
  get skullScale() { return this.anatomy.skullScale; }
  resetTracking() { this.anatomy.resetTracking(); this.phase = 0; }
  get measurements() { return this.panel.measurements; }
  set zoom(v: number) { this.camera.zoom = v; this.camera.updateProjectionMatrix(); }
  get zoom(): number { return this.camera.zoom; }
  get ready(): boolean { return this.anatomy.ready; }
  get frame() { return this.panel.rendered.frame; }
  get stats(): SceneStats {
    const i = this.gl.info;
    return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries,
      textures: i.memory.textures, cpuMs: this.cpuMs };
  }
  dispose() {
    this.xray.dispose(); this.anatomy.dispose(); this.box.geometry.dispose(); this.box.material.dispose(); this.panel.dispose(); this.ring.dispose(); this.cursors.forEach(c => c.material.dispose());
    this.gl.clear(); this.gl.dispose();
  }
}
