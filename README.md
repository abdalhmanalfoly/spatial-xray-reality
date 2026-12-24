# SXR: Spatial X-Ray Reality



<p align="center">
  <img src="public/image2.jpeg" width="32%" />
  <img src="public/image3.jpeg" width="32%" />
  <img src="public/image1.jpeg" width="32%" />
</p>


 places tracked body landmarks and 3D bone models inside a hand-controlled 3D glass window with a sweeping scan effect.

> **Not a medical tool. It cannot see inside the body.** Depth is estimated from 2D landmarks and a heuristic; the rendered bones and skull are illustrative 3D models fitted to webcam landmarks.

## Features

- **Real-time tracking** with MediaPipe Tasks Vision: 33 pose landmarks, 2 hands (21 landmarks each), and a 478-point face mesh.
- **3D anatomy**: `arm.glb` hand/forearm bones and `skull.glb` cranium + hinged jaw are fitted to tracked landmarks and revealed only inside the configurable scan volume.
- **Dark black-violet X-ray look** (V4): one shared shader on the original bone meshes combines a very dark anatomical base, a deep dark-purple surface, and subtle internal black-violet emission with contour highlights.
- **Adaptive skull scaling** (V4): uniform scale from multiple 3D face landmarks, smoothed and distinguished from camera-distance changes using the head-to-shoulder ratio; mandible and lower teeth stay attached.
- **Approximate centimeter scales** (V4): horizontal and vertical ticks/labels (`0 cm`, `5 cm`, `10 cm`, …) on the glass edges, updated whenever the glass is resized. Slice Thickness defaults to `1`.
- **Stencil-clipped glass window**: drag, resize, and move a floating panel in perspective; X-ray layers are clipped to its exact shape.
- **Hand gestures** for opening, grabbing, resizing, and closing the window, plus a control panel for camera, visualization, scan volume, window size, and performance stats.
- **Smoothing and loss recovery**: One Euro filtering, per-joint visibility hysteresis, short stale-hand holds, and cancel/release gesture events.

## Install and develop

Requires Node.js, a webcam, and internet access (MediaPipe `.task` models download from `storage.googleapis.com` on first start; WASM runtime is copied locally from the npm package by `postinstall`).

```bash
npm ci
npm run dev        # http://localhost:5173
npm test           # 111 unit / integration tests
npm run typecheck
npm run build && npm run preview
```

### Camera permission
Use `localhost` or HTTPS. If the camera is blocked, allow it in the browser's site settings (and the OS privacy settings), then press **Start camera**.

## Controls

| Action | Gesture |
|---|---|
| Open | open palm, 0.7 s |
| Grab and move | pinch on the window; hand size changes depth |
| Resize | pinch with the second hand while grabbing |
| Release | open the pinch |
| Close | fist, 1 s, when not grabbing |

The control panel also offers buttons to open/reset or close the window, sliders for window width/height (with optional aspect-ratio lock), X-ray mode (`Head and hands`, `Head only`, `Hands only`), glow / X-ray scan / depth shading toggles, 12 scan-volume parameters (position, size, rotation, sweep direction, speed, slice thickness, trail), camera selection, a "Full body model" toggle, and live performance/debug stats including an optional hand-landmark overlay.

## Architecture

Per-camera-frame data flow (see `docs/ARCHITECTURE.md`):

```
camera → pose / hand / face trackers → smoothing → GestureController
       → WindowController → SpatialScene → BodyRegionMapper → XRayRenderer (stencil clip)
                                                            → AnatomyLayer (GLB + scan shader)
```

| Folder | Role |
|---|---|
| `src/camera` | `getUserMedia` stream lifecycle, device listing, error messages |
| `src/tracking` | The only MediaPipe code (pose, hand, and face landmarkers) |
| `src/core` | Types, coordinate validation, One Euro smoothing, stability, perf stats |
| `src/gestures` | Scale-invariant gesture classification and per-hand state machine |
| `src/spatial` | Coordinate mapping, window state/gestures, 3D glass panel, scene orchestration |
| `src/xray` | Modes, region clipping against the window, stencil-masked landmark renderer, rig placement |
| `src/anatomy` | GLB bone/skull fitting, joint constraints, and the scan-volume shader |
| `src/render` | Debug skeleton overlay renderers |
| `src/app` | React UI; `useBodyTracking` owns the frame loop and all cleanup |

Coordinates: camera (0..1, unmirrored) → view (mirrored, as the user sees it) → world (Three.js units, y up, perspective projection). Depth is an estimate, not a measurement.

### Dev harness and tests

- `/harness.html` (`src/harness.ts`) drives the real `SpatialScene` and the original GLB assets with synthetic landmarks — no camera required. Query params: `?case=<name>` (30 deterministic cases, including V4 close-ups, skull scaling, ruler resizing and slice thickness), `?suite=validate`, `?suite=benchmark`, and `?v={"band":0.2}`. Results (including `skullScale`, `measurements`, `uniforms`, `tracking`, and `SceneStats`) are exposed in `window.result`. Screenshots are labeled `SYNTHETIC VALIDATION`.
- `python tests/e2e/validate.py [base_url]` captures all labeled synthetic screenshots into `results/screenshots/` and writes `results/validation.json` and `results/benchmark.json` (5-case deterministic FPS/frame-time/draw-call benchmark under SwiftShader WebGL2).
- `npm test` runs 15 Vitest suites covering camera lifecycle, smoothing, gesture classification, window control, region clipping, GLB bone/skull fitting, hand articulation, scan masking, tracking quality, V4 visual effects, adaptive skull scaling, and glass centimeter markings.
- `tests/e2e/smoke.py` checks browser camera error handling with Chromium's fake camera (see the docstring for the preview-server command).
- `docs/V4.md` summarizes the dark black-violet rendering system, adaptive skull scaling, glass measurements, and limitations.

## Troubleshooting

- **Models could not load**: check the connection, firewall, or ad blocker.
- **Camera busy**: close other apps using it.
- **Low FPS**: use a lighter mode, leave the full body model off, close other tabs.
- **Poor tracking**: add front light and keep hands and body in frame.

## Known limitations

- Inference runs on the main thread. One person, one face.
- Depth is estimated; the skeleton is not anatomically accurate and can trail fast motion.
- Gesture thresholds are not tuned on real users.
- Glass centimeter markings are an approximate visual reference (1 world unit ≈ 10 cm), not calibrated physical measurements.
- Absolute camera distance is not observable from normalized face landmarks alone; skull scaling uses measured facial ratios and pose shoulder reference, not a medical head measurement.
- All screenshots and benchmarks are synthetic. Real camera behaviour has not been verified.
