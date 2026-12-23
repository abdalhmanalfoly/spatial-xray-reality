import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { normalize } from '../core/coords';
import type { PoseTracker } from '../core/types';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
/** The only file that knows about MediaPipe. */
export async function createTracker(full = false): Promise<PoseTracker> {
  const files = await FilesetResolver.forVisionTasks('/wasm');
  const make = (delegate: 'GPU' | 'CPU') => PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: full ? MODEL.replaceAll('lite', 'full') : MODEL, delegate }, runningMode: 'VIDEO', numPoses: 1 });
  const model = await make('GPU').catch(() => make('CPU'));
  return {
    detect(video, timestampMs) {
      const t0 = performance.now();
      const out = model.detectForVideo(video, timestampMs);
      return { world: normalize(out.worldLandmarks[0] ?? []), landmarks: normalize(out.landmarks[0] ?? []), timestampMs, latencyMs: performance.now() - t0 };
    },
    close: () => model.close(),
  };
}
