#!/usr/bin/env python3
"""Build a self-contained review HTML from the repository root.

The preview uses isolated storage keys, embeds the original audio pack,
removes service-worker/cache operations and does not seed example records.
Run after editing app files to refresh build/preview/harukana-ui-preview.html.
Personal recordings are selected locally and are never embedded.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import html as html_module
import json
import mimetypes
import re
import subprocess
import tempfile
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

BASE = Path(__file__).resolve().parents[1]


def replace_once(text: str, before: str, after: str, label: str) -> str:
    count = text.count(before)
    if count != 1:
        raise ValueError(f'{label}: expected one anchor, found {count}')
    return text.replace(before, after, 1)


def replace_between(text: str, start: str, end: str, replacement: str, label: str) -> str:
    if text.count(start) != 1 or text.count(end) != 1:
        raise ValueError(f'{label}: source boundary changed')
    a = text.index(start)
    b = text.index(end, a)
    return text[:a] + replacement + text[b:]


class TagReader(HTMLParser):
    def __init__(self, text: str):
        super().__init__(convert_charrefs=True)
        self.tag = ''
        self.attrs: dict[str, str | None] = {}
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        if not self.tag:
            self.tag = tag
            self.attrs = dict(attrs)

    handle_startendtag = handle_starttag


class PreviewReferences(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.references = []
        self.ids = []
        self.scripts = 0
        self.external_scripts = []
        self.links = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get('id'):
            self.ids.append(attrs['id'])
        if tag == 'script':
            self.scripts += 1
            if attrs.get('src'):
                self.external_scripts.append(attrs['src'])
        if tag == 'link':
            self.links.append(attrs)
        for attribute in ('src', 'href', 'poster', 'srcset'):
            if attrs.get(attribute):
                self.references.append((tag, attribute, attrs[attribute]))

    handle_startendtag = handle_starttag


PREVIEW_CSS = """
/* This banner belongs only to the isolated preview, not to the production UI. */
.preview-notice { grid-column: 1 / -1; position: relative; margin: 0 0 16px; color: var(--ink-2); font: inherit; }
.preview-notice > summary { display: inline-flex; align-items: center; min-height: 40px; padding: 8px 13px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface-solid); color: var(--ink-2); font-size: .875rem; line-height: 1.5; cursor: pointer; list-style: none; }
.preview-notice > summary::-webkit-details-marker { display: none; }
.preview-notice[open] > summary { color: var(--shu); }
.preview-notice-body { margin-top: 9px; padding: 15px 17px; border: 1px solid var(--line); border-radius: 16px; background: var(--surface-solid); font-size: .875rem; line-height: 1.8; }
.preview-notice-body p { margin: 0; }
.preview-notice-body p + p { margin-top: 7px; }
.preview-storage-warning { padding-top: 9px; color: var(--bad); font-weight: 700; }
"""

PREVIEW_NOTICE = """
    <details class="preview-notice" id="preview-notice">
      <summary>미리보기 · 별도 기록</summary>
      <div class="preview-notice-body">
        <p>이 파일에서 직접 공부하고 테마를 바꿔 볼 수 있어요. 학습 기록은 실제 앱과 분리해 보관해요.</p>
        <p>문장·퀴즈와 기존 학습 음성 __AUDIO_COUNT__개가 파일 안에 있어 인터넷 없이 열 수 있어요. 여행 문장 듣기는 기기의 일본어 음성이 필요하고, 유튜브 영상은 인터넷에 연결해서 열어요.</p>
        <p class="preview-storage-warning" id="preview-storage-warning" role="status" hidden>이 환경에서는 기록을 계속 저장할 수 없어 임시로 공부하고 있어요. 창을 닫기 전에 필요한 기록을 파일로 저장해 주세요.</p>
      </div>
    </details>
