// Runs the mobile shell the way NativePHP Mobile's Android WebView serves it, in
// Chromium with a Pixel 5 profile, and checks the engine plays with nothing from
// the network.
//
// What is emulated, from nativephp/mobile 4.9's Android sources:
//  - Every request to 127.0.0.1 goes to Laravel, except URLs with an extension on
//    WebViewManager.isStaticAssetExtension, which PHPWebViewClient.handleAssetRequest
//    serves straight from public/ with its own MIME table (tools/webview-router.php).
//    So /wasm/*.wasm reaches PHP here exactly as it does on the phone.
//  - Anything not on 127.0.0.1 is aborted and recorded: on a phone in airplane mode
//    it would fail, so the app must not need it.
//  - The native file picker, share sheet and Save dialog (Mobile Night 2) are stubbed
//    at their routes: the stub answers like the plugin and raises the same
//    `native-event` the Android bridge would, with a real file in a
//    cache/picked-documents/ directory. Everything behind them (the page's stand-ins
//    in public/mobile-shell.js, the uploads, the PHP checks) runs for real.
// What is not: the real WebView build, Android audio output, PHP 8.4 (this runs the
// local PHP CLI), the POST body shim, the plugins' own Kotlin. Those are the device
// checklist's job.
//
// The PHP server gets its own storage directory (LARAVEL_STORAGE_PATH, as NativePHP
// sets it on the phone), so saved projects and exports never land in mobile/storage.
//
// Usage, from mobile/ after `composer sync`:
//   node tools/verify-webview.mjs [--screenshots <dir>]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, devices } from 'playwright';

const mobile = resolve(import.meta.dirname, '..');
const publicDir = resolve(mobile, 'public');
const port = Number(process.env.VERIFY_PORT ?? 8133);
const origin = `http://127.0.0.1:${port}`;
const shotsArg = process.argv.indexOf('--screenshots');
const shots = shotsArg > 0 ? resolve(process.argv[shotsArg + 1]) : null;

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

if (!existsSync(resolve(publicDir, 'build-manifest.json'))) {
  console.error('Run composer sync first (and build the shared assets at the repository root).');
  process.exit(1);
}

// A throwaway storage directory, laid out as Laravel expects, and a stand-in for the
// Android cache the document picker copies a chosen file into.
const scratch = mkdtempSync(join(tmpdir(), 'bckgrnd-webview-'));
const storage = join(scratch, 'storage');
for (const dir of ['app', 'framework/views', 'framework/cache', 'logs']) mkdirSync(join(storage, dir), { recursive: true });
const pickedDir = join(scratch, 'cache', 'picked-documents');
mkdirSync(pickedDir, { recursive: true });

// The Android routing, server-side (see the router for why not in Playwright).
const php = spawn('php', ['-d', 'variables_order=EGPCS', '-S', `127.0.0.1:${port}`, '-t', 'public', 'tools/webview-router.php'], {
  cwd: mobile, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, LARAVEL_STORAGE_PATH: storage },
});
let phpLog = '';
php.stderr.on('data', (d) => { phpLog += d; });
const stop = () => { try { php.kill(); } catch { /* gone */ } };
process.on('exit', stop);

for (let i = 0; i < 50; i += 1) {
  try { if ((await fetch(`${origin}/up`)).ok) break; } catch { /* starting */ }
  await new Promise((r) => setTimeout(r, 100));
}

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined),
  args: ['--autoplay-policy=no-user-gesture-required'],
});
const context = await browser.newContext({ ...devices['Pixel 5'] });
const external = [];
const served = { asset: 0, php: 0, wasmViaPhp: [] };
await context.route('**/*', (route) => {
  const url = route.request().url();
  if (url.startsWith(`${origin}/`)) return route.continue();
  external.push(url);
  return route.abort('internetdisconnected');
});
context.on('response', (response) => {
  const via = response.headers()['x-webview-route'];
  if (via === 'asset') served.asset += 1;
  if (via === 'php') {
    served.php += 1;
    if (response.url().includes('.wasm')) served.wasmViaPhp.push(`${response.url().slice(origin.length).split('?')[0]} ${response.status()} ${response.headers()['content-type']}`);
  }
});

