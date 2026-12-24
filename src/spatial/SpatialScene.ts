import * as THREE from 'three';
import { isTracked } from '../core/coords';
import { partsFor, rotate, type Input, type Mode } from '../xray/modes';
import { BodyRegionMapper } from '../xray/BodyRegionMapper';
import { XRayRenderer, type Look } from '../xray/XRayRenderer';
import type { HandState } from '../gestures/GestureController';
import { SkeletonRig } from '../xray/SkeletonRig';
import { CAM, viewToWorld } from './mapping';
import { SpatialWindow } from './SpatialWindow';
import type { WindowState } from './WindowController';
export interface Settings extends Look { mode: Mode; labels: boolean; angle: number }
export const DEFAULTS: Settings = { mode: 'combined', glow: true, scan: true, depth: true, labels: false, angle: 0 };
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
  private rig = new SkeletonRig();
  constructor(canvas: HTMLCanvasElement, width: number, height: number) {
    this.gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, stencil: true });
    this.gl.setSize(width, height, false);
    this.camera = new THREE.PerspectiveCamera(CAM.fov, width / height, 0.1, 50);
    this.camera.position.z = CAM.distance;
    this.scene.add(this.panel.group, ...this.cursors);
    const x = this.xray;
    this.panel.group.add(x.mask, x.scan, x.dot);
    this.scene.add(x.glow, x.bones, x.labels, this.rig.group);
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
    const m = set.mode;
    this.rig.update(input.body, input.world ?? [], input.hands, input.face, m !== 'hand', m === 'hand' || m === 'combined', r.frame.z, aspect, set.angle);
    this.rig.group.visible = open;
    // body and hands are drawn by the 3D rig; flat layers remain for the face
    this.xray.update(layers.map(l => l.joints ? { ...l, width: 0, glow: 0 } : l), labels, r.shape, r.w, r.h, r.frame.z, aspect, time, set, this.fade);
    this.xray.glow.visible = this.xray.bones.visible = this.xray.labels.visible = open;
    this.gl.render(this.scene, this.camera);
    return layers.some(l => l.map.status === 'visible');
  }
  get frame() { return this.panel.rendered.frame; }
  dispose() {
    this.xray.dispose(); this.rig.dispose(); this.panel.dispose(); this.ring.dispose(); this.cursors.forEach(c => c.material.dispose());
    this.gl.clear(); this.gl.dispose();
  }
}
