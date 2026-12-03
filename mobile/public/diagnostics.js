// Mobile diagnostics: the WebView half. See resources/views/diagnostics.blade.php.
//
// On load (no gesture needed): WebView facts, local asset loading with hashes checked
// against the build manifest, and a WebAssembly compile of the real engine binary.
// On "Run audio test" (a tap, which mobile WebViews need before audio may start): the
// real worklet and wasm play Warehouse (its intro, then a full bar on loop) and the run is measured:
// output peaks, each of the eight stems, telemetry cadence, and how far the audio
// clock fell behind the wall clock (time the device failed to render).
//
// Everything lands in one JSON report: window.__MOBILE_DIAG__, the textarea, and on
// "Save report" a copy in the app's storage (POST /diagnostics/report), which also
// proves a POST body survives NativePHP's WebView bridge.

const STEMS = ['kick', 'clap', 'hats', 'bass', 'stab', 'lead', 'pad', 'arp'];
const PLAY_MS = 6000;
// Warehouse's intro (bars 1-4) brings clap, stab, lead and arp in only at bar 5
// (app/Support/Music/Arranger.php). After INTRO_MS the run jumps to FULL_BAR, a bar
// with all eight stems, and loops it: the same `audition` message the pattern editor
// sends, so the run also covers a seek during playback.
const INTRO_MS = 2000;
const FULL_BAR = 6;
// Frames between telemetry posts in the worklet (engine-processor.ts TELEMETRY_EVERY).
const TELEMETRY_EVERY = 1600;

const report = {
  format: 'bckgrnd-msc/mobile-diagnostics',
  version: 1,
  startedAt: new Date().toISOString(),
  php: JSON.parse(document.getElementById('php-facts').textContent || '{}'),
  webview: {},
  assets: {},
  audio: null,
  events: [],
  checks: {},
};
window.__MOBILE_DIAG__ = report;

const $ = (id) => document.getElementById(id);
const t0 = performance.now();
let manifest = null;
let wasmBytes = null;

function row(table, name, value, state) {
  const tr = document.createElement('tr');
  const a = document.createElement('td');
  const b = document.createElement('td');
  a.textContent = name;
  b.textContent = typeof value === 'string' ? value : JSON.stringify(value);
  if (state) b.className = state;
  tr.append(a, b);
  $(table).append(tr);
  return b;
}

function check(table, name, ok, detail, { warnOnly = false } = {}) {
  report.checks[name] = { ok, warn: !ok && warnOnly, detail: detail ?? null };
  const state = ok ? 'ok' : warnOnly ? 'warn' : 'fail';
  row(table, name, `${ok ? 'pass' : warnOnly ? 'warn' : 'FAIL'}${detail ? ` — ${detail}` : ''}`, state);
  render();
  return ok;
}

function fact(table, section, name, value) {
  report[section][name] = value;
  row(table, name, value === undefined || value === null ? 'unavailable' : String(value));
}

function render() {
  const checks = Object.entries(report.checks);
  const failed = checks.filter(([, c]) => !c.ok && !c.warn).map(([n]) => n);
  const warned = checks.filter(([, c]) => c.warn).length;
  const summary = $('summary');
  summary.textContent = failed.length
    ? `${failed.length} of ${checks.length} checks failed: ${failed.join(', ')}`
    : `${checks.length - warned} checks passed${warned ? `, ${warned} warning${warned > 1 ? 's' : ''}` : ''}${report.audio?.done ? '' : report.audio ? ' (audio test running)' : ' (audio test not run yet)'}`;
  const done = report.audio?.done === true;
  summary.className = failed.length ? 'fail' : done ? 'ok' : 'pending';
  report.pass = failed.length === 0 && done;
  // Final only once the audio run has finished: harnesses wait on this title.
  document.title = !done ? 'diagnostics: running' : failed.length ? 'diagnostics: fail' : 'diagnostics: pass';
  $('report').value = JSON.stringify(report, null, 2);
}

const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (buffer) => hex(await crypto.subtle.digest('SHA-256', buffer));

function logEvent(kind, detail) {
  const entry = { at: Math.round(performance.now() - t0), wall: new Date().toISOString(), kind, detail: detail ?? null };
  report.events.push(entry);
  row('events', `${(entry.at / 1000).toFixed(1)} s`, detail ? `${kind}: ${detail}` : kind);
  render();
}

// -- On load ------------------------------------------------------------------

