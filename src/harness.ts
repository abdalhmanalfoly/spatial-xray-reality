/** Deterministic synthetic validation and benchmark harness. Uses the real SpatialScene pipeline
 *  and the original arm.glb / skull.glb assets — no camera and no real landmarks. */
import * as THREE from 'three';
import { DEFAULTS, SpatialScene, type Settings } from './spatial/SpatialScene';
import { scanUniforms } from './anatomy/AnatomyLayer';
import { PALETTE } from './anatomy/xrayMaterial';
import { reveal, scanVolume, type Scan } from './anatomy/volume';
import { syntheticFace, syntheticHand, type FaceOptions, type HandOptions } from './validation/synthetic';
import type { Hand } from './core/hands';
import type { Input } from './xray/modes';

const q = new URLSearchParams(location.search);
const W = 1280, H = 720, ASPECT = W / H;
const canvas = document.querySelector('canvas')!;
const gl = canvas.getContext('webgl2')!;

interface Case {
  label: string;
  hands: HandOptions[];
  face: FaceOptions | null;
  volume?: Partial<Scan>;
  look?: Partial<Omit<Settings, 'mode' | 'volume'>>;
  panel?: { w?: number; h?: number; x?: number; y?: number };
  zoom?: number;
  frame?: number; // deterministic phase/frame index for animation-dependent cases
  scale?: number; // simulated camera proximity (2.5 ≈ typical webcam framing)
}
const S = 2.5;
const CASES: Record<string, Case> = {
  'open-hand': { label: 'Open right hand', hands: [{ side: 'Right', pose: 'open' }], face: null, scale: S },
  fist: { label: 'Right fist', hands: [{ side: 'Right', pose: 'fist' }], face: null, scale: S },
  pinch: { label: 'Right pinch', hands: [{ side: 'Right', pose: 'pinch' }], face: null, scale: S },
  spread: { label: 'Finger spreading', hands: [{ side: 'Right', pose: 'spread' }], face: null, scale: S },
  rotated: { label: 'Rotated hand', hands: [{ side: 'Right', pose: 'open', yaw: 35, roll: 25 }], face: null, scale: S },
  hands: { label: 'Left and right hands', hands: [{ side: 'Left', pose: 'open' }, { side: 'Right', pose: 'fist' }], face: null, scale: S },
  'head-yaw': { label: 'Head yaw 25°', hands: [], face: { yaw: 25 }, scale: S },
  'head-tilt': { label: 'Head roll 18° and pitch -12°', hands: [], face: { roll: 18, pitch: -12 }, scale: S },
  'head-near': { label: 'Head closer (scale 3.2)', hands: [], face: { distance: -0.6, scale: 3.2 }, scale: 1 },
  'head-far': { label: 'Head farther (scale 1.7)', hands: [], face: { distance: 0.8, scale: 1.7 }, scale: 1 },
  'jaw-open': { label: 'Mandible open', hands: [], face: { jaw: 0.32 }, scale: S },
  'jaw-closed': { label: 'Mandible closed', hands: [], face: { jaw: 0 }, scale: S },
  'tracking-loss': { label: 'Tracking loss and hold', hands: [{ side: 'Right', pose: 'open', stale: true }], face: { lost: true }, scale: S },
  'tracking-recovery': { label: 'Tracking recovery after loss', hands: [{ side: 'Right', pose: 'open', noise: 0.004 }], face: { noise: 0.003 }, scale: S },
  'scan-slice': { label: 'Thin slice, trailing reveal', hands: [{ side: 'Right', pose: 'open' }], face: {}, volume: { band: 0.2, trail: 0.8, direction: 90 }, frame: 0.31, scale: S },
  'scan-rotated': { label: 'Rotated scan box', hands: [], face: {}, volume: { yaw: 25, roll: 15, d: 0.8, direction: 45 }, frame: 0.5, scale: S },
  'scan-offset': { label: 'Offset scan volume', hands: [{ side: 'Right', pose: 'pinch' }], face: {}, volume: { x: 0.25, z: 0.35, w: 0.7, h: 0.7, band: 0.5 }, frame: 0.5, scale: S },
  combined: { label: 'Hands and skull in one volume', hands: [{ side: 'Left', pose: 'open' }, { side: 'Right', pose: 'pinch' }], face: { yaw: 10, jaw: 0.2 }, volume: { band: 1, d: 2 }, scale: S },
  // V4 visual and adaptive-scaling validation
  'v4-hand-full': { label: 'Dark-purple hand, default slice 1', hands: [{ side: 'Right', pose: 'open' }], face: null, scale: S },
  'v4-skull-full': { label: 'Dark-purple skull, default slice 1', hands: [], face: { jaw: 0.1 }, scale: S },
  'v4-material-closeup': { label: 'Close-up: dark base + violet surface + emission', hands: [], face: { yaw: 12 }, zoom: 2.6, scale: 2.8 },
  'v4-emission-off': { label: 'Close-up: internal emission disabled', hands: [], face: { yaw: 12 }, zoom: 2.6, scale: 2.8, look: { glow: false } },
  'v4-scale-small': { label: 'Adaptive skull: smaller head (0.7×)', hands: [], face: { scale: 1.75 }, scale: 2.5 },
  'v4-scale-medium': { label: 'Adaptive skull: medium head (1.0×)', hands: [], face: { scale: 2.5 }, scale: 2.5 },
  'v4-scale-large': { label: 'Adaptive skull: larger head (1.4×)', hands: [], face: { scale: 3.5 }, scale: 2.5 },
  'v4-ruler-default': { label: 'Glass cm markings, default 2.4 × 1.5', hands: [{ side: 'Right', pose: 'open' }], face: {}, scale: S },
  'v4-ruler-resized': { label: 'Glass cm markings, resized 3.5 × 2.1', hands: [{ side: 'Right', pose: 'open' }], face: {}, panel: { w: 3.5, h: 2.1 }, scale: S },
  'v4-band-default': { label: 'Slice thickness 1 (default, full volume)', hands: [{ side: 'Right', pose: 'open' }], face: {}, frame: 0.31, scale: S },
  'v4-band-half': { label: 'Slice thickness 0.5', hands: [{ side: 'Right', pose: 'open' }], face: {}, volume: { band: 0.5, trail: 0.8 }, frame: 0.31, scale: S },
  'v4-band-thin': { label: 'Slice thickness 0.1', hands: [{ side: 'Right', pose: 'open' }], face: {}, volume: { band: 0.1, trail: 0.8 }, frame: 0.31, scale: S },
};
const BENCHMARKS: [string, HandOptions[], FaceOptions | null][] = [
  ['no hands / no face', [], { lost: true }],
  ['one hand', [{ side: 'Right', pose: 'open' }], { lost: true }],
  ['two hands', [{ side: 'Left', pose: 'open' }, { side: 'Right', pose: 'fist' }], { lost: true }],
  ['face only', [], {}],
  ['two hands + face', [{ side: 'Left', pose: 'open' }, { side: 'Right', pose: 'pinch' }], { jaw: 0.2 }],
];

