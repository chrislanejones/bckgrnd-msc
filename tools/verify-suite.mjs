/**
 * One verification command per distribution (Night 6G, section 1).
 *
 *   pnpm run verify:web       # the Netlify build in dist/: no PHP at runtime, no Laravel
 *   pnpm run verify:desktop   # Laravel + the NativePHP-facing code paths
 *
 * Both start from shared gates (contracts, scenes, editing, types, lint), then exercise
 * their own distribution. The web suite serves dist/ with a plain static server, so
 * an accidental API dependency fails the same way it would on Netlify. The desktop
 * suite runs PHPUnit and the browser checks against `php artisan serve`; the
 * installed-app check (`tools/verify-native.mjs`) runs only with VERIFY_NATIVE=1,
 * because it needs an installed app, X11 and xdotool.
 *
 * Build first: `pnpm run build:netlify` (web) or `pnpm run build` (desktop).
 */
import { spawn, spawnSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const target = process.argv[2];
if (!['web', 'desktop'].includes(target)) {
  console.error('usage: node tools/verify-suite.mjs web|desktop');
  process.exit(2);
}

const results = [];
function step(name, cmd, args, env = {}) {
  console.log(`\n=== ${name}`);
  // Chromium cannot open UTF-8 file paths under the C locale, and the project checks
  // deliberately use a non-ASCII temp path. Minimal images often leave LANG unset.
  const locale = process.env.LANG ? {} : { LANG: 'C.UTF-8' };
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...locale, ...env } });
  results.push([name, r.status === 0]);
  return r.status === 0;
}
const servers = new Set();
function stop(pid) {
  servers.delete(pid);
  try { process.kill(-pid); } catch { /* already gone */ }
}
process.on('exit', () => [...servers].forEach(stop));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1));
const answers = async (url) => { try { await fetch(url, { signal: AbortSignal.timeout(2000) }); return true; } catch { return false; } };
async function withServer(cmd, args, url, fn) {
  // A server left over from an earlier run would answer in place of this one, with an
  // older build or its own errors on every page.
  if (await answers(url)) {
    console.error(`${url} is already in use. Stop what is running there and start again.`);
    results.push([`server on ${url}`, false]);
    return;
  }
  // Its own process group: `artisan serve` starts a second PHP process, which outlives it
  // if only artisan is stopped, and keeps the port.
  const server = spawn(cmd, args, { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], detached: true });
  servers.add(server.pid);
  try {
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(url)).ok) break; } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    await fn();
  } finally { stop(server.pid); }
}

/**
 * The interface check's parts, side by side, each lane with its own server: about 5 minutes
 * instead of 13 on four cores. Up to three lanes, leaving a core free, because the checks
 * time real audio. VERIFY_LANES=1 runs them one after another. Longest parts first.
 */
async function interfaceLanes() {
  const parts = ['layout', 'fills', 'rise', 'repeat', 'recording', 'arrangement', 'drawer', 'export'];
  const wanted = Number(process.env.VERIFY_LANES) || availableParallelism() - 1;
  const lanes = Math.max(1, Math.min(3, wanted));
  const locale = process.env.LANG ? {} : { LANG: 'C.UTF-8' };
  await Promise.all(Array.from({ length: lanes }, async (_, i) => {
    const port = 8081 + i;
    const url = `http://127.0.0.1:${port}`;
    await withServer('php', ['artisan', 'serve', '--host=127.0.0.1', `--port=${port}`], url, async () => {
      for (let part = parts.shift(); part; part = parts.shift()) {
        const started = Date.now();
        const child = spawn('node', ['tools/verify-ui.mjs', url, '--only', part], { cwd: root, env: { ...process.env, ...locale } });
        let out = '';
        child.stdout.on('data', (d) => { out += d; });
        child.stderr.on('data', (d) => { out += d; });
        const code = await new Promise((done) => child.on('close', done));
        console.log(`\n=== ui: ${part} (${Math.round((Date.now() - started) / 1000)} s)\n${out}`);
        results.push([`ui: ${part}`, code === 0]);
      }
    });
  }));
  // No lane could start: the parts nobody took have not run, so they have not passed.
  for (const part of parts) results.push([`ui: ${part} (not run)`, false]);
}

