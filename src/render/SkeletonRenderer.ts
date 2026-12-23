import * as THREE from 'three';
import { isTracked, toScene } from '../core/coords';
import { CONNECTIONS } from '../core/skeleton';
import { LANDMARK_COUNT, type Landmark } from '../core/types';
const buffer = (n: number) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setDrawRange(0, 0);
  return g;
};
/** Buffers are preallocated; a draw only rewrites them. */
export class SkeletonRenderer {
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private bones: THREE.BufferGeometry;
  private joints: THREE.BufferGeometry;
  private lost: THREE.BufferGeometry;
  constructor(canvas: HTMLCanvasElement, private links = CONNECTIONS, count = LANDMARK_COUNT, color = 0x8fd8ff) {
    this.bones = buffer(links.length * 2); this.joints = buffer(count); this.lost = buffer(count);
    this.gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    const dot = (color: number, size: number) => new THREE.PointsMaterial({ color, size, sizeAttenuation: false });
    for (const o of [
      new THREE.LineSegments(this.bones, new THREE.LineBasicMaterial({ color })),
      new THREE.Points(this.joints, dot(0xffffff, 8)),
      new THREE.Points(this.lost, dot(0xffb454, 5)),
    ]) { o.frustumCulled = false; this.scene.add(o); }
  }
  resize(w: number, h: number) { this.gl.setSize(w, h, false); }
  draw(points: Landmark[]) {
    let b = 0, j = 0, l = 0;
    const put = (g: THREE.BufferGeometry, i: number, p: Landmark) => {
      const [x, y] = toScene(p); (g.attributes.position as THREE.BufferAttribute).setXYZ(i, x, y, 0);
    };
    if (points.length) {
      for (const [a, c] of this.links)
        if (points[a] && points[c] && isTracked(points[a]) && isTracked(points[c])) { put(this.bones, b++, points[a]); put(this.bones, b++, points[c]); }
      for (const p of points) isTracked(p) ? put(this.joints, j++, p) : put(this.lost, l++, p);
    }
    for (const [g, n] of [[this.bones, b], [this.joints, j], [this.lost, l]] as const) {
      g.setDrawRange(0, n); g.attributes.position.needsUpdate = true;
    }
    this.gl.render(this.scene, this.camera);
  }
  dispose() {
    this.scene.children.forEach(o => { const m = o as THREE.LineSegments; m.geometry.dispose(); (m.material as THREE.Material).dispose(); });
    this.gl.dispose();
  }
}
