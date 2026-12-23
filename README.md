# SXR: Spatial X-Ray Reality
A webcam app that shows tracked landmarks inside a hand-controlled 3D window. **Not a medical tool; it cannot see inside the body.**

## Install and develop
Needs Node.js, a webcam and internet access (models download from storage.googleapis.com).
```
npm ci
npm run dev        # http://localhost:5173
npm test
npm run typecheck
npm run build && npm run preview
```
## Camera permission
Use localhost or HTTPS. If blocked, allow the camera in the browser's site settings (and in the operating system's privacy settings), then press Start camera.

## Controls
| Action | Gesture |
|---|---|
| Open | open palm, 0.7 s |
| Grab and move | pinch on the window; hand size changes depth |
| Resize | pinch with the second hand while grabbing |
| Release | open the pinch |
| Close | fist, 1 s, when not grabbing |

## Troubleshooting
- Models could not load: check the connection, firewall or ad blocker.
- Camera busy: close other apps using it.
- Low FPS: use body mode, leave the full model off, close other tabs.
- Poor tracking: add front light and keep hands and body in frame.

## Known limitations
- Inference runs on the main thread. One person, one face.
- Depth is estimated, the skeleton is not anatomical, and it can trail fast motion.
- Gesture thresholds are not tuned on real users.
- Real camera behaviour has not been verified.
