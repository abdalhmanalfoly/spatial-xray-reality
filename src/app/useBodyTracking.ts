import { useEffect, useRef, useState } from 'react';
import { CameraManager, cameraError } from '../camera/CameraManager';
import { confidence } from '../core/coords';
import { Smoother } from '../core/smoothing';
import type { PoseTracker } from '../core/types';
import { SkeletonRenderer } from '../render/SkeletonRenderer';
import { createTracker } from '../tracking/MediaPipeTracker';
import { HAND_CONNECTIONS, HandStabilizer, type HandTracker } from '../core/hands';
import { GestureController, type HandState } from '../gestures/GestureController';
import { createHandTracker } from '../tracking/MediaPipeHandTracker';
import { DEFAULTS, SpatialScene, type Settings } from '../spatial/SpatialScene';
import type { AnatomyFeedback } from '../anatomy/AnatomyLayer';
import { WindowController, type Mode } from '../spatial/WindowController';
import type { Landmark } from '../core/types';
import { StableBody } from '../core/stability';
import { createFaceTracker } from '../tracking/MediaPipeFaceTracker';
import { needsFace, type FaceData } from '../xray/modes';
import { planeSize } from '../spatial/mapping';
import { PerfMonitor } from '../core/perf';
import { statusFor, type Status } from './status';