async function webview() {
  fact('webview', 'webview', 'origin', location.origin);
  fact('webview', 'webview', 'user agent', navigator.userAgent);
  fact('webview', 'webview', 'online (navigator.onLine)', navigator.onLine);
  fact('webview', 'webview', 'device memory (GB)', navigator.deviceMemory);
  fact('webview', 'webview', 'CPU cores', navigator.hardwareConcurrency);
  fact('webview', 'webview', 'screen', `${screen.width}×${screen.height} @${devicePixelRatio}x, viewport ${innerWidth}×${innerHeight}`);
  const memory = performance.memory;
  fact('webview', 'webview', 'JS heap limit (MB)', memory ? Math.round(memory.jsHeapSizeLimit / 1048576) : undefined);
  check('webview', 'secure context', window.isSecureContext === true, `isSecureContext = ${window.isSecureContext}`);
  check('webview', 'WebAssembly available', typeof WebAssembly === 'object');
  check('webview', 'AudioWorklet available', typeof AudioWorklet !== 'undefined',
    typeof AudioWorklet === 'undefined' ? 'undefined: the engine cannot run in this WebView' : undefined);
  check('webview', 'Web Crypto (hash checks)', !!crypto?.subtle);
}

async function assets() {
  const load = async (path, { hash, required = true } = {}) => {
    const started = performance.now();
    try {
      const response = await fetch(path, { cache: 'no-store' });
      const body = await response.arrayBuffer();
      const ms = Math.round(performance.now() - started);
      const entry = { status: response.status, type: response.headers.get('content-type'), bytes: body.byteLength, ms };
      report.assets[path] = entry;
      let ok = response.ok && body.byteLength > 0;
      let detail = `${response.status}, ${(body.byteLength / 1024).toFixed(1)} KB, ${ms} ms, ${entry.type ?? 'no type'}`;
      if (ok && hash) {
        entry.sha256 = await sha256(body);
        if (entry.sha256 !== hash) { ok = false; detail += ', hash does not match the build manifest'; }
        else detail += ', hash matches';
      }
      check('assets', path, ok, detail, { warnOnly: !required });
      return ok ? body : null;
    } catch (error) {
      report.assets[path] = { error: String(error) };
      check('assets', path, false, String(error), { warnOnly: !required });
      return null;
    }
  };

  const manifestBytes = await load('/build-manifest.json');
  if (manifestBytes) manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
  await load('/build/assets/app.js');
  await load('/build/assets/app.css');
  await load('/build/engine-worklet.js', { hash: manifest?.worklet });
  wasmBytes = await load('/wasm/bckgrnd_msc_engine_bg.wasm', { hash: manifest?.engine?.['bckgrnd_msc_engine_bg.wasm'] });
  await load('/library/index.json');
  await load('/library/warehouse.json');
  await load('/shared/runtime.js');
  await load('/api/health');
  await load('/api/tracks');

  if (wasmBytes) {
    const started = performance.now();
    try {
      await WebAssembly.compile(wasmBytes);
      check('assets', 'engine compiles (WebAssembly.compile)', true, `${Math.round(performance.now() - started)} ms`);
    } catch (error) {
      check('assets', 'engine compiles (WebAssembly.compile)', false, String(error));
    }
  }
}

// -- Audio test ----------------------------------------------------------------