const pageErrors = [];
const page = await context.newPage();
page.on('pageerror', (e) => pageErrors.push(String(e)));
// A failed request is checked by its URL below (one refusal is deliberate), not by the
// console line Chromium logs for it, which carries no URL.
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) pageErrors.push(m.text()); });
const failedRequests = [];
page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/api/mobile/files/picked?path=%2F')) failedRequests.push(`${r.status()} ${r.url().slice(origin.length)}`); });

try {
  // 1. The diagnostics screen, audio test included.
  await page.goto(`${origin}/diagnostics?auto=1&mute=1`);
  await page.waitForFunction(() => /: (pass|fail)$/.test(document.title), null, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Save report to the app' }).click();
  await page.waitForFunction(() => window.__MOBILE_DIAG__?.checks?.['POST body reaches PHP'], null, { timeout: 10_000 });
  const diag = await page.evaluate(() => window.__MOBILE_DIAG__);
  for (const [name, c] of Object.entries(diag.checks)) {
    if (c.warn) console.log(`warn ${name} — ${c.detail ?? ''}`);
    else check(`diagnostics: ${name}`, c.ok, c.detail ?? undefined);
  }
  console.log(`     stems ${JSON.stringify(diag.audio?.stems)}`);
  console.log(`     clock ${JSON.stringify(diag.audio?.clock)}, telemetry ${JSON.stringify(diag.audio?.telemetry)}`);
  if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: resolve(shots, 'diagnostics.png'), fullPage: true }); }

  // 2. The real app: Play, then ask the engine what it is doing.
  await page.goto(`${origin}/`);
  const play = page.getByRole('button', { name: 'Play the track' }).first();
  await play.waitFor({ timeout: 30_000 });
  await play.click();
  await page.getByRole('button', { name: 'Stop the track' }).first().waitFor({ timeout: 15_000 });
  await page.waitForTimeout(2500);
  const engine = await page.evaluate(() => window.__BCKGRND_DIAG__());
  check('app: engine running after Play', engine.contextState === 'running' || engine.state === 'running' || JSON.stringify(engine).includes('"running"'), JSON.stringify(engine).slice(0, 240));
  const ui = await page.evaluate(() => document.querySelector('[role="alert"]')?.textContent ?? null);
  check('app: no error banner', !ui, ui ?? undefined);
  if (shots) await page.screenshot({ path: resolve(shots, 'app-playing.png') });
  await page.getByRole('button', { name: 'Stop the track' }).first().click();

  // 3. The phone app's workspaces (Mobile Night 2), portrait.
  await page.reload();
  await page.getByRole('button', { name: 'Play the track' }).first().waitFor({ timeout: 30_000 });
  const tabs = await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button').allTextContents();
  check('workspaces: Mix, Pattern, Arrange, Projects', tabs.join(',') === 'Mix,Pattern,Arrange,Projects', tabs.join(','));
  const tab = (name) => page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name, exact: true });
  const layout = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.stem-row')];
    const dock = document.querySelector('.phone-dock').getBoundingClientRect();
    const last = rows.at(-1)?.getBoundingClientRect();
    return { rows: rows.length, overflowX: document.documentElement.scrollWidth - innerWidth, lastRowBottom: last?.bottom, dockTop: dock.top };
  });
  check('mix: eight stem rows on one screen, no sideways scroll', layout.rows === 8 && layout.overflowX <= 0 && layout.lastRowBottom <= layout.dockTop,
    `${layout.rows} rows, last ends ${Math.round(layout.lastRowBottom)} px, tabs at ${Math.round(layout.dockTop)} px, overflow ${layout.overflowX} px`);

  // Touch mixer: a level, a cut.
  const kick = page.getByRole('slider', { name: 'Kick volume' });
  await kick.fill('0.5');
  check('mix: level slider sets the stem', (await kick.getAttribute('aria-valuetext')) === '50%', await kick.getAttribute('aria-valuetext'));
  await page.getByRole('button', { name: 'Cut Clap' }).tap();
  check('mix: Cut toggles by touch', (await page.getByRole('button', { name: 'Bring in Clap' }).getAttribute('aria-pressed')) === 'true');
  await page.getByRole('button', { name: 'Bring in Clap' }).tap();

  // Rendering and memory while it plays on the Mix workspace.
  await page.getByRole('button', { name: 'Play the track' }).first().tap();
  const perf = await page.evaluate(() => new Promise((done) => {
    const gaps = []; let last = 0; const end = performance.now() + 3000;
    const tick = (t) => { if (last) gaps.push(t - last); last = t; if (t < end) requestAnimationFrame(tick); else finish(); };
    const finish = () => {
      gaps.sort((a, b) => a - b);
      done({ fps: Math.round(1000 / gaps[Math.floor(gaps.length / 2)]), p95: +gaps[Math.floor(gaps.length * 0.95)].toFixed(1), max: +gaps.at(-1).toFixed(1),
        heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null });
    };
    requestAnimationFrame(tick);
  }));
  check('mix: drawing keeps up while playing (desktop CPU, not the phone)', perf.max < 100, `${perf.fps} fps median, p95 ${perf.p95} ms, max ${perf.max} ms, JS heap ${perf.heapMB} MB`);

  // Going to the background stops the deck and says so.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.getByRole('button', { name: 'Play the track' }).first().waitFor({ timeout: 5000 });
  await page.evaluate(() => {
    delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const bgNote = await page.locator('[data-background="yes"]').textContent().catch(() => null);
  check('lifecycle: background stops playback and says why', !!bgNote, bgNote ?? undefined);
  await page.locator('[data-background="yes"] button').tap().catch(() => {});

  // Pattern: a drum step by touch, then Android's back returns to Mix.
  await tab('Pattern').tap();
  const step = page.getByRole('button', { name: /^Kick, step 2/ }).first();
  const before = await step.getAttribute('aria-label');
  await step.tap();
  const after = await step.getAttribute('aria-label').catch(() => page.getByRole('button', { name: /^Kick, step 2/ }).first().getAttribute('aria-label'));
  check('pattern: a step toggles by touch', before !== after, `${before} → ${after}`);
  if (shots) await page.screenshot({ path: resolve(shots, 'pattern.png') });
  await page.goBack();
  check('back: returns from Pattern to Mix', (await tab('Mix').getAttribute('aria-pressed')) === 'true');

  // Projects: save into the app's storage, reload, reopen.
  await tab('Projects').tap();
  // Mobile Night 4: the app opens on the instrument; the device checks are one tap away.
  const diagLink = page.getByRole('link', { name: 'App diagnostics' });
  check('projects: "App diagnostics" links to /diagnostics from the foot of the page',
    (await diagLink.count()) === 1 && (await diagLink.getAttribute('href')) === '/diagnostics' && (await diagLink.boundingBox())?.height >= 44,
    `${await diagLink.count()} link(s)`);
  await page.getByLabel('Project name').fill('Night two');
  await page.getByRole('button', { name: 'Save project' }).tap();
  await page.getByTestId('project-status').filter({ hasText: /Saved Night two/ }).waitFor({ timeout: 10_000 });
  const savedFiles = readdirSync(join(storage, 'app', 'projects'), { recursive: true }).map(String);
  check('projects: Save writes the app\'s storage (PHP)', savedFiles.some((f) => f.endsWith('.json')), savedFiles.join(', '));
  if (shots) await page.screenshot({ path: resolve(shots, 'projects.png') });
  await page.reload();
  await page.getByRole('button', { name: 'Play the track' }).first().waitFor({ timeout: 30_000 });
  await tab('Projects').tap();
  const row = page.locator('.project-page li', { hasText: 'Night two' });
  await row.getByRole('button', { name: 'Open' }).tap();
  await page.getByTestId('project-status').filter({ hasText: /Opened Night two/ }).waitFor({ timeout: 10_000 });
  check('projects: reopen after a reload', true, (await page.getByTestId('project-status').textContent()) ?? undefined);

  // The native stand-ins. The picker, share sheet and Save dialog are system UI; their
  // routes are stubbed to answer as the plugins do and raise the same native event.
  const raise = (event, payload) => page.evaluate(([e, p]) => setTimeout(() => document.dispatchEvent(new CustomEvent('native-event', { detail: { event: e, payload: p } })), 50), [event, payload]);
  let pickNext = null;
  await page.route('**/api/mobile/files/pick', async (route) => {
    await route.fulfill({ json: { ok: true } });
    await raise('Smronju\\NativephpDocumentPicker\\Events\\DocumentPicked', pickNext ? { path: pickNext, name: pickNext.split('/').pop() } : {});
  });
  await page.route('**/api/mobile/files/outbox/*/save', async (route) => {
    await route.fulfill({ json: { ok: true } });
    await raise('Smronju\\NativephpDocumentPicker\\Events\\DocumentSaved', { name: 'Downloads/exported' });
  });
  await page.route('**/api/mobile/files/outbox/*/share', (route) => route.fulfill({ json: { ok: true } }));
  const outbox = () => readdirSync(join(storage, 'app', 'outbox'), { recursive: true }).map(String).filter((f) => f.includes('/') && !f.endsWith('upload.part'));
  const sheet = page.locator('dialog.mshell-sheet');

  // Project file out: the sheet, Save to device, the file in the outbox.
  await page.getByRole('button', { name: 'Download project file' }).tap();
  await sheet.getByRole('button', { name: 'Save to device' }).and(page.locator(':enabled')).waitFor({ timeout: 10_000 });
  await sheet.getByRole('button', { name: 'Save to device' }).tap();
  await sheet.getByText('Saved as Downloads/exported.').waitFor({ timeout: 5000 });
  const jsonOut = outbox().find((f) => f.endsWith('.bckgrnd.json'));
  const exported = jsonOut ? JSON.parse(readFileSync(join(storage, 'app', 'outbox', jsonOut), 'utf8')) : null;
  check('files: project file reaches the outbox and Save to device', exported?.project?.name === 'Night two', jsonOut);
  await page.goBack();
  check('back: closes the Save sheet first', (await sheet.count()) === 0 && (await tab('Projects').getAttribute('aria-pressed')) === 'true');

  // Project file in: the picker hands over a copy; the page validates and opens it.
  exported.project.name = 'Imported on the phone';
  pickNext = join(pickedDir, 'imported.bckgrnd.json');
  writeFileSync(pickNext, JSON.stringify(exported));
  await page.getByRole('button', { name: 'Import project file' }).tap();
  await page.getByTestId('project-status').filter({ hasText: /Opened Imported on the phone/ }).waitFor({ timeout: 10_000 });
  check('files: project import through the picker', !existsSync(pickNext), 'opened, and the picked copy removed');

  // A picked file outside the picker's copy directory is refused.
  const refused = await page.evaluate(async (p) => (await fetch(`/api/mobile/files/picked?path=${encodeURIComponent(p)}`)).status, resolve(mobile, 'composer.json'));
  check('files: picked-file route refuses other paths', refused === 404, `status ${refused}`);

  // WAV out: render, upload in chunks, share.
  await page.getByRole('button', { name: 'Export WAV' }).tap();
  await sheet.getByRole('button', { name: 'Share' }).and(page.locator(':enabled')).waitFor({ timeout: 180_000 });
  await sheet.getByRole('button', { name: 'Share' }).tap();
  await sheet.getByText('Opened the share sheet.').waitFor({ timeout: 5000 });
  const wav = outbox().find((f) => f.endsWith('.wav'));
  const head = wav ? readFileSync(join(storage, 'app', 'outbox', wav)).subarray(0, 12).toString('latin1') : '';
  const wavBytes = wav ? readFileSync(join(storage, 'app', 'outbox', wav)).length : 0;
  check('files: WAV export reaches the outbox and the share sheet', head.startsWith('RIFF') && head.endsWith('WAVE') && wavBytes > 4 * 1024 * 1024,
    `${wav} · ${(wavBytes / 1048576).toFixed(1)} MB (${Math.ceil(wavBytes / (4 * 1048576))} chunks)`);
  await page.goBack();

  // Arrangement JSON out and back in, from the Arrange workspace.
  await tab('Arrange').tap();
  await page.getByRole('button', { name: 'Start an empty arrangement' }).tap();
  // Mobile Night 4: two rows at the Pixel 5's 393px, Snap (one picker) in the first,
  // nothing scrolled off the edge. Mobile Night 2 measured Snap at 461px of a 349px row.
  const toolbar = await page.evaluate(() => {
    const row = document.querySelector('.arrangement-tools');
    const r = row.getBoundingClientRect();
    const shown = [...row.querySelectorAll('button, select')].filter((e) => e.getClientRects().length);
    const off = shown.filter((e) => { const b = e.getBoundingClientRect(); return b.left < r.left - 0.5 || b.right > r.right + 0.5; }).map((e) => e.getAttribute('aria-label') ?? e.textContent.trim());
    const rows = new Set(shown.map((e) => Math.round(e.getBoundingClientRect().top))).size;
    const snap = row.querySelector('.arrangement-snap-compact select');
    const play = row.querySelector('.arrangement-play');
    return { rows, off, scrolls: row.scrollWidth > row.clientWidth + 0.5, snapRow: snap && play ? Math.round(snap.getBoundingClientRect().top) === Math.round(play.getBoundingClientRect().top) : false };
  });
  check('arrange: the tools are two rows at 393px, Snap beside Play, none scrolled off',
    toolbar.rows === 2 && toolbar.off.length === 0 && !toolbar.scrolls && toolbar.snapRow, JSON.stringify(toolbar));
  await page.getByRole('combobox', { name: 'Snap' }).selectOption('sixteenth');
  // A controlled select: React puts the old value back unless the editor took the new one.
  await page.waitForTimeout(100);
  const snapNow = await page.getByRole('combobox', { name: 'Snap' }).inputValue();
  check('arrange: the Snap picker sets the snap', snapNow === 'sixteenth', snapNow);
  await page.getByRole('button', { name: /^Save$/ }).first().tap();
  await sheet.getByRole('button', { name: 'Save to device' }).and(page.locator(':enabled')).waitFor({ timeout: 10_000 });
  const arrOut = outbox().filter((f) => f.endsWith('.json') && !f.endsWith('.bckgrnd.json')).at(-1);
  const arrangement = arrOut ? readFileSync(join(storage, 'app', 'outbox', arrOut), 'utf8') : '';
  let arrangementDoc = null;
  try { arrangementDoc = JSON.parse(arrangement); } catch { /* checked below */ }
  check('files: arrangement JSON reaches the outbox', arrangementDoc?.version === 1 && arrangementDoc?.track === 'warehouse', arrOut);
  await page.goBack();
  if (arrangement) {
    pickNext = join(pickedDir, 'arrangement.json');
    writeFileSync(pickNext, arrangement);
    await page.getByRole('button', { name: 'Open' }).filter({ hasText: 'Open' }).last().tap();
    await page.waitForFunction(() => /Opened arrangement\.json/.test(document.querySelector('.arrangement-status')?.textContent ?? ''), null, { timeout: 10_000 }).catch(() => {});
    const status = await page.locator('.arrangement-status').textContent();
    check('files: arrangement import through the picker', /Opened arrangement\.json/.test(status ?? ''), status ?? undefined);
  }
  if (shots) await page.screenshot({ path: resolve(shots, 'arrange.png') });

  // Night 14 on the phone: the working arrangement rendered offline in the export worker,
  // from the Projects page, out through the same chunked upload and share sheet.
  await tab('Projects').tap();
  await page.getByRole('radio', { name: 'Arrangement' }).tap();
  const meta = await page.getByTestId('export-meta').textContent();
  const wavsBefore = new Set(outbox().filter((f) => f.endsWith('.wav')));
  await page.getByRole('button', { name: 'Render arrangement' }).tap();
  await sheet.getByRole('button', { name: 'Share' }).and(page.locator(':enabled')).waitFor({ timeout: 180_000 });
  await sheet.getByRole('button', { name: 'Share' }).tap();
  await sheet.getByText('Opened the share sheet.').waitFor({ timeout: 5000 });
  const arrWav = outbox().find((f) => f.endsWith('.wav') && !wavsBefore.has(f));
  const arrBytes = arrWav ? readFileSync(join(storage, 'app', 'outbox', arrWav)) : Buffer.alloc(0);
  const frames = arrBytes.length >= 44 ? arrBytes.readUInt32LE(40) / 4 : 0;
  const bpm = Number(/(\d+(?:\.\d+)?) BPM/.exec(meta ?? '')?.[1]);
  const bars = Number(/(\d+) bars/.exec(meta ?? '')?.[1]);
  const nominal = (bars * 16 * 15 / bpm + 2) * 48000;
  check('export: the arrangement renders on the phone, reaching the outbox and the share sheet',
    /-arrangement-r\d+\.wav$/.test(arrWav ?? '') && arrBytes.subarray(0, 4).toString('latin1') === 'RIFF' && arrBytes.readUInt32LE(24) === 48000
      && arrBytes.length === 44 + frames * 4 && Math.abs(frames - nominal) <= bars * 16,
    `${arrWav} · ${meta} · ${frames} frames vs ${Math.round(nominal)} · ${(arrBytes.length / 1048576).toFixed(1)} MB`);
  await page.goBack();
  if (shots) await page.screenshot({ path: resolve(shots, 'export-arrangement.png') });

  // Night 27: the mix's stems, one ZIP through the same upload and sheet.
  await page.getByRole('radio', { name: 'Current mix' }).tap();
  await page.getByRole('radio', { name: 'Stems' }).tap();
  if (shots) await page.screenshot({ path: resolve(shots, 'export-stems.png') });
  await page.getByRole('button', { name: 'Export stems' }).tap();
  await sheet.getByRole('button', { name: 'Share' }).and(page.locator(':enabled')).waitFor({ timeout: 180_000 });
  await sheet.getByRole('button', { name: 'Share' }).tap();
  await sheet.getByText('Opened the share sheet.').waitFor({ timeout: 5000 });
  const zip = outbox().find((f) => f.endsWith('.zip'));
  const zipBytes = zip ? readFileSync(join(storage, 'app', 'outbox', zip)) : Buffer.alloc(0);
  const files = zipBytes.length > 22 ? zipBytes.readUInt16LE(zipBytes.length - 12) : 0;
  check('export: a ZIP of stems reaches the outbox and the share sheet', /-stems\.zip$/.test(zip ?? '') && zipBytes.subarray(0, 4).toString('latin1') === 'PK\x03\x04' && files > 4,
    `${zip} · ${files} files · ${(zipBytes.length / 1048576).toFixed(1)} MB`);
  await page.goBack();

  // Landscape: eight vertical faders across, tabs down the left.
  await page.setViewportSize({ width: 851, height: 393 });
  await tab('Mix').tap();
  await page.waitForTimeout(300);
  const wide = await page.evaluate(() => {
    const strips = [...document.querySelectorAll('.channel')].map((c) => c.getBoundingClientRect());
    const rail = document.querySelector('.phone-dock').getBoundingClientRect();
    return { strips: strips.length, oneRow: new Set(strips.map((r) => Math.round(r.top))).size === 1, right: Math.max(...strips.map((r) => r.right)), rail: Math.round(rail.width), overflowX: document.documentElement.scrollWidth - innerWidth };
  });
  check('landscape: eight vertical faders in one row, tabs on the left', wide.strips === 8 && wide.oneRow && wide.right <= 851 && wide.rail < 120 && wide.overflowX <= 0, JSON.stringify(wide));
  if (shots) await page.screenshot({ path: resolve(shots, 'landscape-mix.png') });

  check('wasm requests went through PHP, as on Android', served.wasmViaPhp.length > 0 && served.wasmViaPhp.every((w) => w.includes(' 200 application/wasm')), served.wasmViaPhp.join(', '));
  check('no request left 127.0.0.1 (airplane mode)', external.length === 0, external.slice(0, 5).join(', ') || `${served.asset} asset + ${served.php} PHP requests, all local`);
  check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | ') || undefined);
  check('no failed requests', failedRequests.length === 0, failedRequests.slice(0, 5).join(', ') || undefined);
} catch (error) {
  check('run completed', false, String(error).split('\n')[0]);
  if (phpLog) console.log(phpLog.split('\n').filter((l) => / [45]\d\d /.test(l)).slice(-10).join('\n'));
} finally {
  await browser.close();
  stop();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} ok`);
process.exit(failed.length ? 1 : 0);