const scene = new SpatialScene(canvas, W, H);
const windowState = { mode: 'idle' as const, x: 0, y: 0, z: 0, w: 2.4, h: 1.5, yaw: 0 };
function panelFor(c: Case) {
  return { ...windowState, w: c.panel?.w ?? 2.4, h: c.panel?.h ?? 1.5,
    x: c.panel?.x ?? 0, y: c.panel?.y ?? 0 };
}
function inputFor(c: Case): Input {
  const s = c.scale ?? S;
  const hands = c.hands.flatMap(o => {
    const h = syntheticHand({ scale: s, ...o }, ASPECT);
    return h ? [h as Hand] : [];
  });
  const face = c.face ? syntheticFace({ scale: s, ...c.face }, ASPECT) : null;
  return { body: [], hands, face };
}
function settingsFor(c: Case): Settings {
  const volume: Scan = { ...DEFAULTS.volume, ...q.get('v') ? JSON.parse(q.get('v')!) : {}, ...c.volume };
  return { ...DEFAULTS, ...c.look, volume };
}
function renderCase(c: Case, frame: number) {
  const settings = settingsFor(c);
  const panel = panelFor(c);
  scene.zoom = c.zoom ?? 1;
  return scene.render(panel, [], 1 / 60, inputFor(c), frame * (1000 / 60), settings);
}
function median(list: number[]) { const s = [...list].sort((a, b) => a - b); return s[s.length >> 1]; }
function report() {
  const vol = settingsFor(CASES[q.get('case')!] ?? { label: '', hands: [], face: null }).volume;
  const phase = (scanUniforms.uScan.value + 1) / 2;
  const sv = scanVolume(vol, new THREE.Matrix4(), windowState.w, windowState.h, phase);
  return {
    tracking: JSON.parse(JSON.stringify(scene.tracking)),
    skullScale: scene.skullScale,
    measurements: scene.measurements,
    contrast: { base: PALETTE.base.toArray(), surface: PALETTE.surface.toArray(),
      emission: PALETTE.emission.toArray(), rim: PALETTE.rim.toArray() },
    sampleReveal: { center: reveal(new THREE.Vector3(), sv, vol.band, vol.trail) },
    uniforms: { on: scanUniforms.uOn.value, half: scanUniforms.uHalf.value.toArray(),
      box: scanUniforms.uBox.value.toArray(), dir: scanUniforms.uDir.value.toArray(),
      extent: scanUniforms.uExtent.value, scan: scanUniforms.uScan.value,
      band: scanUniforms.uBand.value, trail: scanUniforms.uTrail.value },
  };
}

