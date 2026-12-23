export type Status = 'idle' | 'loading' | 'searching' | 'tracking' | 'error';
export const statusFor = (landmarkCount: number, conf: number): Status =>
  landmarkCount && conf >= 0.3 ? 'tracking' : 'searching';
