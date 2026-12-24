import * as THREE from 'three';
import { isTracked } from '../core/coords';
import { partsFor, rotate, type Input, type Mode } from '../xray/modes';
import { BodyRegionMapper } from '../xray/BodyRegionMapper';
import { XRayRenderer, type Look } from '../xray/XRayRenderer';
import type { HandState } from '../gestures/GestureController';
import { AnatomyLayer, scanUniforms } from '../anatomy/AnatomyLayer';
import { SCAN, scanVolume, type Scan } from '../anatomy/volume';
import { CAM, viewToWorld } from './mapping';
import { SpatialWindow } from './SpatialWindow';
import type { WindowState } from './WindowController';
export interface Settings extends Look { mode: Mode; labels: boolean; angle: number; volume: Scan }
export const DEFAULTS: Settings = { mode: 'combined', glow: true, scan: true, depth: true, labels: false, angle: 0, volume: SCAN };
const NAMES: [number, string][] = [[11, 'L shoulder'], [12, 'R shoulder'], [13, 'L elbow'], [14, 'R elbow'],
  [15, 'L wrist'], [16, 'R wrist'], [23, 'L hip'], [24, 'R hip'], [25, 'L knee'], [26, 'R knee']];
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
  private phase = 0;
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
  render(state: WindowState, hands: HandState[], dt: number, input: Input, time = 0, set: Settings = DEFAULTS) {
    // nothing on screen and nothing changing: skip the GPU work
    const idle = state.mode === 'closed' && !this.panel.group.visible && !hands.length;
    if (idle && this.wasIdle) return false;
    this.wasIdle = idle;
    this.panel.update(state, dt);
    this.cursors.forEach((c, i) => {
      const h = hands[i];
      c.visible = !!h;
      if (!h) return;
      c.position.copy(viewToWorld(h.pinchPoint.x, h.pinchPoint.y, state.z, this.camera.aspect));
      c.material.color.set(h.gesture === 'pinch' ? 0x9dffb0 : 0xffffff);
    });
    const r = this.panel.rendered, aspect = this.camera.aspect;
    if (set.mode !== this.mode) { this.mode = set.mode; this.fade = 0; }
    this.fade = Math.min(1, this.fade + dt * 3);
    const open = this.panel.group.visible;
    const layers = (open ? partsFor(set.mode, { ...input, body: [] }) : []).map(p =>
      ({ ...p, map: this.mapper.map(rotate(p.points, set.angle), r.frame, aspect, p.links) }));
    const body = rotate(input.body, set.angle);
    const labels = open && set.labels && (set.mode === 'body' || set.mode === 'combined') && body.length
      ? NAMES.filter(([i]) => isTracked(body[i])).map(([i, text]) => ({ text, x: 1 - body[i].x, y: body[i].y })) : [];
    const m = set.mode, u = scanUniforms;
    const tracked = this.anatomy.update(input, { head: m !== 'hand', hands: m !== 'face' }, r.frame.z, aspect, dt, time);
    this.panel.group.updateMatrixWorld();
    u.uInv.value.copy(this.panel.group.matrixWorld).invert();
    u.uHalf.value.set(r.w / 2, r.h / 2);
    const s = set.volume;
    this.phase = (this.phase + dt * s.speed) % 1;
    const v = scanVolume(s, this.panel.group.matrixWorld, r.w, r.h, this.phase);
    u.uVol.value.copy(v.inverse); u.uBox.value.copy(v.half); u.uDir.value.copy(v.dir);
    u.uExtent.value = v.extent; u.uScan.value = v.at; u.uBand.value = s.band; u.uTrail.value = s.trail;
    this.box.visible = open && set.scan;
    this.box.matrix.copy(v.matrix).scale(v.half);
    // no window or no scan means no anatomy
    u.uOn.value = open && set.scan ? 1 : 0; u.uShade.value = set.depth ? 1 : 0; u.uGlow.value = set.glow ? 1 : 0;
    // bone meshes are the only anatomy drawn; the flat landmark layers are no longer rendered
    this.xray.update([], labels, r.shape, r.w, r.h, r.frame.z, aspect, time, { ...set, scan: false }, this.fade);
    this.xray.labels.visible = open;
    this.gl.render(this.scene, this.camera);
    return open && tracked && layers.some(l => l.map.status === 'visible');
  }
  get frame() { return this.panel.rendered.frame; }
  dispose() {
    this.xray.dispose(); this.anatomy.dispose(); this.box.geometry.dispose(); this.box.material.dispose(); this.panel.dispose(); this.ring.dispose(); this.cursors.forEach(c => c.material.dispose());
    this.gl.clear(); this.gl.dispose();
  }
}
