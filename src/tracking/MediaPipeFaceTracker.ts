import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { Smoother } from '../core/smoothing';
import type { FaceData, Links } from '../xray/modes';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const links = (c: { start: number; end: number }[]): Links => c.map(l => [l.start, l.end] as const);
export async function createFaceTracker() {
  const files = await FilesetResolver.forVisionTasks('/wasm');
  const make = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numFaces: 1 });
  const model = await make('GPU').catch(() => make('CPU'));
  const mesh = links(FaceLandmarker.FACE_LANDMARKS_TESSELATION), contours = links(FaceLandmarker.FACE_LANDMARKS_CONTOURS);
  const smoother = new Smoother();
  return {
    detect(video: HTMLVideoElement, t: number): FaceData | null {
      const found = model.detectForVideo(video, t).faceLandmarks[0];
      const points = smoother.apply(found?.map(p => ({ x: p.x, y: p.y, z: p.z, visibility: 1 })) ?? [], t);
      return found ? { points, mesh, contours } : null;
    },
    close: () => model.close(),
  };
}
