/**
 * Stem export in the real app (Night 27, version 1.1), in Chromium.
 *
 * Export's Files choice: One file by default, Stems for the current mix and the
 * arrangement. The downloaded ZIP is opened here: its WAVs are 24-bit, one length, and add
 * up to the one file the same project exports. A cut stem is left out and named; Cancel
 * works; the project is unchanged. Layout at seven sizes: nothing scrolls sideways or is
 * cut, targets are 24 px with a mouse and 44 px on touch.
 *
 * The set waits on disk, not in memory (`frontend/lib/scratch.ts`): what is there during and
 * after an export, a cancelled one, a page that closed, and a browser that can't.
 *
 * Usage: node tools/verify-ui-stems.mjs [base-url] [--shots <dir>]
 */

import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { crc32 } from 'node:zlib';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? resolve(args[shotsAt + 1]) : null;
const baseUrl = args.find((a, i) => !a.startsWith('--') && (shotsAt < 0 || i !== shotsAt + 1)) ?? 'http://127.0.0.1:8090';
if (shots) mkdirSync(shots, { recursive: true });
const executablePath = process.env.PLAYWRIGHT_CHROMIUM && existsSync(process.env.PLAYWRIGHT_CHROMIUM) ? process.env.PLAYWRIGHT_CHROMIUM : undefined;

const failures = [];
let passed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (ok) passed += 1;
  else failures.push(name);
}

const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const T = { timeout: 90000 };
async function open(width, height, extra = {}) {
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true, ...extra });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => void d.accept());
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('article.stem');
  return { page, errors, context };
}
async function openExport(page) {
  await page.getByRole('button', { name: /^Projects ·/ }).first().click();
  const group = page.locator('dialog.project-dialog').getByRole('group', { name: 'Export' });
  await group.waitFor(T);
  return group;
}

/** The stored entries of a ZIP, checksums checked. */
function unzip(path) {
  const b = readFileSync(path);
  const out = [];
  let at = 0;
  while (b.readUInt32LE(at) === 0x04034b50) {
    const size = b.readUInt32LE(at + 18), n = b.readUInt16LE(at + 26);
    const data = b.subarray(at + 30 + n, at + 30 + n + size);
    out.push({ name: b.toString('utf8', at + 30, at + 30 + n), data, ok: b.readUInt16LE(at + 8) === 0 && crc32(data) === b.readUInt32LE(at + 14) });
    at += 30 + n + size;
  }
  return out;
}
const sample = (b, o) => b.readIntLE(o, 3) / 0x7fffff;
/** The stems of a ZIP against the one-file export of the same thing. */
function compare(entries, wavPath) {
  const mix = readFileSync(wavPath);
  const n = (mix.length - 44) / 2;
  const formats = entries.every((e) => e.ok && e.data.readUInt16LE(34) === 24 && e.data.length === 44 + n * 3);
  let worst = 0;
  if (formats) for (let i = 0; i < n; i++) {
    let sum = 0;
    for (const e of entries) sum += sample(e.data, 44 + i * 3);
    worst = Math.max(worst, Math.abs(sum - mix.readInt16LE(44 + i * 2) / 32767));
  }
  return { formats, worst };
}
async function get(page, group, button) {
  const download = page.waitForEvent('download', T);
  await group.getByRole('button', { name: button }).click();
  const d = await download;
  const path = await d.path();
  // The button comes back once the notice is up.
  await group.getByRole('button', { name: /^Cancel export/ }).waitFor({ state: 'detached', ...T });
  return { path, name: d.suggestedFilename(), notice: await page.getByTestId('project-status').textContent() };
}