step('contract', 'node', ['tools/check-contract.mjs']);
step('scenes', 'node', ['tools/check-scenes.mjs']);
step('recording', 'node', ['tools/check-recording.mjs']);
step('arrangement', 'node', ['tools/check-arrangement.mjs', '--mutants']);
step('editing', 'node', ['tools/check-editing.mjs']);
step('harmony', 'node', ['tools/check-harmony.mjs']);
step('arrangement render', 'node', ['tools/check-arrangement-render.mjs']);
step('harmony render', 'node', ['tools/check-harmony-render.mjs']);
step('compressor render (1.0 bypass bytes, presets, limiter)', 'node', ['tools/check-dynamics-render.mjs']);
step('sidechain render (Night 23 bypass bytes, presets, arrangement)', 'node', ['tools/check-sidechain-render.mjs']);
step('loudness meter and export normalization', 'node', ['tools/check-loudness.mjs']);
step('stem export (stems add up to the mix, ZIP)', 'node', ['tools/check-stems.mjs']);
step('everything in 1.1 at once (limiter, stems, Panic, Stop)', 'node', ['tools/check-combined.mjs']);
step('typecheck', process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit']);
step('lint', process.execPath, ['node_modules/eslint/bin/eslint.js', '.']);

if (target === 'web') {
  step('dist audit', 'node', ['tools/check-dist.mjs']);
  const url = 'http://127.0.0.1:8090';
  await withServer('node', ['tools/serve-dist.mjs', '8090'], url, async () => {
    step('static browser: library, catalog, audio', 'node', ['tools/verify-static.mjs', url]);
    step('static browser: projects, save/reopen, export', 'node', ['tools/verify-projects.mjs', url]);
    step('static browser: chords and melodic variation', 'node', ['tools/verify-ui-harmony.mjs', url]);
    step('static browser: compressor', 'node', ['tools/verify-ui-dynamics.mjs', url]);
    step('static browser: kick sidechain', 'node', ['tools/verify-ui-sidechain.mjs', url]);
    step('static browser: matrices and held pads', 'node', ['tools/verify-ui-matrix.mjs', url]);
    step('static browser: loudness', 'node', ['tools/verify-ui-loudness.mjs', url]);
    step('static browser: stem export', 'node', ['tools/verify-ui-stems.mjs', url]);
  });
} else {
  step('phpunit', 'php', ['vendor/bin/phpunit']);
  await interfaceLanes();
  const url = 'http://127.0.0.1:8080';
  await withServer('php', ['artisan', 'serve', '--host=127.0.0.1', '--port=8080'], url, async () => {
    step('editor', 'node', ['tools/verify-editor.mjs', url]);
    step('audio', 'node', ['tools/verify-audio.mjs', url]);
    step('projects', 'node', ['tools/verify-projects.mjs', url]);
    step('chords and melodic variation', 'node', ['tools/verify-ui-harmony.mjs', url]);
    step('compressor', 'node', ['tools/verify-ui-dynamics.mjs', url]);
    step('kick sidechain', 'node', ['tools/verify-ui-sidechain.mjs', url]);
    step('matrices and held pads', 'node', ['tools/verify-ui-matrix.mjs', url]);
    step('loudness', 'node', ['tools/verify-ui-loudness.mjs', url]);
    step('stem export', 'node', ['tools/verify-ui-stems.mjs', url]);
  });
  if (process.env.VERIFY_NATIVE === '1') step('installed native app', 'node', ['tools/verify-native.mjs']);
  else console.log('\n(skipped installed native app: set VERIFY_NATIVE=1 on a machine with the app installed)');
}

console.log(`\n${target} verification:`);
for (const [name, ok] of results) console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name}`);
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
