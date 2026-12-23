"""Browser lifecycle checks with Chromium's FAKE camera. Model downloads are blocked on purpose.
Run: npm run build && npx vite preview --port 5311, then python3 tests/e2e/smoke.py"""
from playwright.sync_api import sync_playwright
URL = 'http://localhost:5311'
def run(p, flags, expect):
    b = p.chromium.launch(args=['--use-fake-device-for-media-stream', *flags])
    g = b.new_page(); errors = []
    g.on('pageerror', lambda e: errors.append(str(e)))
    g.route('https://storage.googleapis.com/**', lambda r: r.abort())
    if 'denied' in expect:  # headless Chromium cannot produce a real denial, so it is simulated
        g.add_init_script("navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotAllowedError') }")
    g.goto(URL)
    for attempt in ('start', 'restart', 'after refresh'):
        if attempt == 'after refresh': g.reload()
        g.get_by_role('button', name='Start camera').click()
        g.get_by_text(expect).wait_for(timeout=30000)
        g.get_by_role('button', name='Start camera').wait_for()
        assert g.evaluate('document.querySelector("video").srcObject === null'), 'camera not released'
        print('PASS', expect, '-', attempt)
    assert not errors, errors
    b.close()
with sync_playwright() as p:
    run(p, [], 'permission was denied')
    run(p, ['--use-fake-ui-for-media-stream'], 'models could not load')