const NONE = { fps: 0, inference: 0, processing: 0, render: 0, dropped: 0, confidence: 0 };
const NO_TRACKING: AnatomyFeedback = {
  hand: { Left: { status: 'unavailable', detail: 'hand not tracked' }, Right: { status: 'unavailable', detail: 'hand not tracked' } },
  face: { status: 'unavailable', detail: 'face not tracked' },
};
const models = <T,>(p: Promise<T>) => p.catch(() => {
  throw new Error('The tracking models could not load. Check your internet connection, then press Start.');
});
export function useBodyTracking() {
  const video = useRef<HTMLVideoElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [session, setSession] = useState<{ deviceId?: string } | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState('');
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [activeId, setActiveId] = useState('');
  const [stats, setStats] = useState(NONE);

  const handCanvas = useRef<HTMLCanvasElement>(null);
  const [controller] = useState(() => new GestureController());
  const [hands, setHands] = useState<HandState[]>([]);
  const [events, setEvents] = useState<string[]>([]);
  const sceneCanvas = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<Mode>('closed');
  const [xray, setXray] = useState('');
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const live = useRef(settings); live.current = settings;
  const [full, setFull] = useState(false);
  const command = useRef<boolean | null>(null);
  const sizing = useRef<{ w: number; h: number } | null>(null);
  const [size, setSize] = useState({ w: 2.4, h: 1.5, pxW: 0, pxH: 0 });
  const [faceInfo, setFaceInfo] = useState('face model not loaded');
  const [tracking, setTracking] = useState<AnatomyFeedback>(NO_TRACKING);
  useEffect(() => controller.subscribe(e =>
    setEvents(list => [`${e.side} ${e.gesture}: ${e.type}`, ...list].slice(0, 5))), [controller]);

  useEffect(() => {
    if (!session) return;
    let dead = false, frame = 0, tracker: PoseTracker | undefined, renderer: SkeletonRenderer | undefined;
    let handTracker: HandTracker | undefined, handRenderer: SkeletonRenderer | undefined, shown = 0;
    let scene: SpatialScene | undefined, drawn = 0, presented = 0;
    const perf = new PerfMonitor();
    const panel = new WindowController();
    let world: Landmark[] = [];
    let body: Landmark[] = [], xrayText = '';
    const stable = new StableBody();
    let found: ReturnType<HandStabilizer['apply']> = [], face: FaceData | null = null, ticks = 0;
    let faceTracker: Awaited<ReturnType<typeof createFaceTracker>> | undefined, loadingFace = false;
    const stabilizer = new HandStabilizer();
    const camera = new CameraManager(), smoother = new Smoother(), el = video.current!;
    const fail = (e: unknown) => { if (dead) return; setError(cameraError(e)); setStatus('error'); setSession(null); };
    setError(''); setStatus('loading');
    (async () => {
      const stream = await camera.start(session.deviceId);
      if (!stream || dead) return;
      stream.getVideoTracks()[0].onended = () => fail(new Error('The camera disconnected. Reconnect it, then press Start.'));
      setActiveId(stream.getVideoTracks()[0].getSettings().deviceId ?? '');
      setCameras(await camera.list());
      el.srcObject = stream; await el.play();
      const t = await models(createTracker(full));
      if (dead) return t.close();
      tracker = t;
      const ht = await models(createHandTracker());
      if (dead) return ht.close();
      handTracker = ht;
      handRenderer = new SkeletonRenderer(handCanvas.current!,
        [...HAND_CONNECTIONS, ...HAND_CONNECTIONS.map(([a, b]) => [a + 21, b + 21] as const)], 42, 0x9dffb0);
      handRenderer.resize(el.videoWidth, el.videoHeight);
      renderer = new SkeletonRenderer(canvas.current!);
      renderer.resize(el.videoWidth, el.videoHeight);
      el.parentElement!.style.setProperty('--ar', String(el.videoWidth / el.videoHeight));
      scene = new SpatialScene(sceneCanvas.current!, el.videoWidth, el.videoHeight);
      let lastTime = -1;
      const onFrame = (_: number, meta: VideoFrameCallbackMetadata) => {
        presented = meta.presentedFrames;
        if (!dead) el.requestVideoFrameCallback(onFrame);
      };
      el.requestVideoFrameCallback?.(onFrame);
      const loop = (now: number) => {
        if (dead) return;
        try {
          let updateUi = false;
          if (el.currentTime !== lastTime) {
            lastTime = el.currentTime;
            const start = performance.now();
            const r = tracker!.detect(el, now);
            const points = smoother.apply(r.landmarks, now);
            if (!canvas.current!.hidden) renderer!.draw(points);
            world = r.world ?? [];
            body = stable.apply(points, now);
            found = stabilizer.apply(handTracker!.detect(el, now), now);
            const inferred = performance.now();
            controller.update(found, now, el.videoWidth / el.videoHeight);
            if (needsFace(live.current.mode)) {
              if (faceTracker) { if (ticks++ % 2 === 0) face = faceTracker.detect(el, now); }
              else if (!loadingFace) {
                loadingFace = true; setFaceInfo('face model loading');
                createFaceTracker().then(f => { if (dead) f.close(); else faceTracker = f; })
                  .catch(() => { loadingFace = false; setFaceInfo('face model failed to load'); setSettings(s => ({ ...s, mode: 'hand' })); });
              }
            } else face = null;
            const faceDone = performance.now();
            if (faceTracker && now - shown >= 100) setFaceInfo(face ? 'face tracked' : 'no face');
            if (command.current !== null) { panel.setOpen(command.current); command.current = null; }
            if (sizing.current) { panel.resize(sizing.current.w, sizing.current.h); sizing.current = null; }
            panel.update(controller.hands, now, el.videoWidth / el.videoHeight);
            if (!handCanvas.current!.hidden) handRenderer!.draw(found.flatMap(f => f.landmarks));
            updateUi = now - shown >= 100;
            if (updateUi) { shown = now; setHands(controller.hands); setMode(panel.state.mode);
              const f = scene!.frame, plane = planeSize(f.z, el.videoWidth / el.videoHeight);
              setSize({ w: panel.state.w, h: panel.state.h, pxW: Math.round(f.w * Math.cos(f.yaw) / plane.w * el.clientWidth), pxH: Math.round(f.h / plane.h * el.clientHeight) }); }
            perf.frame(presented, r.latencyMs + (inferred - start - r.latencyMs) + (faceDone - inferred), performance.now() - start);
          }
          const sample = perf.sample(now);
          if (sample) {
            const c = confidence(body);
            setStats({ ...sample, confidence: c });
            setStatus(statusFor(body.length, c));
          }
          const t0 = performance.now();
          const seen = scene!.render(panel.state, controller.hands, Math.min((now - (drawn || now)) / 1000, 0.1),
            { body, world, hands: found, face }, now, live.current);
          const text = seen ? 'X-ray: tracking inside the window' : 'X-ray: nothing tracked inside the window';
          if (text !== xrayText) setXray(xrayText = text);
          if (updateUi) setTracking({ ...scene!.tracking,
            hand: { ...scene!.tracking.hand }, face: { ...scene!.tracking.face } });
          perf.render(performance.now() - t0); drawn = now;
          frame = requestAnimationFrame(loop);
        } catch (e) { fail(e); }
      };
      frame = requestAnimationFrame(loop);
    })().catch(fail);
    return () => {
      dead = true; cancelAnimationFrame(frame); camera.stop(); tracker?.close(); renderer?.draw([]); renderer?.dispose();
      faceTracker?.close(); setFaceInfo('face model not loaded'); handTracker?.close(); handRenderer?.draw([]); handRenderer?.dispose(); controller.reset(); setHands([]); setEvents([]); setXray('');
      scene?.dispose(); setMode('closed');
      el.srcObject = null; setStats(NONE); setTracking(NO_TRACKING);
    };
  }, [session, full]);

  return { size, sizing, settings, setSettings, full, setFull, command, faceInfo, tracking, xray, sceneCanvas, mode, video, canvas, handCanvas, hands, events, status, error, cameras, activeId, stats, running: !!session,
    start: (deviceId?: string) => setSession({ deviceId }),
    stop: () => { setSession(null); setStatus('idle'); } };
}
