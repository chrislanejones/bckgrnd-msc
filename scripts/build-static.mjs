/**
 * Produce the static build.
 *
 * Generates everything a PHP-free deployment needs:
 *
 *   public/library/*.json  — the track library, exported from the PHP source so the
 *                            static and Laravel shapes cannot disagree
 *   public/library/variations/*.json — the static variation catalog (Night 4)
 *   public/index.html      — the shell, copied from frontend/static.html
 *   dist/                  — just the files a static host serves, for Netlify
 *
 * The wasm engine and the Vite bundle are separate steps; this only covers what the
 * library and the document shell need.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');

function run(command, args, label) {
  process.stdout.write(`[static] ${label}\n`);
  execFileSync(command, args, { cwd: root, stdio: 'inherit' });
}

// 1. Export the library from PHP. This is the same `App\Support\Music\Library` the API
//    serves, so the two shapes are guaranteed to describe the same instrument.
//    Only the PHP CLI is needed: the exporters autoload `App\` themselves
//    (tools/autoload-app.php), so the web build never runs `composer install` and never
//    installs NativePHP or its PHP platform requirement.
//    PHP 8.4 or newer, as everywhere else: 8.3 rounds one Basement value differently and
//    silently rewrites public/library/basement.json.
let php;
try {
  php = execFileSync('php', ['-r', 'echo PHP_VERSION;'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
} catch {
  console.error('[static] the PHP CLI is needed at build time (not at runtime) to export the library.');
  process.exit(1);
}
const [major, minor] = php.split('.').map(Number);
if (!(major > 8 || (major === 8 && minor >= 4))) {
  console.error(`[static] PHP 8.4 or newer is needed to export the library; \`php\` on PATH is ${php || 'unknown'}. Nothing was changed.`);
  process.exit(1);
}
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
run('php', ['tools/export-library.php', 'public/library'], 'exporting the track library');
// 1a. The variation catalog: what POST /api/variations answers for each track as
//     written, keyed by the source's content hash. Generated, not committed (~3 MB).
run('php', ['tools/export-variations.php', 'public/library/variations'], 'exporting the variation catalog');

// 1b. Rebuild the app with VITE_STATIC=1, so the bundle reads the exported JSON
//     directly instead of firing an /api request that a static host cannot answer.
//     Done here rather than relying on a runtime probe: a probe would 404 on every
//     page load.
run('pnpm', ['run', 'build:app:static'], 'building the app in static mode');

// 2. Copy the shell. `public/index.html` is only reached when there is no Laravel
//    route in front of it; with `php artisan serve` the route wins.
mkdirSync(resolve(root, 'public'), { recursive: true });
// Stamp the bundle URLs with this build, as the Blade shell does with the file date:
// the names are fixed, so without a key the browser keeps an old app.js.
const stamp = JSON.parse(readFileSync(resolve(dist, 'build-manifest.json'), 'utf8')).buildId;
const shell = readFileSync(resolve(root, 'frontend/static.html'), 'utf8').replace(
  /(\/build\/assets\/app\.(?:js|css))"/g,
  `$1?v=${stamp}"`,
);
writeFileSync(resolve(dist, 'index.html'), shell);
console.log('[static] wrote dist/index.html');

// 3. Sanity check: the engine and the frontend bundle must already exist, or the
//    result is a shell that renders nothing.
const missing = [];
for (const asset of [
  'public/wasm/bckgrnd_msc_engine_bg.wasm',
  'public/build/assets/app.js',
  'public/build/engine-worklet.js',
]) {
  if (!existsSync(resolve(root, asset))) missing.push(asset);
}
if (missing.length) {
  console.error(
    `[static] missing build output: ${missing.join(', ')}\n` +
      '         run `pnpm run build:engine && pnpm run build` first.',
  );
  process.exit(1);
}

// 4. Assemble dist/: only what a static host should serve. public/ also holds
//    Laravel's index.php, which a static host would hand out as a download.
cpSync(resolve(root, 'public/build/engine-worklet.js'), resolve(dist, 'build/engine-worklet.js'));
for (const entry of ['favicon.svg', 'wasm', 'library', 'shared']) {
  cpSync(resolve(root, 'public', entry), resolve(dist, entry), { recursive: true });
}
cpSync(resolve(root, 'contracts'), resolve(dist, 'contracts'), { recursive: true });
console.log('[static] assembled dist/');

console.log('[static] ready — serve dist/ with any static file server');