async function mix() {
  const { page, errors, context } = await open(1440, 900);
  let group = await openExport(page);
  const files = group.getByRole('radiogroup', { name: 'Files' });
  check('mix: one file is the default', await files.getByRole('radio', { name: 'One file' }).getAttribute('aria-checked') === 'true' && await group.getByTestId('export-stems-note').count() === 0);
  const before = await page.evaluate(() => JSON.stringify(window.__BCKGRND_PROJECT__()));
  const one = await get(page, group, 'Export WAV');
  await files.getByRole('radio', { name: 'One file' }).focus();
  await page.keyboard.press('ArrowRight');
  check('mix: the arrow keys choose Stems', await files.getByRole('radio', { name: 'Stems' }).getAttribute('aria-checked') === 'true' && await page.evaluate(() => document.activeElement?.textContent === 'Stems'));
  if (shots) await page.screenshot({ path: join(shots, 'stems-mix-1440.png') });
  const set = await get(page, group, 'Export stems');
  const entries = unzip(set.path);
  const names = entries.map((e) => e.name.split('/').pop());
  const c = compare(entries, one.path);
  check('mix: a ZIP of 24-bit WAVs, numbered as the mixer is', /-stems\.zip$/.test(set.name) && c.formats && names.includes('1 Kick.wav') && names.includes('4 Bass.wav'), `${set.name}: ${names.join(', ')}`);
  check('mix: they add up to the one-file export', c.formats && c.worst < 6.2e-4, `off by ${c.worst.toExponential(1)}`);
  check('mix: the notice counts them', set.notice.includes(`Exported ${entries.length} stems`) && /LUFS/.test(set.notice), set.notice);

  await group.getByLabel('Loudness').selectOption('broadcast');
  const loud = await get(page, group, 'Export stems');
  check('mix: normalized, they add up to −23 LUFS', /−(23\.[01]|22\.9) LUFS/.test(loud.notice), loud.notice);
  await files.getByRole('radio', { name: 'One file' }).click();
  const loudOne = await get(page, group, 'Export WAV');
  await files.getByRole('radio', { name: 'Stems' }).click();
  const l = compare(unzip(loud.path), loudOne.path);
  const quieter = compare(unzip(loud.path), one.path);
  check('mix: and to the one file exported at that loudness, which is not the one as mixed', l.formats && l.worst < 6.2e-4 && quieter.worst > 0.01, `off by ${l.worst.toExponential(1)}; from the one as mixed, ${quieter.worst.toExponential(1)}`);
  await group.getByLabel('Loudness').selectOption('');
  check('mix: the project is unchanged', before === await page.evaluate(() => JSON.stringify(window.__BCKGRND_PROJECT__())));

  await group.getByRole('button', { name: 'Export stems' }).click();
  await group.getByRole('button', { name: /^Cancel export/ }).click(T);
  await page.waitForFunction(() => /Export cancelled/.test(document.querySelector('[data-testid="project-status"]')?.textContent ?? ''), null, T);
  check('mix: Cancel stops it', await group.getByRole('button', { name: 'Export stems' }).isEnabled());

  // A browser out of room for Blobs still says how large one is, and fails on reading it.
  await page.evaluate(() => { const read = Blob.prototype.arrayBuffer; Blob.prototype.arrayBuffer = function f() { Blob.prototype.arrayBuffer = read; return Promise.reject(new DOMException('gone', 'NotReadableError')); }; });
  await group.getByRole('button', { name: 'Export stems' }).click();
  await page.waitForFunction(() => /Export failed: There was no room/.test(document.querySelector('[data-testid="project-status"]')?.textContent ?? ''), null, T).then(() => true, () => false)
    .then((ok) => check('mix: a file the browser had no room for is not called exported', ok));

  await page.getByRole('button', { name: 'Close projects' }).click();
  await page.getByRole('button', { name: 'Cut Kick', exact: true }).first().click();
  group = await openExport(page);
  const cut = await get(page, group, 'Export stems');
  check('mix: a cut stem is left out and named', !unzip(cut.path).some((e) => /Kick/.test(e.name)) && /left out: .*Kick/.test(cut.notice), cut.notice);
  check('mix: no page errors', errors.length === 0, errors.join('; '));
  await context.close();
}

