type Media = Pick<MediaDevices, 'getUserMedia' | 'enumerateDevices'>;
export class CameraManager {
  private stream: MediaStream | null = null;
  private generation = 0;
  constructor(private media: Media | undefined = globalThis.navigator?.mediaDevices) {}
  /** Resolves null if stop() or a newer start() superseded this request. */
  async start(deviceId?: string): Promise<MediaStream | null> {
    this.stop();
    const mine = this.generation;
    if (!this.media) throw new Error('Camera access needs localhost or HTTPS.');
    const stream = await this.media.getUserMedia({ audio: false, video: {
      width: { ideal: 1280 }, height: { ideal: 720 },
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}) } });
    if (mine !== this.generation) { stream.getTracks().forEach(t => t.stop()); return null; }
    return (this.stream = stream);
  }
  stop() { this.generation++; this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; }
  async list() { return (await this.media?.enumerateDevices() ?? []).filter(d => d.kind === 'videoinput'); }
}
export function cameraError(e: unknown): string {
  switch ((e as Error)?.name) {
    case 'NotAllowedError': return 'Camera permission was denied. Allow it in your browser’s site settings, then press Start.';
    case 'NotSupportedError': return 'This browser cannot provide a camera. Try a current version of Chrome or Edge.';
    case 'NotFoundError': return 'No camera found. Connect one, then press Start.';
    case 'NotReadableError': return 'The camera is busy. Close other apps using it, then press Start.';
    case 'OverconstrainedError': return 'That camera is unavailable. Choose another one.';
    default: return (e as Error)?.message || 'The camera could not start.';
  }
}
