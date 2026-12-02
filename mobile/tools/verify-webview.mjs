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
// What is not: the real WebView build, Android audio output, PHP 8.4 (this runs the
// local PHP CLI), the POST body shim. Those are the device checklist's job.
//
// Usage, from mobile/ after `composer sync`:
//   node tools/verify-webview.mjs [--screenshots <dir>]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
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

// The Android routing, server-side (see the router for why not in Playwright).
const php = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', 'public', 'tools/webview-router.php'], { cwd: mobile, stdio: ['ignore', 'ignore', 'pipe'] });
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
page.on('console', (m) => { if (m.type() === 'error') pageErrors.push(m.text()); });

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

  check('wasm requests went through PHP, as on Android', served.wasmViaPhp.length > 0 && served.wasmViaPhp.every((w) => w.includes(' 200 application/wasm')), served.wasmViaPhp.join(', '));
  check('no request left 127.0.0.1 (airplane mode)', external.length === 0, external.slice(0, 5).join(', ') || `${served.asset} asset + ${served.php} PHP requests, all local`);
  check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | ') || undefined);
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
