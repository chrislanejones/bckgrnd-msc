import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const hashTree = (path) => {
  const entries = {};
  const visit = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = resolve(dir, e.name);
      if (e.isDirectory()) visit(p); else entries[relative(path, p).replaceAll('\\', '/')] = sha(readFileSync(p));
    }
  }; visit(path); return entries;
};
// The static site reads the exported variation catalog, so its manifest (written to dist/)
// lists it. Everywhere else PHP answers, and `public/library/variations` is only there if a
// static build ran first: left out, so one commit has one build id in the desktop packages,
// the hosting image and the phone app.
const isStatic = !!process.env.BCKGRND_MANIFEST_PATH;
const library = Object.fromEntries(Object.entries(hashTree(resolve(root, 'public/library')))
  .filter(([file]) => isStatic || !file.startsWith('variations/')));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
// A Docker build has no .git (Dockerfile): it passes the commit in BCKGRND_APP_COMMIT.
const pinned = process.env.BCKGRND_APP_COMMIT;
const manifest = {
  format: 'bckgrnd-msc/build', version: 1, appCommit: pinned || git('rev-parse', 'HEAD'),
  dirty: pinned ? false : git('status', '--porcelain', '--untracked-files=normal') !== '',
  renderer: 'project-renderer-1',
  // The musical version comes from the contract, so a format bump can't ship a stale stamp.
  projectVersion: JSON.parse(readFileSync(resolve(root, 'contracts/project.schema.json'), 'utf8')).properties.version.const,
  snapshotVersion: 1,
  frontend: hashTree(resolve(root, 'frontend')),
  engine: hashTree(resolve(root, 'public/wasm')), library,
  contracts: hashTree(resolve(root, 'contracts')), shared: hashTree(resolve(root, 'public/shared')),
  worklet: sha(readFileSync(resolve(root, 'public/build/engine-worklet.js'))),
};
manifest.buildId = sha(JSON.stringify(manifest));
writeFileSync(resolve(root, process.env.BCKGRND_MANIFEST_PATH ?? 'public/build-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Build ${manifest.buildId}, app ${manifest.appCommit}${manifest.dirty ? ' (working tree)' : ''}`);
