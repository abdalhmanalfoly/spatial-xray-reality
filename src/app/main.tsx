import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MODES, type Mode } from '../xray/modes';
import { useBodyTracking } from './useBodyTracking';
import './style.css';
const STATUS = { idle: 'Camera off', loading: 'Starting', searching: 'Looking for a body', tracking: 'Tracking', error: 'Stopped' };
const HINT = {
  closed: 'Hold an open palm to open the window.',
  idle: 'Pinch on the window to grab it, or hold a fist to close it.',
  dragging: 'Dragging. Pinch with your other hand to resize.',
  resizing: 'Resizing. Move your hands apart or together.',
};
const TOGGLES = { glow: 'Glow', scan: 'Scan line', depth: 'Depth shading', labels: 'Joint labels' } as const;
function App() {
  const t = useBodyTracking();
  const [debug, setDebug] = useState(false), [skeleton, setSkeleton] = useState(false);
  const ms = (n: number) => `${n.toFixed(1)} ms`;
  return <main>
    <header><h1>SXR</h1><output className={t.status}>{STATUS[t.status]}</output>
      <button onClick={() => t.running ? t.stop() : t.start()}>{t.running ? 'Stop camera' : 'Start camera'}</button></header>
    <div className="stage">
      <div>
        <div className="view">
          <video ref={t.video} muted playsInline />
          <canvas ref={t.canvas} hidden={!skeleton} />
          <canvas ref={t.handCanvas} hidden={!debug} />
          <canvas ref={t.sceneCanvas} className="scene" />
          {(!t.running || t.status === 'loading') && <p role="status">{t.error ||
            (t.running ? 'Starting the camera and loading tracking models…' : 'Press Start camera and step back until your body is in frame.')}</p>}
        </div>
        <p aria-live="polite">{t.running && `${HINT[t.mode]} ${t.mode !== 'closed' ? t.xray : ''}`}</p>
      </div>
      <aside>
        <label>Camera<select value={t.activeId} disabled={!t.cameras.length} onChange={e => t.start(e.target.value)}>
          {t.cameras.map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || `Camera ${i + 1}`}</option>)}
        </select></label>
        <label>X-ray mode<select value={t.settings.mode} onChange={e => t.setSettings({ ...t.settings, mode: e.target.value as Mode })}>
          {Object.entries(MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select></label>
        <button disabled={!t.running} onClick={() => { t.command.current = true; }}>Open or reset window</button>
        <button disabled={!t.running} onClick={() => { t.command.current = false; }}>Close window</button>
        <details><summary>Visual settings</summary>
          {(Object.keys(TOGGLES) as (keyof typeof TOGGLES)[]).map(k => <label key={k}>
            <input type="checkbox" checked={t.settings[k]} onChange={e => t.setSettings({ ...t.settings, [k]: e.target.checked })} /> {TOGGLES[k]}</label>)}
          <label>Turn (estimated depth)<input type="range" min={-1.2} max={1.2} step={0.1} value={t.settings.angle}
            onChange={e => t.setSettings({ ...t.settings, angle: +e.target.value })} /></label>
          <label><input type="checkbox" checked={t.full} onChange={e => t.setFull(e.target.checked)} /> Full body model (slower, restarts)</label>
        </details>
        <details><summary>Performance</summary>
          <dl>{[['FPS', t.stats.fps.toFixed(0)], ['Inference', ms(t.stats.inference)], ['Frame processing', ms(t.stats.processing)],
            ['Render', ms(t.stats.render)], ['Dropped frames', t.stats.dropped]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </details>
        <details><summary>Tracking and debug</summary>
          <p>Body {Math.round(t.stats.confidence * 100)}%, hands {t.hands.map(h => `${h.side} (${h.gesture})`).join(', ') || 'none'}, {t.faceInfo}.</p>
          <label><input type="checkbox" checked={debug} onChange={e => setDebug(e.target.checked)} /> Hand landmarks</label>
          <label><input type="checkbox" checked={skeleton} onChange={e => setSkeleton(e.target.checked)} /> Full body skeleton</label>
          <ul aria-label="Recent gesture events">{t.events.map((e, i) => <li key={i}>{e}</li>)}</ul>
        </details>
        <p>Lines join estimated landmarks. They are not bones seen by the camera.{t.settings.angle !== 0 && ' The turned view does not line up with the video.'}</p>
      </aside>
    </div>
  </main>;
}
createRoot(document.getElementById('root')!).render(<App />);