// Wait for the real GLB assets before rendering any frame.
const ready = () => {
  if (!scene.ready) { setTimeout(ready, 50); return; }
  document.body.dataset.ready = '1';
  const suite = q.get('suite'), single = q.get('case');
  const label = document.querySelector('#label')!;
  label.textContent = `SYNTHETIC VALIDATION · ${single && CASES[single] ? CASES[single].label : suite ?? 'single frame'}`;

  if (single && CASES[single]) {
    const c = CASES[single], frames = Number(q.get('frames') ?? 6);
    const vol = settingsFor(c).volume;
    // SpatialScene accumulates phase by dt*speed on every render; the last rendered frame lands
    // on the requested `frame` (desired phase) for animation-dependent cases.
    const total = Math.max(frames + 6, c.frame !== undefined ? Math.round(c.frame / (vol.speed || 1) * 60) : 0);
    for (let i = 0; i < total; i++) renderCase(c, i);
    gl.finish();
    (window as any).result = {
      synthetic: true, case: single, label: c.label, frames,
      medianFrameMs: median([scene.stats.cpuMs]), ...scene.stats,
      volume: { ...vol, phase: (scanUniforms.uScan.value + 1) / 2 },
      ...report(),
    };
    return;
  }

  if (suite === 'validate') {
    const out: Record<string, unknown> = { synthetic: true, cases: {} };
    for (const [name, c] of Object.entries(CASES)) {
      // Each case starts from clean tracking state, matching its standalone ?case= screenshot.
      scene.resetTracking();
      for (let i = 0; i < 12; i++) renderCase(c, i);
      gl.finish();
      (out.cases as Record<string, unknown>)[name] = {
        label: c.label, stats: scene.stats, ...report(),
      };
      label.textContent = `SYNTHETIC VALIDATION · ${c.label}`;
    }
    (window as any).result = out;
    return;
  }

  if (suite === 'benchmark') {
    const out: Record<string, unknown> = { synthetic: true, cases: [], note: 'SwiftShader WebGL2, synthetic landmarks, no camera inference' };
    for (const [name, hands, face] of BENCHMARKS) {
      const c: Case = { label: name, hands, face };
      const times: number[] = [], cpu: number[] = [];
      let calls = 0, triangles = 0, geometries = 0, textures = 0;
      for (let i = 0; i < 55; i++) {
        const t0 = performance.now();
        renderCase(c, i + 1);
        gl.finish();
        const ms = performance.now() - t0;
        if (i >= 15) {
          times.push(ms); cpu.push(scene.stats.cpuMs);
          calls = scene.stats.calls; triangles = scene.stats.triangles;
          geometries = scene.stats.geometries; textures = scene.stats.textures;
        }
      }
      const mean = times.reduce((s, x) => s + x, 0) / times.length;
      (out.cases as unknown[]).push({ name, frames: times.length,
        fps: 1000 / mean, meanFrameMs: mean, medianFrameMs: median(times),
        p95FrameMs: [...times].sort((a, b) => a - b)[Math.floor(times.length * .95)],
        cpuMs: median(cpu), calls, triangles, geometries, textures });
      label.textContent = `SYNTHETIC BENCHMARK · ${name}`;
    }
    (window as any).result = out;
    return;
  }

  // Legacy single-frame mode (used by earlier screenshots).
  const legacy: Case = {
    label: 'legacy',
    face: q.has('noface') ? { lost: true } : {},
    hands: q.get('hands') === '0' ? [] : q.get('hands') === '1'
      ? [{ side: 'Right', pose: q.has('fist') ? 'fist' : 'open' }]
      : [{ side: 'Right', pose: q.has('fist') ? 'fist' : 'open' }, { side: 'Left', pose: 'open' }],
  };
  const times: number[] = [];
  for (let i = 0; i < 12; i++) {
    const t0 = performance.now();
    renderCase(legacy, i); gl.finish();
    if (i > 3) times.push(performance.now() - t0);
  }
  (window as any).result = median(times);
};
ready();