async function audio() {
  const button = $('run-audio');
  button.disabled = true;
  $('audio').replaceChildren();
  for (const name of Object.keys(report.checks)) if (name.startsWith('audio: ')) delete report.checks[name];
  const result = { done: false, stems: {}, telemetry: {}, clock: {} };
  report.audio = result;
  const audioCheck = (name, ok, detail, options) => check('audio', `audio: ${name}`, ok, detail, options);
  const audioFact = (name, value) => { result[name] = value; row('audio', name, value === undefined || value === null ? 'unavailable' : String(value)); };

  let ctx;
  try {
    if (typeof AudioWorklet === 'undefined') throw new Error('AudioWorklet is not available');
    ctx = new AudioContext({ latencyHint: 'interactive' });
    ctx.onstatechange = () => logEvent('audio context', ctx.state);
    if (ctx.state !== 'running') await ctx.resume();
    audioFact('sample rate', ctx.sampleRate);
    audioFact('base latency (ms)', ctx.baseLatency === undefined ? undefined : +(ctx.baseLatency * 1000).toFixed(1));
    audioFact('output latency (ms)', ctx.outputLatency === undefined ? undefined : +(ctx.outputLatency * 1000).toFixed(1));
    if (!audioCheck('context running', ctx.state === 'running', ctx.state)) return;

    const wasm = wasmBytes ? wasmBytes.slice(0) : await (await fetch('/wasm/bckgrnd_msc_engine_bg.wasm')).arrayBuffer();
    const { track } = await (await fetch('/library/warehouse.json')).json();
    const started = performance.now();
    await ctx.audioWorklet.addModule(`/build/engine-worklet.js?v=${manifest?.buildId ?? Date.now()}`);
    audioCheck('worklet module loads', true, `${Math.round(performance.now() - started)} ms`);

    const node = new AudioWorkletNode(ctx, 'bckgrnd-msc-engine', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    const errors = [];
    const stemPeak = new Float32Array(8);
    const gaps = [];
    let frames = 0;
    let lastFrame = 0;
    let masterPeak = 0;
    let playingFrames = 0;
    node.port.onmessage = (e) => {
      const data = e.data;
      if (data.type === 'error') errors.push(`${data.command ?? 'engine'}: ${data.message}`);
      if (data.type !== 'telemetry') return;
      const now = performance.now();
      if (lastFrame) gaps.push(now - lastFrame);
      lastFrame = now;
      frames += 1;
      if (data.frame[9] === 1) playingFrames += 1;
      for (let i = 0; i < 8; i += 1) stemPeak[i] = Math.max(stemPeak[i], data.frame[i] ?? 0);
      masterPeak = Math.max(masterPeak, data.frame[12] ?? 0, data.frame[13] ?? 0);
    };

    const splitter = ctx.createChannelSplitter(2);
    const left = ctx.createAnalyser();
    const right = ctx.createAnalyser();
    left.fftSize = right.fftSize = 2048;
    node.connect(splitter);
    splitter.connect(left, 0);
    splitter.connect(right, 1);
    const level = ctx.createGain();
    level.gain.value = new URLSearchParams(location.search).has('mute') ? 0 : 0.25;
    node.connect(level).connect(ctx.destination);

    node.port.postMessage({ type: 'init', wasm, sampleRate: ctx.sampleRate }, [wasm]);
    node.port.postMessage({ type: 'track', deck: 'a', json: JSON.stringify(track) });
    node.port.postMessage({ type: 'transport', deck: 'a', action: 'play' });

    const bufL = new Float32Array(left.fftSize);
    const bufR = new Float32Array(right.fftSize);
    let peakL = 0;
    let peakR = 0;
    let nonFinite = 0;
    const wallStart = performance.now();
    const audioStart = ctx.currentTime;
    let jumped = false;
    // Rendering alongside the audio: every animation frame's interval while it plays.
    const frameGaps = [];
    let lastDraw = 0;
    let drawing = true;
    const onFrame = (t) => {
      if (lastDraw) frameGaps.push(t - lastDraw);
      lastDraw = t;
      if (drawing) requestAnimationFrame(onFrame);
    };
    requestAnimationFrame(onFrame);
    while (performance.now() - wallStart < PLAY_MS) {
      if (!jumped && performance.now() - wallStart >= INTRO_MS) {
        node.port.postMessage({ type: 'audition', bar: FULL_BAR });
        jumped = true;
      }
      left.getFloatTimeDomainData(bufL);
      right.getFloatTimeDomainData(bufR);
      for (let i = 0; i < bufL.length; i += 1) {
        if (!Number.isFinite(bufL[i]) || !Number.isFinite(bufR[i])) nonFinite += 1;
        peakL = Math.max(peakL, Math.abs(bufL[i]));
        peakR = Math.max(peakR, Math.abs(bufR[i]));
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    drawing = false;
    const wallElapsed = performance.now() - wallStart;
    const audioElapsed = (ctx.currentTime - audioStart) * 1000;
    node.port.postMessage({ type: 'transport', deck: 'a', action: 'stop' });

    audioCheck('engine produces sound', Math.max(peakL, peakR) > 0.02 && nonFinite === 0,
      `peak L ${peakL.toFixed(3)} R ${peakR.toFixed(3)}${nonFinite ? `, ${nonFinite} non-finite samples` : ''}`);
    audioCheck('output is stereo', peakL > 0 && peakR > 0 && peakL !== peakR);

    STEMS.forEach((stem, i) => { result.stems[stem] = +stemPeak[i].toFixed(4); });
    const silent = STEMS.filter((_, i) => stemPeak[i] <= 0.001);
    audioCheck('all eight stems play', silent.length === 0,
      silent.length ? `silent: ${silent.join(', ')}` : STEMS.map((s, i) => `${s} ${stemPeak[i].toFixed(2)}`).join(', '));

    // Telemetry is posted from the audio thread every TELEMETRY_EVERY frames. A gap of
    // more than 2.5 periods means the render thread (or the main thread) stalled.
    const expected = (TELEMETRY_EVERY / ctx.sampleRate) * 1000;
    const sorted = [...gaps].sort((a, b) => a - b);
    const late = gaps.filter((g) => g > expected * 2.5).length;
    Object.assign(result.telemetry, {
      frames, playingFrames, expectedIntervalMs: +expected.toFixed(1),
      medianIntervalMs: sorted.length ? +sorted[Math.floor(sorted.length / 2)].toFixed(1) : null,
      maxIntervalMs: sorted.length ? +sorted[sorted.length - 1].toFixed(1) : null,
      lateFrames: late,
    });
    audioCheck('telemetry reaches the page', frames > (PLAY_MS / expected) * 0.6,
      `${frames} frames, median ${result.telemetry.medianIntervalMs} ms (expected ${expected.toFixed(1)}), max ${result.telemetry.maxIntervalMs} ms`);
    audioCheck('no late telemetry frames', late === 0, `${late} gaps over ${(expected * 2.5).toFixed(0)} ms`, { warnOnly: true });

    // currentTime advances only as audio is rendered. If it falls behind the wall
    // clock, the device dropped that much audio (underruns) during the run.
    const drift = wallElapsed - audioElapsed;
    Object.assign(result.clock, { wallMs: Math.round(wallElapsed), audioMs: Math.round(audioElapsed), driftMs: Math.round(drift) });
    audioCheck('dropped audio (clock drift)', drift < 50,
      `audio clock ${Math.round(audioElapsed)} ms over ${Math.round(wallElapsed)} ms wall: ${Math.round(Math.max(0, drift))} ms behind`);
    if (ctx.playoutStats) {
      const s = ctx.playoutStats;
      result.playoutStats = { fallbackFramesEvents: s.fallbackFramesEvents, fallbackDuration: s.fallbackDuration, totalDuration: s.totalDuration, averageLatency: s.averageLatency };
      audioFact('playout stats', JSON.stringify(result.playoutStats));
    }
    // Memory and drawing. performance.memory is Chromium's (Android WebView has it);
    // the frame figures say whether the page kept drawing while the audio ran.
    const byFrame = [...frameGaps].sort((x, y) => x - y);
    const pct = (q) => (byFrame.length ? +byFrame[Math.min(byFrame.length - 1, Math.floor(byFrame.length * q))].toFixed(1) : null);
    result.render = {
      frames: byFrame.length,
      fps: byFrame.length ? +(1000 / pct(0.5)).toFixed(0) : null,
      p95FrameMs: pct(0.95),
      maxFrameMs: byFrame.length ? +byFrame[byFrame.length - 1].toFixed(1) : null,
      over50ms: byFrame.filter((g) => g > 50).length,
      jsHeapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
      jsHeapLimitMB: performance.memory ? +(performance.memory.jsHeapSizeLimit / 1048576).toFixed(0) : null,
    };
    audioFact('drawing while playing', `${result.render.fps ?? '?'} fps median, p95 ${result.render.p95FrameMs} ms, max ${result.render.maxFrameMs} ms, ${result.render.over50ms} frames over 50 ms`);
    audioFact('JS heap (MB)', result.render.jsHeapMB === null ? 'not reported' : `${result.render.jsHeapMB} of ${result.render.jsHeapLimitMB}`);
    audioCheck('page keeps drawing (no frame over 100 ms)', byFrame.length > 0 && result.render.maxFrameMs <= 100,
      `max frame ${result.render.maxFrameMs} ms`, { warnOnly: true });
    audioCheck('master meter agrees with output', Math.abs(masterPeak - Math.max(peakL, peakR)) < 0.1, `telemetry ${masterPeak.toFixed(3)}`);
    audioCheck('no engine errors', errors.length === 0, errors.join('; ') || undefined);
  } catch (error) {
    audioCheck('audio test ran', false, error instanceof Error ? error.message : String(error));
  } finally {
    try { await ctx?.close(); } catch { /* already closed */ }
    result.done = true;
    button.disabled = false;
    button.textContent = 'Run audio test again';
    render();
  }
}

// -- Report --------------------------------------------------------------------

async function save() {
  const nonce = hex(crypto.getRandomValues(new Uint8Array(8)).buffer);
  try {
    const response = await fetch('/diagnostics/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ nonce, report }),
    });
    const body = await response.json();
    check('webview', 'POST body reaches PHP', response.ok && body.nonce === nonce,
      response.ok ? `saved ${body.path} (${body.bytes} bytes)` : `${response.status} ${body.message ?? ''}`);
  } catch (error) {
    check('webview', 'POST body reaches PHP', false, String(error));
  }
}

async function copy() {
  render();
  try {
    await navigator.clipboard.writeText($('report').value);
    $('copy').textContent = 'Copied';
  } catch {
    $('report').select();
    $('copy').textContent = 'Select and copy below';
  }
}

for (const kind of ['visibilitychange', 'pagehide', 'pageshow', 'freeze', 'resume']) {
  document.addEventListener(kind, () => logEvent(kind, kind === 'visibilitychange' ? document.visibilityState : undefined));
}
addEventListener('online', () => logEvent('network', 'online'));
addEventListener('offline', () => logEvent('network', 'offline'));

$('run-audio').addEventListener('click', () => void audio());
$('save').addEventListener('click', () => void save());
$('copy').addEventListener('click', () => void copy());

await webview();
await assets();
render();
// ?auto=1 runs the audio test without a tap, for shells that allow it (tests, desktop).
if (new URLSearchParams(location.search).has('auto')) await audio();