"""

STORAGE_ADAPTER = r"""
// Preview-only lexical storage adapter. Never enumerates or changes app storage.
const HARUKANA_PREVIEW_STORAGE = (() => {
  const allowed = new Set(['harukana:preview:v1', 'harukana:preview:travel:v1']);
  const memory = new Map();
  let temporary = false;
  const check = key => { if (!allowed.has(key)) throw new Error('Unexpected preview storage key'); };
  const disclose = () => {
    temporary = true;
    const warning = document.getElementById('preview-storage-warning');
    if (warning) warning.hidden = false;
    const notice = document.getElementById('preview-notice');
    if (notice) notice.open = true;
  };
  return Object.freeze({
    getItem(key) {
      check(key);
      if (memory.has(key)) return memory.get(key);
      if (temporary) return null;
      try {
        const value = window.localStorage.getItem(key);
        if (value !== null) memory.set(key, value);
        return value;
      }
      catch (_) { disclose(); return null; }
    },
    setItem(key, value) {
      check(key);
      value = String(value);
      memory.set(key, value);
      if (temporary) return;
      try { window.localStorage.setItem(key, value); }
      catch (_) { disclose(); }
    },
    setItemStrict(key, value) {
      check(key);
      value = String(value);
      if (temporary) throw new Error('Preview permanent storage is unavailable');
      try { window.localStorage.setItem(key, value); }
      catch (error) { disclose(); throw error; }
      memory.set(key, value);
    },
    get temporary() { return temporary; }
  });
})();
"""


def preview_app(source: str, audio_count: int) -> str:
    source = replace_once(source, "const STORE_KEY = 'harukana:v1';",
                          "const STORE_KEY = 'harukana:preview:v1';", 'preview main key')
    # Only callers in this generated copy use the adapter. No Storage prototype patch.
    source = source.replace('localStorage.getItem(', 'HARUKANA_PREVIEW_STORAGE.getItem(')
    source = source.replace('localStorage.setItem(', 'HARUKANA_PREVIEW_STORAGE.setItem(')
    # Import must persist atomically before replacing the live state or reloading.
    # The normal study adapter may use memory when storage is unavailable, but a
    # reload immediately after such an import would throw that memory away.
    source = replace_once(source,
        '    state = normalize(data.state);\n    save();\n    location.reload();',
        '''    const nextState = normalize(data.state);
    try {
      HARUKANA_PREVIEW_STORAGE.setItemStrict(STORE_KEY, JSON.stringify(nextState));
    } catch (_) {
      toast('미리보기 기록을 저장할 수 없어 불러오지 않았어요. 지금 기록은 그대로예요.');
      return;
    }
    state = nextState;
    location.reload();''',
        'preview atomic base backup import')
    source = replace_once(source, '      a.src = file;',
                          '      a.src = HARUKANA_PREVIEW_AUDIO[file];', 'embedded player source')

    pack = f'''// Preview-only: all {audio_count} original MP3 files are already inside this HTML.
async function renderPackStatus() {{
  $('#pack-download').hidden = true;
}}
if (PACK) {{
  $('#pack-credit').textContent = ` · 음성: ${{PACK.credit}}`;
  $('#pack-desc').textContent = `기존 학습 음성 {audio_count}개가 이 파일에 포함되어 있어요 · ${{PACK.credit}}`;
  $('#pack-download').hidden = true;
}}

'''
    source = replace_between(source, '// 캐릭터 목소리 파일을 한 번에 받아 두기',
                             '// 백업: 기록을 파일로 저장하고 불러오기', pack, 'embedded audio status')

    # Keep the existing video links, but thumbnails must not need a first network load.
    source, n = re.subn(r'^\s*const thumb = v\.id \?.*?;\s*$',
                        "        const thumb = '<span class=\"list-tag\">유튜브 강의</span>';",
                        source, count=1, flags=re.MULTILINE)
    if n != 1:
        raise ValueError('video thumbnail expression changed')

    # A downloaded HTML is already a complete local copy; do not advertise installation.
    source = replace_between(source,
        '/* ---------- 15. 설치 · 업데이트 · 시작하기 ---------- */',
        '// 배경에 흩날리는 벚꽃잎',
        "/* Preview only: the standalone file does not register a PWA. */\nfunction renderInstall() { $('#install-card').hidden = true; }\n\n",
        'preview install controls')

    offline = '''  // Preview-only status: embedded files, not a simulated service-worker cache.
  async function checkOffline() {
    $('#travel-offline-status').textContent = '문장·발음·퀴즈가 이 HTML 파일에 포함되어 있어 인터넷 없이 열 수 있어요. 여행 듣기는 기기의 일본어 음성을 사용해요.';
    $('#travel-offline-prepare').textContent = '이 파일에 포함된 자료 확인';
    $('#travel-offline-prepare').disabled = false;
  }
'''
    source = replace_between(source, '  async function offlineMessage(prepare) {',
                             '  function touch()', offline, 'preview offline information')

    marker = '// 서비스 워커: 인터넷 없이도 열리고, 새 버전이 나오면 알려줘요'
    if source.count(marker) != 1:
        raise ValueError('service worker boundary changed')
    before, sw_tail = source.split(marker, 1)
    if not sw_tail.lstrip().startswith("if (!ANDROID && 'serviceWorker' in navigator") or not sw_tail.rstrip().endswith('}'):
        raise ValueError('unexpected content after service worker boundary')
    source = before + '// Preview uses embedded assets and intentionally registers no service worker.\n'
    source = source.replace('`harukana-backup-${dateKey()}.json`', '`harukana-preview-backup-${dateKey()}.json`')
    source = source.replace('`harukana-travel-${C.dayKey()}.json`', '`harukana-preview-travel-${C.dayKey()}.json`')
    if 'navigator.serviceWorker' in source or re.search(r'\bcaches\.', source):
        raise ValueError('preview still contains a live service-worker/cache access')
    return source


def verify_preview_import_atomicity(app_js: str) -> dict:
    """Run the generated adapter/import handler in VM fixtures, without a browser."""
    normalize = app_js[app_js.index('function defaultState()'):app_js.index('function loadState()')]
    start = app_js.index("$('#backup-file').addEventListener('change'")
    end = app_js.index("$('#set-reset').addEventListener", start)
    handler = app_js[start:end]
    payload = json.dumps({'adapter': STORAGE_ADAPTER, 'normalize': normalize, 'handler': handler}, ensure_ascii=False)
    fixture = r'''
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = __PAYLOAD__;
const key = 'harukana:preview:v1';
const old = { settings: { theme: 'dark' }, chars: { 'あ': { c: 3, w: 1, due: '2026-12-03' } }, totals: { n: 4, ok: 3 } };
const incoming = { app: 'harukana', version: 2, state: { settings: { theme: 'light' }, chars: { 'い': { c: 7, w: 0, due: '2026-12-04' } }, totals: { n: 7, ok: 7 } } };
const cases = [];
async function run(name, mode, previousTemporaryStudy = false) {
  const oldRaw = JSON.stringify(old);
  const native = new Map([[key, oldRaw], ['harukana:v1', 'REAL_APP_RECORDS_UNCHANGED']]);
  const calls = [], messages = [];
  const warning = { hidden: true }, notice = { open: false };
  let reloads = 0, currentMode = mode, onImport;
  const storage = {
    getItem(k) {
      calls.push(['get', k]);
      if (currentMode === 'blocked') throw Object.assign(new Error('Blocked'), { name: 'SecurityError' });
      return native.get(k) ?? null;
    },
    setItem(k, value) {
      calls.push(['set', k]);
      if (currentMode === 'blocked' || currentMode === 'quota') throw Object.assign(new Error('Cannot save'), { name: currentMode === 'quota' ? 'QuotaExceededError' : 'SecurityError' });
      native.set(k, String(value));
    }
  };
  const context = vm.createContext({
    window: { localStorage: storage },
    document: { getElementById: id => id === 'preview-storage-warning' ? warning : id === 'preview-notice' ? notice : null },
    $: selector => { assert.equal(selector, '#backup-file'); return { addEventListener: (type, fn) => { assert.equal(type, 'change'); onImport = fn; } }; },
    dateKey: () => '2026-12-02', confirmBox: async () => true,
    toast: message => messages.push(message), location: { reload: () => { reloads++; } },
    initialState: JSON.parse(oldRaw),
  });
  vm.runInContext("const STORE_KEY = 'harukana:preview:v1'; let state = initialState;\n" + source.adapter + source.normalize + source.handler, context);
  vm.runInContext('HARUKANA_PREVIEW_STORAGE.getItem(STORE_KEY)', context);
  if (mode === 'blocked') vm.runInContext('HARUKANA_PREVIEW_STORAGE.setItem(STORE_KEY, JSON.stringify(state))', context);
  if (previousTemporaryStudy) {
    currentMode = 'quota';
    vm.runInContext('state.totals.n = 5; HARUKANA_PREVIEW_STORAGE.setItem(STORE_KEY, JSON.stringify(state));', context);
  }
  const beforeState = vm.runInContext('JSON.stringify(state)', context);
  const beforeMemory = vm.runInContext('HARUKANA_PREVIEW_STORAGE.getItem(STORE_KEY)', context);
  const beforePersistent = native.get(key);
  await onImport({ target: { files: [{ text: async () => JSON.stringify(incoming) }], value: 'backup.json' } });
  const finalState = vm.runInContext('JSON.stringify(state)', context);
  const finalMemory = vm.runInContext('HARUKANA_PREVIEW_STORAGE.getItem(STORE_KEY)', context);
  if (currentMode === 'normal') {
    assert.equal(reloads, 1);
    assert.equal(messages.length, 0);
    assert.equal(JSON.parse(finalState).chars['い'].c, 7);
    assert.equal(JSON.parse(finalState).settings.theme, 'light');
    assert.equal(finalMemory, finalState);
    assert.equal(native.get(key), finalState);
    assert.equal(vm.runInContext('HARUKANA_PREVIEW_STORAGE.temporary', context), false);
  } else {
    assert.equal(reloads, 0);
    assert.equal(finalState, beforeState);
    assert.equal(finalMemory, beforeMemory);
    assert.equal(native.get(key), beforePersistent);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /저장할 수 없어 불러오지 않았어요/);
    assert.equal(warning.hidden, false);
    assert.equal(notice.open, true);
  }
  assert.equal(native.get('harukana:v1'), 'REAL_APP_RECORDS_UNCHANGED');
  assert.ok(calls.every(([, k]) => k === key));
  cases.push({ name, passed: true, reloads });
}
(async () => {
  await run('persistent import commits before reload', 'normal');
  await run('blocked storage preserves temporary study and prevents reload', 'blocked');
  await run('quota failure preserves state, memory and stored bytes', 'quota');
  await run('previous temporary study survives rejected import', 'normal', true);
  process.stdout.write(JSON.stringify({ cases, passed: cases.length, failed: 0 }));
})().catch(error => { console.error(error); process.exitCode = 1; });
'''.replace('__PAYLOAD__', payload)
    result = subprocess.run(['node', '--input-type=commonjs'], input=fixture, capture_output=True, text=True)
    if result.returncode:
        raise ValueError('Preview import preservation fixture failed: ' + result.stderr)
    return json.loads(result.stdout)


def build(web_root: Path, output: Path) -> dict:
    web_root = web_root.resolve()
    output = output.resolve()
    inputs: dict[str, dict] = {}
    inline_scripts: list[tuple[str, str]] = []
    inline_styles: list[str] = []

    def file_bytes(path: Path) -> bytes:
        path = path.resolve()
        if not path.is_relative_to(web_root) or not path.is_file():
            raise ValueError(f'Asset outside web root or missing: {path}')
        data = path.read_bytes()
        inputs[path.relative_to(web_root).as_posix()] = {'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}
        return data

    def asset_uri(path: Path) -> str:
        data = file_bytes(path)
        mime = 'audio/mpeg' if path.suffix.lower() == '.mp3' else mimetypes.guess_type(path.name)[0] or 'application/octet-stream'
        return f'data:{mime};base64,' + base64.b64encode(data).decode('ascii')

    def local_path(reference: str, relative_to: Path) -> Path:
        parsed = urlsplit(html_module.unescape(reference))
        if parsed.scheme or parsed.netloc:
            raise ValueError(f'Expected a local asset, got {reference}')
        return (relative_to / unquote(parsed.path)).resolve()

    source = file_bytes(web_root / 'index.html').decode('utf-8')
    audio_files = sorted((web_root / 'audio').rglob('*.mp3'))
    if not audio_files:
        raise ValueError('The original audio pack is required for the full preview')
    audio = {p.relative_to(web_root).as_posix(): asset_uri(p) for p in audio_files}
    pack_text = file_bytes(web_root / 'audio/index.js').decode('utf-8')
    pack_match = re.search(r'const AUDIO_PACK\s*=\s*(\{.*\});\s*$', pack_text, re.DOTALL)
    if not pack_match:
        raise ValueError('AUDIO_PACK shape changed')
    pack = json.loads(pack_match.group(1))
    expected_audio = {'audio/' + p for p in [*pack['ids'].values(), *pack['texts'].values()]}
    if expected_audio != set(audio):
        raise ValueError(f'Audio pack mismatch: missing={sorted(expected_audio-set(audio))}, extra={sorted(set(audio)-expected_audio)}')

    def embed_css(css: str, css_dir: Path) -> str:
        if re.search(r'@import\b', css):
            raise ValueError('CSS imports must be made local before preview generation')
        def replace_url(match):
            ref = match.group(2).strip()
            if ref.startswith(('data:', '#')):
                return match.group(0)
            return 'url("' + asset_uri(local_path(ref, css_dir)) + '")'
        return re.sub(r'url\(\s*([\'\"]?)(.*?)\1\s*\)', replace_url, css, flags=re.DOTALL)

    def link(match):
        attrs = TagReader(match.group(0)).attrs
        rel = (attrs.get('rel') or '').split()
        href = attrs.get('href') or ''
        if 'manifest' in rel or 'preconnect' in rel or 'dns-prefetch' in rel:
            return ''
        if 'stylesheet' in rel:
            if urlsplit(href).scheme or href.startswith('//'):
                # The application's existing system font fallbacks remain in its CSS.
                return ''
            path = local_path(href, web_root)
            css = embed_css(file_bytes(path).decode('utf-8'), path.parent)
            inline_styles.append(path.relative_to(web_root).as_posix())
            return '<style data-preview-source="' + html_module.escape(href, quote=True) + '">\n' + css.replace('</style', '<\\/style') + '\n</style>'
        if href and ('icon' in rel or 'apple-touch-icon' in rel):
            return match.group(0).replace(href, asset_uri(local_path(href, web_root)))
        raise ValueError('Unhandled resource link: ' + match.group(0))

    source = re.sub(r'<link\b[^>]*>', link, source, flags=re.IGNORECASE)
    source = re.sub(r'<img\b[^>]*>', lambda m: m.group(0).replace(
        TagReader(m.group(0)).attrs.get('src') or '',
        asset_uri(local_path(TagReader(m.group(0)).attrs.get('src') or '', web_root))),
        source, flags=re.IGNORECASE)
    # Personal audio stays on the user's device. Fail closed if a future edit
    # adds a static recording source to the public preview input.
    for tag in re.findall(r'<audio\b[^>]*>', source, flags=re.IGNORECASE):
        if TagReader(tag).attrs.get('src'):
            raise ValueError('Personal recordings must be selected locally, not embedded')
    # No runtime font network or video thumbnails. The actual video links remain clickable.
    source = source.replace('문장·뜻·발음·퀴즈는 저장 후 인터넷 없이 사용할 수 있어요.',
                            '문장·뜻·발음·퀴즈는 이 파일에 포함되어 인터넷 없이 사용할 수 있어요.')
    source = re.sub(r'<title>(.*?)</title>', r'<title>미리보기 · \1</title>', source, count=1, flags=re.DOTALL)
    source = replace_once(source, '</head>', '<style>\n' + PREVIEW_CSS + '\n</style>\n</head>', 'preview notice style')
    main = re.search(r'<main\b[^>]*\bid=["\']main["\'][^>]*>', source)
    if not main:
        raise ValueError('Missing main container')
    notice = PREVIEW_NOTICE.replace('__AUDIO_COUNT__', str(len(audio)))
    source = source[:main.end()] + notice + source[main.end():]

    bootstrap = STORAGE_ADAPTER + '\nconst HARUKANA_PREVIEW_AUDIO = Object.freeze(' + json.dumps(audio, ensure_ascii=False, separators=(',', ':')) + ');\n'
    first_script = True
    order = []

    def script(match):
        nonlocal first_script
        attrs = TagReader('<script' + match.group(1) + '>').attrs
        reference = attrs.get('src')
        if not reference:
            js = match.group(2)
            name = '(inline source)'
        else:
            path = local_path(reference, web_root)
            name = path.relative_to(web_root).as_posix()
            js = file_bytes(path).decode('utf-8')
            order.append(name)
            if name == 'app.js':
                js = preview_app(js, len(audio))
            elif name == 'travel-core.js':
                js = replace_once(js, "const STORAGE_KEY = 'harukana:travel:v1';",
                                  "const STORAGE_KEY = 'harukana:preview:travel:v1';", 'preview travel key')
        inline_scripts.append((name, js))
        result = '<script data-preview-source="' + html_module.escape(name, quote=True) + '">\n' + js.replace('</script', '<\\/script') + '\n</script>'
        if first_script:
            first_script = False
            inline_scripts.insert(0, ('preview-bootstrap.js', bootstrap))
            result = '<script data-preview-source="preview-bootstrap.js">\n' + bootstrap + '\n</script>\n' + result
        return result

    source = re.sub(r'<script\b([^>]*)>(.*?)</script\s*>', script, source, flags=re.IGNORECASE | re.DOTALL)
    if first_script:
        raise ValueError('No scripts found')
    required = ['kana-data.js', 'vocab-data.js', 'videos-data.js', 'lessons-data.js', 'audio/index.js', 'travel-core.js', 'app.js']
    if [x for x in order if x in required] != required:
        raise ValueError(f'Application script order changed: {order}')

    parser = PreviewReferences()
    parser.feed(source)
    if parser.external_scripts:
        raise ValueError('External scripts remain')
    if len(parser.ids) != len(set(parser.ids)):
        raise ValueError('Duplicate DOM ids in preview')
    invalid_refs = []
    for tag, attribute, ref in parser.references:
        if ref.startswith(('data:', '#', 'blob:')):
            continue
        if tag == 'a' and attribute == 'href' and urlsplit(ref).netloc in ('www.youtube.com', 'youtube.com', 'youtu.be'):
            continue
        invalid_refs.append((tag, attribute, ref))
    if invalid_refs:
        raise ValueError(f'Unembedded HTML references: {invalid_refs}')
    if any('manifest' in (item.get('rel') or '') for item in parser.links):
        raise ValueError('Preview should not install a PWA manifest')

    # Parse every generated JavaScript block without launching any browser.
    with tempfile.TemporaryDirectory(prefix='harukana-preview-syntax-') as temp:
        for i, (name, code) in enumerate(inline_scripts):
            path = Path(temp) / f'{i:02d}-{Path(name).name}'
            path.write_text(code, encoding='utf-8')
            result = subprocess.run(['node', '--check', str(path)], capture_output=True, text=True)
            if result.returncode:
                raise ValueError(f'JavaScript syntax failed for {name}: {result.stderr}')

    import_validation = verify_preview_import_atomicity(next(code for name, code in inline_scripts if name == 'app.js'))

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(source, encoding='utf-8')
    result = {
        'generated_at_utc': datetime.now(timezone.utc).isoformat(),
        'preview_file': output.name,
        'preview_bytes': output.stat().st_size,
        'preview_sha256': hashlib.sha256(output.read_bytes()).hexdigest(),
        'audio_count': len(audio),
        'personal_recordings_embedded': False,
        'audio_bytes': sum(inputs[name]['bytes'] for name in audio),
        'inline_styles': inline_styles,
        'script_order': order,
        'inline_script_count': len(inline_scripts),
        'storage_keys': ['harukana:preview:v1', 'harukana:preview:travel:v1'],
        'seeded_records': False,
        'service_worker_registered': False,
        'cache_storage_access': False,
        'external_automatic_resources': 0,
        'youtube_links_preserved': True,
        'native_bridge_spoofed': False,
        'javascript_syntax_checks': len(inline_scripts),
        'atomic_import_validation': import_validation,
        'duplicate_dom_ids': 0,
        'inputs': inputs,
    }
    output.with_name('preview-build.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return {key: value for key, value in result.items() if key != 'inputs'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--web-root', type=Path, default=BASE)
    parser.add_argument('--output', type=Path, default=BASE / 'build/preview/harukana-ui-preview.html')
    args = parser.parse_args()
    print(json.dumps(build(args.web_root, args.output), ensure_ascii=False, indent=2))
