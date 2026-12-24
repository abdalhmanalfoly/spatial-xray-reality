/** Dev-only: drives the real SpatialScene with SYNTHETIC landmarks (no camera). Open /harness.html */
import { ANCHORS } from './anatomy/bones';
import { DEFAULTS, SpatialScene } from './spatial/SpatialScene';
const q = new URLSearchParams(location.search), W = 1280, H = 720;
const lm = (x: number, y: number, z = 0) => ({ x, y, z, visibility: 1 });
const shape = [[0, 0], [-.4, .3], [-.65, .55], [-.82, .8], [-.95, 1], ...[-.3, 0, .27, .52].flatMap(x => [1, 1.42, 1.7, 1.93].map(y => [x, y]))];
const fist = q.has('fist') ? shape.map(([x, y], i) => i > 5 && (i - 5) % 4 ? [x, 1.1 - ((i - 5) % 4) * .2, ((i - 5) % 4) * .2] : [x, y, 0]) : shape.map(p => [...p, 0]);
const hand = (side: 'Left' | 'Right', cx: number) => ({ side, score: 1, stale: false,
  landmarks: fist.map(([x, y]) => lm(cx + (side === 'Left' ? 1 : -1) * x * .07, .8 - y * .15)),
  world: fist.map(([x, y, z]) => lm((side === 'Left' ? 1 : -1) * x * .08, -y * .08, -z * .08)) });
const points = Array.from({ length: 478 }, () => lm(.5, .4));
const open = q.has('jaw') ? .04 : 0;
for (const [i, x, y, z] of [...ANCHORS, [13, 0, .085, .22], [14, 0, .085, .22], [152, 0, .01, .2]])
  points[i] = lm(.5 - x * .6 * 9 / 16, .55 - y * .6 + (i === 14 || i === 152 ? open : 0), -z * .6 * 9 / 16);
const scene = new SpatialScene(document.querySelector('canvas')!, W, H);
const hands = q.get('hands') === '0' ? [] : q.get('hands') === '1' ? [hand('Right', .35)] : [hand('Right', .35), hand('Left', .65)];
const input = { body: [], hands, face: q.has('noface') ? null : { points, mesh: [], contours: [] } };
const volume = { ...DEFAULTS.volume, band: 1, ...JSON.parse(q.get('v') ?? '{}') };
const times: number[] = []; let last = 0, n = 0;
const loop = (now: number) => {
  const t0 = performance.now();
  scene.render({ mode: 'idle', x: 0, y: 0, z: 0, w: 4, h: 3 }, [], last ? (now - last) / 1000 : .016, input, now, { ...DEFAULTS, volume });
  document.querySelector('canvas')!.getContext('webgl2')!.finish();
  if (++n > 3) times.push(performance.now() - t0);
  last = now;
  if (n < 12) requestAnimationFrame(loop); else (window as any).result = times.sort((a, b) => a - b)[times.length >> 1];
};
// wait for the real models before rendering
const wait = () => (scene as any).anatomy.head ? requestAnimationFrame(loop) : setTimeout(wait, 200);
wait();
