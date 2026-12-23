/** Image space: x,y in 0..1, origin top-left, unmirrored. z is relative to the hips. */
export interface Landmark { x: number; y: number; z: number; visibility: number }
export interface TrackingResult { landmarks: Landmark[]; world?: Landmark[]; timestampMs: number; latencyMs: number }
export interface PoseTracker { detect(video: HTMLVideoElement, timestampMs: number): TrackingResult; close(): void }
export const LANDMARK_COUNT = 33;
export const VISIBLE = 0.5;
