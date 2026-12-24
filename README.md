# SXR: Spatial X-Ray Reality

A webcam app that places tracked body landmarks and 3D bone models inside a hand-controlled 3D glass window with a sweeping scan effect.

> **Not a medical tool. It cannot see inside the body.** Depth is estimated from 2D landmarks and a heuristic; the rendered bones and skull are illustrative 3D models fitted to webcam landmarks.

## Features

- **Real-time tracking** with MediaPipe Tasks Vision: 33 pose landmarks, 2 hands (21 landmarks each), and a 478-point face mesh.
- **3D anatomy**: `arm.glb` hand/forearm bones and `skull.glb` cranium + hinged jaw are fitted to tracked landmarks and revealed only inside the configurable scan volume.
- **Stencil-clipped glass window**: drag, resize, and move a floating panel in perspective; X-ray layers are clipped to its exact shape.
- **Hand gestures** for opening, grabbing, resizing, and closing the window, plus a control panel for camera, visualization, scan volume, window size, and performance stats.
- **Smoothing and loss recovery**: One Euro filtering, per-joint visibility hysteresis, short stale-hand holds, and cancel/release gesture events.

## Install and develop

Requires Node.js, a webcam, and internet access (MediaPipe `.task` models download from `storage.googleapis.com` on first start; WASM runtime is copied locally from the npm package by `postinstall`).

```bash
npm ci
npm run dev        # http://localhost:5173
npm test           # 64 unit / integration tests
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

- `/harness.html` (`src/harness.ts`) drives the real `SpatialScene` with synthetic landmarks — no camera required. Query params include `?fist`, `?jaw`, `?noface`, `?hands=0|1`, and `?v={"band":1}`; it reports a median frame render time in `window.result`.
- `npm test` runs 8 Vitest suites covering camera lifecycle, smoothing, gesture classification, window control, region clipping, GLB bone/skull fitting, scan masking, and synthetic end-to-end gesture pipelines.
- `tests/e2e/smoke.py` checks browser camera error handling with Chromium's fake camera (see the docstring for the preview-server command).

## Troubleshooting

- **Models could not load**: check the connection, firewall, or ad blocker.
- **Camera busy**: close other apps using it.
- **Low FPS**: use a lighter mode, leave the full body model off, close other tabs.
- **Poor tracking**: add front light and keep hands and body in frame.

## Known limitations

- Inference runs on the main thread. One person, one face.
- Depth is estimated; the skeleton is not anatomically accurate and can trail fast motion.
- Gesture thresholds are not tuned on real users.
- Real camera behaviour has not been verified.