/** What stem exports have on disk: each folder's files and their sizes. */
const onDisk = (page) => page.evaluate(async () => {
  const out = {};
  try {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('exports');
    for await (const [name, dir] of root.entries()) {
      out[name] = {};
      for await (const [f, h] of dir.entries()) out[name][f] = (await h.getFile()).size;
    }
  } catch { /* no exports yet */ }
  return out;
});
async function scratch() {
  const { page, errors, context } = await open(1280, 720);
  // A left-over folder, one from this minute, and one another open page holds.
  const names = await page.evaluate(async () => {
    const old = Date.now() - 3_600_000;
    const names = { left: `${old}-left`, recent: `${Date.now()}-recent`, held: `${old}-held` };
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('exports', { create: true });
    for (const n of Object.values(names)) await (await root.getDirectoryHandle(n, { create: true })).getFileHandle('kick', { create: true });
    return names;
  });
  const other = await context.newPage();
  await other.goto(`${baseUrl}/`);
  await other.evaluate((n) => new Promise((held) => { void navigator.locks.request(`bckgrnd-msc:exports/${n}`, () => { held(); return new Promise(() => {}); }); }), names.held);
  await page.bringToFront();
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('article.stem');
  await page.waitForFunction(async (n) => { const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('exports'); for await (const k of root.keys()) if (k === n) return false; return true; }, names.left, T).catch(() => {});
  const swept = await onDisk(page);
  check('disk: opening the app removes what a closed page left, and nothing else', !swept[names.left] && !!swept[names.recent] && !!swept[names.held], Object.keys(swept).join(', '));

  const group = await openExport(page);
  await group.getByRole('radio', { name: 'Stems' }).click();
  const mine = async () => Object.entries(await onDisk(page)).filter(([k]) => !Object.values(names).includes(k));
  // Cancelled once its files are open.
  await group.getByRole('button', { name: 'Export stems' }).click();
  let during = [];
  for (let i = 0; i < 200 && !(during[0] && Object.keys(during[0][1]).length === 9); i++) { during = await mine(); await page.waitForTimeout(20); }
  await group.getByRole('button', { name: /^Cancel export/ }).click(T);
  await page.waitForFunction(() => /Export cancelled/.test(document.querySelector('[data-testid="project-status"]')?.textContent ?? ''), null, T);
  check('disk: an export writes a file for each stem', during.length === 1 && Object.keys(during[0][1]).length === 9, JSON.stringify(during));
  check('disk: Cancel takes it away', (await mine()).length === 0, JSON.stringify(await mine()));

  const set = await get(page, group, 'Export stems');
  const wanted = readFileSync(set.path);
  const entries = unzip(set.path);
  const kept = await mine();
  const audio = entries.reduce((n, e) => n + e.data.length - 44, 0);
  const waiting = kept.length === 1 ? Object.values(kept[0][1]).reduce((a, b) => a + b, 0) : 0;
  check('disk: the download reads its audio from those files', entries.every((e) => e.ok) && waiting >= audio && audio > 0, `${waiting} bytes on disk, ${audio} in the ZIP`);

  // The same export where the browser has no such storage, or its workers can't write there.
  const same = async (name, change) => {
    await page.evaluate(change);
    const before = (await mine()).length;
    const mem = await get(page, group, 'Export stems');
    check(`disk: ${name}, the same file comes out of memory`, readFileSync(mem.path).equals(wanted) && (await mine()).length === before, mem.notice);
  };
  await same('with a full quota', () => { navigator.storage.estimate = async () => ({ quota: 1000, usage: 999 }); });
  await same('without file storage', () => { navigator.storage.estimate = undefined; });
  await context.close();

  // What the page asks its worker, changed: a folder the worker can't open, so the chunks go
  // to the page. And a worker whose stems run hot, so the set renders twice.
  const old = await open(1280, 720);
  await old.page.evaluate(() => {
    const W = window.Worker;
    window.Worker = function f(u, o) {
      const w = new W(u, o); const post = w.postMessage.bind(w);
      w.postMessage = (m, t) => { if (window.__noDisk) m.folder = 'gone'; post(m, t); };
      return w;
    };
    window.__noDisk = true;
  });
  const g = await openExport(old.page);
  await g.getByRole('radio', { name: 'Stems' }).click();
  const mem = await get(old.page, g, 'Export stems');
  check('disk: with a worker that can’t write files, the same file and no folder left', readFileSync(mem.path).equals(wanted) && !Object.keys(await onDisk(old.page)).length, mem.notice);
  await old.page.route(/export-worker/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/(\w+)\.stems_into\(this\.block\)/, '(() => { const n = $1.stems_into(this.block); for (let i = 0; i < n * 18; i++) this.block[i] *= 2; return n; })()') });
  });
  const hotMem = await get(old.page, g, 'Export stems');
  await old.page.evaluate(() => { window.__noDisk = false; });
  const hot = await get(old.page, g, 'Export stems');
  check('disk: a set rendered again, turned down, is the same from disk', /All turned down/.test(hot.notice) && unzip(hot.path).every((e) => e.ok) && readFileSync(hot.path).equals(readFileSync(hotMem.path)), hot.notice);
  check('disk: no page errors', errors.length + old.errors.length === 0, [...errors, ...old.errors].join('; '));
  await old.context.close();
}

