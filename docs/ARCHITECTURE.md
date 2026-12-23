# Architecture
Data flow per camera frame:
camera → pose / hand / face trackers → smoothing → GestureController → WindowController → SpatialScene → BodyRegionMapper → XRayRenderer (stencil clip)

| Folder | Role |
|---|---|
| camera | stream lifecycle and errors |
| tracking | the only MediaPipe code |
| core | types, coordinates, smoothing, performance |
| gestures | classification and state machine |
| spatial | coordinate mapping, window logic and 3D panel |
| xray | modes, region mapping, rendering |
| app | React UI; useBodyTracking owns the loop and all cleanup |

Coordinates: camera (0..1) → view (mirrored) → world (perspective projection). Depth is an estimate.
