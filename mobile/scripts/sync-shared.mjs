// Copies the shared application into the mobile shell before a build.
//
// NativePHP Mobile bundles the Laravel app it runs in (this `mobile/` directory) and
// nothing outside it, so the shared PHP music library, the contracts, the Blade page
// and the built React/WASM assets have to be inside `mobile/` when `native:run` or
// `native:package` zips it. Symlinks out of `mobile/` would not survive that, so this
// copies. Every path written here is gitignored: the source of truth stays at the
// repository root, and there is still only one engine, one library and one UI.
//
// Build the shared assets first, at the repository root:
//   pnpm run build:engine && pnpm run build
// then, from mobile/:
//   composer sync          (node scripts/sync-shared.mjs)
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';

const mobile = resolve(import.meta.dirname, '..');
const root = resolve(mobile, '..');

/** [from (repo root), to (mobile/)], copied whole. Keep in step with mobile/.gitignore. */
export const SHARED = [
  // PHP: the music library and project contract code, used unchanged.
  ['app/Support', 'app/Support'],
  ['app/Http/Controllers/TrackController.php', 'app/Http/Controllers/TrackController.php'],
  ['app/Http/Controllers/VariationController.php', 'app/Http/Controllers/VariationController.php'],
  ['app/Http/Controllers/PresetController.php', 'app/Http/Controllers/PresetController.php'],
  ['config/bckgrnd.php', 'config/bckgrnd.php'],
  // Read by app/Support/Project through dirname(__DIR__, 3)/contracts.
  ['contracts', 'contracts'],
  // The one page shell, the same one desktop and `artisan serve` render.
  ['resources/views/app.blade.php', 'resources/views/app.blade.php'],
  // Built frontend: React app, worklet, wasm engine, library, shared runtime.
  ['public/build', 'public/build'],
  ['public/wasm', 'public/wasm'],
  ['public/library', 'public/library'],
  ['public/shared', 'public/shared'],
  ['public/build-manifest.json', 'public/build-manifest.json'],
  ['public/favicon.svg', 'public/favicon.svg'],
  ['public/icon.png', 'public/icon.png'],
  ['public/probe.html', 'public/probe.html'],
  ['public/probe.js', 'public/probe.js'],
];

// public/icon.png is also what NativePHP turns into launcher icons
// (InstallsAppIcon). The shared one is 512 px: enough for Android, small for iOS.

const required = [
  'public/build/assets/app.js',
  'public/build/assets/app.css',
  'public/build/engine-worklet.js',
  'public/wasm/bckgrnd_msc_engine_bg.wasm',
  'public/build-manifest.json',
  'public/library/index.json',
];
const missing = required.filter((path) => !existsSync(resolve(root, path)));
if (missing.length) {
  console.error(`Shared build output is missing:\n  ${missing.join('\n  ')}\n\n` +
    'Build it at the repository root first:\n  pnpm run build:engine && pnpm run build');
  process.exit(1);
}

let files = 0;
for (const [from, to] of SHARED) {
  const source = resolve(root, from);
  const target = resolve(mobile, to);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target, {
    recursive: true,
    // Source maps are 1 MB+ that only devtools would ask for; the phone build skips them.
    filter: (path) => {
      if (path.endsWith('.map')) return false;
      files += 1;
      return true;
    },
  });
}

const manifest = JSON.parse(readFileSync(resolve(root, 'public/build-manifest.json'), 'utf8'));
let commit = 'unknown';
try {
  commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
} catch { /* not a git checkout */ }

// What the shell was built from, for the diagnostics screen and bug reports.
writeFileSync(resolve(mobile, 'shared.json'), JSON.stringify({
  syncedAt: new Date().toISOString(),
  commit,
  buildId: manifest.buildId,
  manifestCommit: manifest.appCommit,
  dirty: manifest.dirty,
}, null, 2) + '\n');

console.log(`Synced ${files} shared files into mobile/ (build ${manifest.buildId.slice(0, 12)}, app ${manifest.appCommit.slice(0, 7)}${manifest.dirty ? ', working tree' : ''})`);
