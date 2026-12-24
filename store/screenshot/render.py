"""Rebuild the store screenshot from the real popup, using sample data.

    pip install playwright && playwright install chromium
    python store/screenshot/render.py
"""
import json, mimetypes, time
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
EXTENSION = HERE.parents[1] / 'extension'
NOW, H, D = int(time.time() * 1000), 3_600_000, 86_400_000

# Sample values shown in the screenshot.
STORE = {'state': {'snapshot': {'windows': [
        {'used': 27, 'reset': NOW + 4*H + 35*60000, 'duration': 18000},
        {'used': 4, 'reset': NOW + 6*D + 2*H + 35*60000, 'duration': 604800}],
        'balance': 0, 'plan': 'plus', 'at': NOW}}}

# Stand-in for the chrome.* APIs the popup uses.
STUB = f"""const S = {json.dumps(STORE)};
localStorage.setItem('theme', 'light');
window.chrome = {{
  storage: {{ local: {{ get(k, cb) {{ if (cb) cb(S); return Promise.resolve(S); }}, set: async () => {{}} }},
             onChanged: {{ addListener() {{}} }} }},
  i18n: {{ getUILanguage: () => 'en-US' }},
  runtime: {{ getURL: p => 'http://popup.test/' + p, sendMessage: async () => S.state || {{ ok: true }} }},
  tabs: {{ create() {{}} }}
}};"""


def serve(route):
    path = EXTENSION / route.request.url.split('popup.test/')[1]
    if path.is_file():
        route.fulfill(body=path.read_bytes(),
                      content_type=mimetypes.guess_type(path.name)[0] or 'application/json')
    else:
        route.abort()


with sync_playwright() as p:
    browser = p.chromium.launch()
    popup = browser.new_page(viewport={'width': 290, 'height': 600}, device_scale_factor=2)
    popup.route('**/*', serve)
    popup.add_init_script(STUB)
    popup.goto('http://popup.test/popup.html')
    popup.wait_for_timeout(1000)
    popup.locator('.container').screenshot(path=str(HERE / 'popup.png'))

    page = browser.new_page(viewport={'width': 1280, 'height': 800})
    page.goto((HERE / 'screenshot.html').as_uri())
    page.screenshot(path=str(HERE.parent / 'screenshot-1280x800.png'))
    browser.close()
