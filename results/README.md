# SXR V4 Results (Synthetic Validation)

> **SYNTHETIC VALIDATION — NOT REAL-CAMERA VALIDATION.** All screenshots and benchmarks below
> were produced by `tests/e2e/validate.py` driving the real `SpatialScene` rendering pipeline with
> deterministic synthetic landmarks and the original `public/models/arm.glb` and `public/models/skull.glb`
> assets in Chromium with SwiftShader WebGL2 (1280×720). No camera was used; real-camera behavior
> remains unverified. Every screenshot carries a `SYNTHETIC VALIDATION · …` label in the harness overlay.

## Reproduce

```bash
npm ci
npm run dev -- --port 5173 --strictPort
python tests/e2e/validate.py
```

This writes `results/validation.json`, `results/benchmark.json`, and `results/screenshots/*.png`.

## Unit / integration tests

`npm test`: **15 files, 111 tests passed**. `npm run typecheck` and `npm run build` pass.

## Screenshots (`results/screenshots/`)

| Group | Files |
|---|---|
| Full anatomical hand & skull, dark-purple look, default slice 1 | `v4-hand-full.png`, `v4-skull-full.png`, `combined.png`, `open-hand.png` |
| Close-up of dark base + violet surface + internal black-violet emission | `v4-material-closeup.png`, `v4-emission-off.png` |
| Adaptive skull scaling (1.75×, 2.5×, 3.5× head) | `v4-scale-small.png`, `v4-scale-medium.png`, `v4-scale-large.png` |
| Glass centimeter markings (default 2.4×1.5 and resized 3.5×2.1) | `v4-ruler-default.png`, `v4-ruler-resized.png` |
| Slice Thickness 1 (default), 0.5, 0.1 | `v4-band-default.png`, `v4-band-half.png`, `v4-band-thin.png` |
| Preserved V3 scenarios | `fist.png`, `pinch.png`, `spread.png`, `rotated.png`, `hands.png`, `head-yaw.png`, `head-tilt.png`, `head-near.png`, `head-far.png`, `jaw-open.png`, `jaw-closed.png`, `tracking-loss.png`, `tracking-recovery.png`, `scan-slice.png`, `scan-rotated.png`, `scan-offset.png` |

Measured checks from the rendered frames:
- Dark black-violet material: bone pixels in the close-up range from ~RGB (41, 16, 79) dark base
  to ~RGB (94, 40, 175) violet surface with controlled contour highlights up to ~RGB (152, 86, 236);
  disabling internal emission (`Glow` off) reduces lit bone area from 118k to 69k pixels.
- Adaptive skull scale converges to 1.75 / 2.50 / 3.50 for the three synthetic head sizes.
- Glass ruler labels adapt: `0 cm, 5 cm, 10 cm, 15 cm, 20 cm` at 2.4×1.5 (22.4×13.4 cm)
  and up to `30 cm` horizontally / `15 cm` vertically at 3.5×2.1 (33.4×19.4 cm).
- Slice Thickness `1` (default) reveals the full scan volume; `0.5` and `0.1` progressively narrow it.

## Deterministic 5-case benchmark (`results/benchmark.json`, SwiftShader WebGL2)

| Case | FPS | Mean frame ms | Draw calls | Triangles |
|---|---:|---:|---:|---:|
| no hands / no face | 919.5 | 1.09 | 20 | 342 |
| one hand | 587.4 | 1.70 | 49 | 161574 |
| two hands | 465.1 | 2.15 | 78 | 322806 |
| face only | 255.9 | 3.91 | 22 | 30111 |
| two hands + face | 214.8 | 4.66 | 80 | 352575 |

These numbers measure synthetic rendering only (no MediaPipe inference and no GPU on real
hardware); they are for regression comparison, not a claim of real-user performance.
