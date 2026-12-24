import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Mode } from '../xray/modes';
import { useBodyTracking } from './useBodyTracking';
import './style.css';
import { SKULL_ENLARGE, SKULL_RANGE } from '../anatomy/headScale';
import { RANGES, SCAN } from '../anatomy/volume';
const STATUS = { idle: 'Camera off', loading: 'Starting', searching: 'Looking for a body', tracking: 'Tracking', error: 'Stopped' };
const HINT = {
  closed: 'Hold an open palm to open the window.',
  idle: 'Pinch on the window to grab it, or hold a fist to close it.',
  dragging: 'Dragging. Pinch with your other hand to resize.',
  resizing: 'Resizing. Move your hands apart or together.',
};
const TOGGLES = { glow: 'Glow', scan: 'X-ray scan', depth: 'Depth shading' } as const;
function App() {
  const t = useBodyTracking();
  const [debug, setDebug] = useState(false);
  const [panel, setPanel] = useState(true), [lock, setLock] = useState(true);
  const ms = (n: number) => `${n.toFixed(1)} ms`;
  const resize = (key: 'w' | 'h', v: number) => {
    const { w, h } = t.size;
    if (!lock) { t.sizing.current = { w, h, [key]: v }; return; }
    // one scale for both sides, limited so neither leaves its range
    const k = Math.max(1 / w, 0.7 / h, Math.min(v / t.size[key], 4 / w, 3 / h));
    t.sizing.current = { w: w * k, h: h * k };
  };
  const setSkull = (v: number) => t.setSettings(s => ({ ...s,
    skull: Math.round(Math.min(SKULL_RANGE.max, Math.max(SKULL_RANGE.min, v)) * 100) / 100 }));
  return <main>
    <div className="view">
      <video ref={t.video} muted playsInline />
      <canvas ref={t.canvas} hidden />
      <canvas ref={t.handCanvas} hidden={!debug} />
      <canvas ref={t.sceneCanvas} className="scene" />
    </div>
    <button className="toggle" aria-expanded={panel} aria-controls="panel" onClick={() => setPanel(!panel)}>{panel ? '✕ Close' : '☰ Controls'}</button>
    {(!t.running || t.status === 'loading') && <p role="status">{t.error ||
      (t.running ? 'Starting the camera and loading tracking models…' : 'Press Start camera and step back until your body is in frame.')}</p>}
    <p className="hint" aria-live="polite">{t.running && `${HINT[t.mode]} ${t.mode !== 'closed' ? t.xray : ''}`}</p>
    <aside id="panel" className={panel ? 'open' : ''}>
      <h1>SXR</h1><output className={t.status}>{STATUS[t.status]}{t.running && ` · ${t.stats.fps.toFixed(0)} FPS`}</output>
      <details open><summary>Camera</summary>
        <button className="primary" onClick={() => t.running ? t.stop() : t.start()}>{t.running ? 'Stop camera' : 'Start camera'}</button>
        <select aria-label="Camera" value={t.activeId} disabled={!t.cameras.length} onChange={e => t.start(e.target.value)}>
          {t.cameras.map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || `Camera ${i + 1}`}</option>)}
        </select></details>
      <details open><summary>Tracking</summary>
        <ul className="track-list" aria-label="Tracking status">
          {(['Left', 'Right'] as const).map(side => <li key={side}><span className={t.tracking.hand[side].status}>
            {side} hand: {t.tracking.hand[side].status}</span><small>{t.tracking.hand[side].detail}</small></li>)}
          <li><span className={t.tracking.face.status}>Head: {t.tracking.face.status}</span><small>{t.tracking.face.detail}</small></li>
        </ul>
        <p className="model-status">{t.faceInfo}</p>
        <label>Full body model (restarts)<input type="checkbox" checked={t.full} onChange={e => t.setFull(e.target.checked)} /></label></details>
      <details open><summary>X-Ray visualization</summary>
        <select aria-label="X-ray mode" value={t.settings.mode} onChange={e => t.setSettings({ ...t.settings, mode: e.target.value as Mode })}>
          {(['combined', 'face', 'hand'] as const).map(k => <option key={k} value={k}>{{ combined: 'Head and hands', face: 'Head only', hand: 'Hands only' }[k]}</option>)}
        </select>
        {(Object.keys(TOGGLES) as (keyof typeof TOGGLES)[]).map(k => <label key={k}>{TOGGLES[k]}
          <input type="checkbox" checked={t.settings[k]} onChange={e => t.setSettings({ ...t.settings, [k]: e.target.checked })} /></label>)}{RANGES.map(([k, label, min, max, step]) => <label key={k}>{label} <b>{t.settings.volume[k]}</b>
          <input type="range" min={min} max={max} step={step} value={t.settings.volume[k]}
            onChange={e => t.setSettings({ ...t.settings, volume: { ...t.settings.volume, [k]: +e.target.value } })} /></label>)}
        <button onClick={() => t.setSettings({ ...t.settings, volume: SCAN })}>Reset scan</button></details>
      <details open><summary>Skull size</summary>
        <label>Size <b>{Math.round(t.settings.skull * 100)}%</b>
          <input type="range" {...SKULL_RANGE} value={t.settings.skull} onChange={e => setSkull(+e.target.value)} /></label>
        <button onClick={() => setSkull(t.settings.skull - SKULL_RANGE.step)}>− Smaller</button>
        <button onClick={() => setSkull(t.settings.skull + SKULL_RANGE.step)}>+ Bigger</button>
        <button onClick={() => setSkull(SKULL_ENLARGE)}>Reset size</button></details>
      <details open><summary>Window size</summary>
        {(['w', 'h'] as const).map(k => <label key={k}>{k === 'w' ? 'Width' : 'Height'} <b>{t.mode === 'closed' ? '—' : `${k === 'w' ? t.size.pxW : t.size.pxH} px`}</b>
          <input type="range" min={k === 'w' ? 1 : 0.7} max={k === 'w' ? 4 : 3} step={0.05} value={t.size[k]} disabled={t.mode === 'closed'}
            onChange={e => resize(k, +e.target.value)} /></label>)}
        <label title="Scale width and height together">Lock aspect ratio<input type="checkbox" checked={lock} onChange={e => setLock(e.target.checked)} /></label>
        <button disabled={t.mode === 'closed'} onClick={() => { t.sizing.current = { w: 2.4, h: 1.5 }; }}>Reset size</button></details>
      <details><summary>Gesture controls</summary>
        <p>Open palm opens. Pinch drags, a second pinch resizes. Fist closes.</p>
        <button disabled={!t.running} onClick={() => { t.command.current = true; }}>Open or reset window</button>
        <button disabled={!t.running} onClick={() => { t.command.current = false; }}>Close window</button></details>
      <details><summary>Performance and debugging</summary>
        <dl>{[['FPS', t.stats.fps.toFixed(0)], ['Inference', ms(t.stats.inference)], ['Frame processing', ms(t.stats.processing)],
          ['Render', ms(t.stats.render)], ['Dropped frames', t.stats.dropped]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <label>Hand landmarks<input type="checkbox" checked={debug} onChange={e => setDebug(e.target.checked)} /></label>
        <ul aria-label="Recent gesture events">{t.events.map((e, i) => <li key={i}>{e}</li>)}</ul></details>
    </aside>
  </main>;
}
createRoot(document.getElementById('root')!).render(<App />);