/** A short arrangement, started in the drawer as a person would. */
async function startArrangement(page) {
  await page.evaluate(() => localStorage.setItem('bckgrnd-msc:arrangement-open', 'open'));
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.arrangement').getByRole('button', { name: 'Start an empty arrangement', exact: true }).click();
  // Eight bars: long enough to hear, short enough to render twice.
  await page.evaluate(() => { const ed = window.__BCKGRND_ARRANGEMENT__(); ed.load({ ...ed.working, lengthBars: 8 }, []); });
}
async function arrangement() {
  const { page, errors, context } = await open(1280, 720);
  let group = await openExport(page);
  await group.getByRole('radio', { name: 'Stems' }).click();
  await group.getByRole('radio', { name: 'Arrangement' }).click();
  check('arrangement: with none open, Export stems is off and says why', await group.getByRole('button', { name: 'Export stems' }).isDisabled() && /No arrangement is open/.test(await group.getByTestId('export-refusal').textContent()));
  await page.getByRole('button', { name: 'Close projects' }).click();
  await startArrangement(page);
  group = await openExport(page);
  await group.getByRole('radio', { name: 'Arrangement' }).click();
  await group.getByRole('radio', { name: 'One file' }).click();
  const one = await get(page, group, 'Render arrangement');
  await group.getByRole('radio', { name: 'Stems' }).click();
  const size = await group.getByTestId('export-size').textContent();
  check('arrangement: it says the size, the depth and the ZIP before it renders', /^Up to \d/.test(size) && /24-bit/.test(await group.getByTestId('export-meta').textContent()), size);
  check('arrangement: the app’s own start settings are none it “doesn’t know”', !/doesn't know/.test(one.notice), one.notice);
  if (shots) await page.screenshot({ path: join(shots, 'stems-arrangement-1280.png') });
  const set = await get(page, group, 'Export stems');
  const entries = unzip(set.path);
  const c = compare(entries, one.path);
  check('arrangement: the stems add up to the rendered arrangement', /-arrangement-r\d+-stems\.zip$/.test(set.name) && c.formats && entries.length > 3 && c.worst < 6.2e-4, `${entries.length} stems, off by ${c.worst.toExponential(1)}`);
  check('arrangement: no page errors', errors.length === 0, errors.join('; '));
  await context.close();
}

async function layout(name, width, height, touch) {
  const { page, errors, context } = await open(width, height, touch ? { hasTouch: true, isMobile: true } : {});
  const group = await openExport(page);
  await group.getByRole('radio', { name: 'Stems' }).click();
  await group.getByRole('radio', { name: 'Arrangement' }).click();
  await group.getByLabel('Loudness').selectOption('podcast').catch(() => {});
  await group.getByRole('button', { name: 'Export stems' }).scrollIntoViewIfNeeded();
  const m = await group.evaluate((g) => {
    const all = [...g.querySelectorAll('button, p, dd, .export-label')];
    return {
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth || g.closest('dialog').scrollWidth > g.closest('dialog').clientWidth,
      cut: all.filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline').map((el) => el.textContent),
      outside: all.filter((el) => { const r = el.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 0.5; }).map((el) => el.textContent),
      small: Math.min(...[...g.querySelectorAll('button')].map((el) => el.getBoundingClientRect().height)),
    };
  });
  check(`${name}: fits across, nothing cut`, !m.sideways && !m.cut.length && !m.outside.length, [m.sideways ? 'scrolls sideways' : '', ...m.cut, ...m.outside].filter(Boolean).join(', '));
  check(`${name}: targets are ${touch ? 44 : 24} px`, m.small >= (touch ? 44 : 24) - 0.5, `${m.small}`);
  if (shots) await page.screenshot({ path: join(shots, `stems-${name}.png`) });
  check(`${name}: no page errors`, errors.length === 0, errors.join('; '));
  await context.close();
}

/**
 * Night 28, desktop pages only (the static build has no bridge): the upload to PHP stops when
 * the export is cancelled, before any Save dialog, and a failed one is taken away. The bridge
 * is answered here; NativeExportTest covers the PHP side.
 */
async function desktopSaving() {
  if ((await fetch(new URL('/api/tracks', baseUrl))).status === 404) return;
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  let calls = [], answer = {}, slow = 0;
  await page.route(new URL('/', baseUrl).href, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('<head>', '<head><meta name="bckgrnd-native-token" content="test">') });
  });
  await page.route('**/api/native/projects/**', async (route) => {
    const action = new URL(route.request().url()).pathname.split('/').pop();
    calls.push(action);
    if (action === 'export-part' && slow) await new Promise((r) => setTimeout(r, slow));
    const a = answer[action];
    await route.fulfill(a ? { status: 422, json: { message: a } } : { json: action === 'list' ? { records: [], unreadable: [] } : { ok: true } }).catch(() => {});
  });
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('article.stem');
  const group = await openExport(page);
  await group.getByRole('radio', { name: 'Stems' }).click();
  const button = group.getByRole('button', { name: 'Export stems' });
  const run = async (until, act) => {
    calls = [];
    await button.click();
    await act?.();
    await page.waitForFunction((t) => document.querySelector('[data-testid="project-status"]')?.textContent?.includes(t), until, T);
    await button.waitFor({ state: 'visible' });
    return calls.filter((c) => c.startsWith('export'));
  };
  const count = (c, name) => c.filter((x) => x === name).length;
  answer = { 'export-room': 'Not enough disk space: this export can need 78 MB and 3 MB is free.' };
  let c = await run('Not enough disk space');
  check('desktop: no room is said before anything renders', c.length === 1, c.join(', '));
  answer = { 'export-part': 'The disk is full. Free some space, then export again.' };
  c = await run('The disk is full');
  check('desktop: a failed upload is taken away and never reaches the Save dialog', count(c, 'export-discard') === 1 && count(c, 'export') === 0, c.join(', '));
  answer = {}; slow = 300;
  c = await run('Export cancelled', async () => {
    await page.waitForRequest(/export-part/, T);
    await group.getByRole('button', { name: /^Cancel export/ }).click();
  });
  check('desktop: Cancel stops the upload, takes it away and opens no Save dialog', count(c, 'export-part') <= 2 && count(c, 'export-discard') === 1 && count(c, 'export') === 0, c.join(', '));
  slow = 0;
  let atDialog = null;
  await page.route('**/api/native/projects/export', async (route) => {
    // The browser's copy goes while PHP saves its own.
    for (let i = 0; i < 50 && Object.keys(atDialog = await onDisk(page)).length; i++) await page.waitForTimeout(100);
    await route.fallback();
  });
  c = await run('Exported');
  check('desktop: the browser’s copy is gone by the time PHP saves its own', atDialog && !Object.keys(atDialog).length, JSON.stringify(atDialog));
  check('desktop: and the next export goes through', count(c, 'export') === 1 && count(c, 'export-part') > 2, `${count(c, 'export-part')} pieces`);
  await context.close();
}

const guard = (name, f) => f().catch((e) => check(`${name}: ran to the end`, false, String(e.message).split('\n').slice(0, 3).join(' ')));
// Nothing here is timed, so four lanes at once: each renders in its own worker.
const SIZES = [['1440x900', 1440, 900], ['1280x720', 1280, 720], ['1024x768', 1024, 768], ['1024x768 tablet', 1024, 768, true], ['390x844', 390, 844, true], ['360x780', 360, 780, true], ['844x390', 844, 390, true]];
await Promise.all([
  guard('mix', mix), guard('arrangement', arrangement), guard('desktop', async () => { await scratch(); await desktopSaving(); }),
  (async () => { for (const [name, w, h, touch] of SIZES) await guard(name, () => layout(name, w, h, touch)); })(),
]);
await browser.close();
console.log(failures.length ? `\n${failures.length} failed, ${passed} passed: ${failures.join('; ')}` : `\nAll ${passed} stem export checks passed.`);
process.exit(failures.length ? 1 : 0);
