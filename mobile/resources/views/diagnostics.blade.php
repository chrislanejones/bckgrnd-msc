<!DOCTYPE html>
{{--
    Mobile diagnostics (Mobile Night 1, temporary).

    One question per row, each answered by a measurement on this device: can the
    WebView run the Rust/WASM engine in an AudioWorklet, from the app's own bundled
    files, with nothing from the network? Plain HTML and one script, no build step,
    so it works before the React app is known to work here. Extends /probe.html.
--}}
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="theme-color" content="#090a0c">
    <title>bckgrnd-msc diagnostics</title>
    <style>
        :root { color-scheme: dark; }
        * { box-sizing: border-box; }
        body { margin: 0; padding: max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right)) max(1.5rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left)); background: #090a0c; color: #f3efe6; font: 15px/1.45 ui-sans-serif, system-ui, sans-serif; }
        h1 { margin: 0 0 0.25rem; font-size: 1.3rem; }
        h2 { margin: 1.5rem 0 0.5rem; font-size: 0.8rem; letter-spacing: 0.08em; text-transform: uppercase; color: #8e939c; }
        p { margin: 0 0 1rem; color: #8e939c; }
        .actions { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 1rem 0; }
        button, a.button { display: inline-flex; align-items: center; min-height: 3rem; padding: 0 1.25rem; border: 0; border-radius: 999px; background: #c6f24d; color: #14180a; font: inherit; font-weight: 700; text-decoration: none; cursor: pointer; touch-action: manipulation; }
        button.secondary, a.secondary { background: #20242c; color: #f3efe6; }
        button:disabled { opacity: 0.5; }
        button:focus-visible, a.button:focus-visible { outline: 2px solid #c6f24d; outline-offset: 2px; }
        table { width: 100%; border-collapse: collapse; }
        td { padding: 0.4rem 0.75rem 0.4rem 0; border-bottom: 1px solid #20242c; vertical-align: top; overflow-wrap: anywhere; }
        td:first-child { width: 42%; color: #8e939c; }
        .ok { color: #c6f24d; }
        .fail { color: #ff5f57; }
        .warn { color: #f2c94d; }
        .pending { color: #5d636e; }
        #summary { font-weight: 700; }
        textarea { width: 100%; min-height: 10rem; margin-top: 0.5rem; padding: 0.5rem; border: 1px solid #2c313b; border-radius: 0.5rem; background: #111317; color: #f3efe6; font: 12px/1.4 ui-monospace, monospace; }
    </style>
</head>
<body>
    <h1>Mobile diagnostics</h1>
    <p>Development build. Measures whether the engine runs on this device from the app's own files. Values come from this device, not from a spec sheet.</p>

    <div class="actions">
        <button id="run-audio" type="button">Run audio test</button>
        <a class="button secondary" href="/">Open bckgrnd-msc</a>
    </div>
    <p id="summary" class="pending">Checking the device…</p>

    <h2>Runtime (PHP)</h2>
    <table><tbody id="php">
        <tr><td>Platform</td><td>{{ $facts['platform'] }}{{ $facts['osVersion'] ? ' '.$facts['osVersion'] : '' }}</td></tr>
        <tr><td>PHP runtime</td><td>{{ $facts['php'] }} ({{ $facts['phpSapi'] }}, memory {{ $facts['phpMemoryLimit'] ?? '?' }}{{ $facts['opcache'] ? ', opcache' : '' }})</td></tr>
        <tr><td>Laravel / NativePHP Mobile</td><td>{{ $facts['laravel'] }} / {{ $facts['nativephpMobile'] ?? 'unknown' }}</td></tr>
        <tr><td>App</td><td>{{ $facts['appId'] }} {{ $facts['appVersion'] }} (build {{ $facts['appVersionCode'] }})</td></tr>
        <tr><td>Track library (PHP)</td><td class="{{ ($facts['tracks'] ?? 0) > 0 ? 'ok' : 'fail' }}">{{ $facts['tracks'] ?? 'failed to load' }} tracks</td></tr>
        <tr><td>App storage writable</td><td class="{{ $facts['storageWritable'] ? 'ok' : 'fail' }}">{{ $facts['storageWritable'] ? 'yes' : 'no' }}</td></tr>
        <tr><td>Shared build</td><td>{{ $facts['shared'] ? substr($facts['shared']['buildId'], 0, 12).' from '.substr($facts['shared']['commit'], 0, 7).($facts['shared']['dirty'] ? ' (working tree)' : '') : 'not synced' }}</td></tr>
    </tbody></table>

    <h2>WebView</h2>
    <table><tbody id="webview"></tbody></table>

    <h2>Local assets</h2>
    <table><tbody id="assets"></tbody></table>

    <h2>Audio engine</h2>
    <table><tbody id="audio">
        <tr><td>Audio test</td><td class="pending">Tap “Run audio test”. It plays six seconds of Warehouse at a quarter volume: the intro, then a bar with all eight stems on loop.</td></tr>
    </tbody></table>

    <h2>Event log</h2>
    <p>Background the app, lock the screen, take a call or toggle airplane mode; each event lands here with its time.</p>
    <table><tbody id="events"></tbody></table>

    <h2>Report</h2>
    <div class="actions">
        <button id="save" type="button" class="secondary">Save report to the app</button>
        <button id="copy" type="button" class="secondary">Copy report</button>
    </div>
    <textarea id="report" readonly aria-label="Diagnostics report (JSON)"></textarea>

    <script type="application/json" id="php-facts">@json($facts)</script>
    <script type="module" src="/diagnostics.js?v={{ @filemtime(public_path('diagnostics.js')) ?: 0 }}"></script>
</body>
</html>
