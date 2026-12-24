"""Deterministic synthetic validation + benchmark runner for the real SpatialScene pipeline.

Uses original public/models/arm.glb and skull.glb, synthetic landmarks from
src/validation/synthetic.ts, and Chromium SwiftShader WebGL2. NO camera is used.

Run: npm run dev -- --port 5173 --strictPort
     python tests/e2e/validate.py [base_url]
Outputs: results/validation.json, results/benchmark.json, results/screenshots/*.png
"""
import json
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173').rstrip('/')
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'results'
SHOTS = OUT / 'screenshots'
CHROME = 'C:/Users/A1/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe'
CASES = [
    'open-hand', 'fist', 'pinch', 'spread', 'rotated', 'hands',
    'head-yaw', 'head-tilt', 'head-near', 'head-far',
    'jaw-open', 'jaw-closed', 'tracking-loss', 'tracking-recovery',
    'scan-slice', 'scan-rotated', 'scan-offset', 'combined',
    'v4-hand-full', 'v4-skull-full', 'v4-material-closeup', 'v4-emission-off',
    'v4-scale-small', 'v4-scale-medium', 'v4-scale-large',
    'v4-ruler-default', 'v4-ruler-resized',
    'v4-band-default', 'v4-band-half', 'v4-band-thin',
]


def main():
    OUT.mkdir(exist_ok=True)
    SHOTS.mkdir(exist_ok=True)
    with sync_playwright() as p:
        kw = {'args': ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl']}
        if os.path.exists(CHROME):
            kw['executable_path'] = CHROME
        browser = p.chromium.launch(**kw)
        page = browser.new_page(viewport={'width': 1280, 'height': 720})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append('console: ' + m.text)
                if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        page.on('response', lambda r: errors.append(f'HTTP {r.status}: {r.url}')
                if r.status >= 400 and 'favicon.ico' not in r.url else None)

        def get(name, query):
            page.goto(f'{BASE}/harness.html?{query}')
            page.wait_for_function('window.result !== undefined', timeout=90000)
            return page.evaluate('window.result')

        for case in CASES:
            r = get(case, f'case={case}')
            assert r['synthetic'] is True
            page.screenshot(path=str(SHOTS / f'{case}.png'))
            print(f'SHOT {case}: calls={r["calls"]} tris={r["triangles"]} '
                  f'face={r["tracking"]["face"]["status"]} '
                  f'L={r["tracking"]["hand"]["Left"]["status"]} R={r["tracking"]["hand"]["Right"]["status"]}')
        validation = get('validate', 'suite=validate')
        benchmark = get('benchmark', 'suite=benchmark')
        assert not errors, errors
        (OUT / 'validation.json').write_text(json.dumps(validation, indent=2), encoding='utf-8')
        (OUT / 'benchmark.json').write_text(json.dumps(benchmark, indent=2), encoding='utf-8')
        for c in benchmark['cases']:
            print(f'BENCH {c["name"]}: {c["fps"]:.1f} FPS, {c["meanFrameMs"]:.2f} ms, {c["calls"]} calls, '
                  f'{c["triangles"]} triangles')
        browser.close()
    print('Wrote synthetic results to', OUT)


if __name__ == '__main__':
    main()
