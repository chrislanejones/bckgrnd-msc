import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
// Start empty: public/shared is git-ignored and goes into the build id, so a file left
// by another branch's build would ship in this one without making the tree dirty.
rmSync(resolve(root, 'public/shared'), { recursive: true, force: true });
mkdirSync(resolve(root, 'public/shared'), { recursive: true });
await build({ entryPoints: [resolve(root, 'frontend/lib/shared.ts')], outfile: resolve(root, 'public/shared/runtime.js'), bundle: true, format: 'esm', platform: 'neutral', target: 'es2022' });
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.shared.json'], { cwd: root, stdio: 'inherit' });
// An import without its extension, `import("./x")` types included, is silently `any` under NodeNext.
function extensions(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) extensions(path);
    else if (entry.name.endsWith('.d.ts')) writeFileSync(path, readFileSync(path, 'utf8').replace(/(from |import\()(['"])(\.\.?\/[^'"]+)\2/g, (_s, how, q, p) => `${how}${q}${p.endsWith('.js') ? p : p + '.js'}${q}`));
  }
}
extensions(resolve(root, 'public/shared/types'));
writeFileSync(resolve(root, 'public/shared/runtime.d.ts'), "export * from './types/frontend/lib/shared.js';\n");
