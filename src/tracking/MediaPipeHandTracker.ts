import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { Hand, HandTracker, Side } from '../core/hands';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
/** MediaPipe labels handedness for mirrored input; our frames are unmirrored, so swap. */
export function toHands(landmarks: { x: number; y: number; z: number }[][], handedness: { categoryName: string; score: number }[][], world?: { x: number; y: number; z: number }[][]): Hand[] {
  const hands: Hand[] = landmarks.map((points, i) => ({
    side: (handedness[i]?.[0]?.categoryName === 'Left' ? 'Right' : 'Left') as Side,
    score: handedness[i]?.[0]?.score ?? 0, stale: false,
    world: world?.[i]?.map(p => ({ x: p.x, y: p.y, z: p.z, visibility: 1 })),
    landmarks: points.map(p => ({ x: p.x, y: p.y, z: p.z, visibility: 1 })),
  })).sort((a, b) => b.score - a.score).slice(0, 2);
  if (hands.length === 2 && hands[0].side === hands[1].side) hands[1].side = hands[0].side === 'Left' ? 'Right' : 'Left';
  return hands;
}
export async function createHandTracker(): Promise<HandTracker> {
  const files = await FilesetResolver.forVisionTasks('/wasm');
  const make = (delegate: 'GPU' | 'CPU') => HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands: 2 });
  const model = await make('GPU').catch(() => make('CPU'));
  return {
    detect(video, t) { const out = model.detectForVideo(video, t); return toHands(out.landmarks, out.handedness, out.worldLandmarks); },
    close: () => model.close(),
  };
}
