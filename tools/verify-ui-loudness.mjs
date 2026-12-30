/**
 * Loudness in the real app (Night 25, version 1.1), in Chromium.
 *
 * The live reading in the Comp tab: no reading before playback, a real one while playing,
 * Stop keeps the integrated
 * reading and Reset clears it. The export's Loudness choice:
 * as mixed by default, a normalized current mix and arrangement whose files measure what
 * the notice says (with the same engine meter, read here from the downloaded bytes), and
 * no change to the project. Layout at six sizes: nothing scrolls sideways or is cut, and
 * targets are 24 px with a mouse and 44 px on touch.
 *
 * Usage: node tools/verify-ui-loudness.mjs [base-url] [--shots <dir>]
 */

import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadRenderSet } from './render-set.mjs';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? resolve(args[shotsAt + 1]) : null;
const baseUrl = args.find((a, i) => !a.startsWith('--') && (shotsAt < 0 || i !== shotsAt + 1)) ?? 'http://127.0.0.1:8090';
if (shots) mkdirSync(shots, { recursive: true });
const executablePath = process.env.PLAYWRIGHT_CHROMIUM && existsSync(process.env.PLAYWRIGHT_CHROMIUM) ? process.env.PLAYWRIGHT_CHROMIUM : undefined;
const { R, wasm } = await loadRenderSet(resolve(import.meta.dirname, '..'));

const failures = [];
let passed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (ok) passed += 1;
  else failures.push(name);
}

const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const T = { timeout: 60000 };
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
const comp = (page) => page.locator('.inspector-head').getByRole('button', { name: 'Compressor', exact: true });
const read = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-loudness]')]
  .map((el) => [el.dataset.loudness, el.textContent === '—' ? null : Number(el.textContent.replace('−', '-'))])));

/** What a downloaded WAV measures, on the engine's meter. */
function measure(path) {
  const wav = readFileSync(path);
  const pcm = new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.byteLength));
  const engine = new wasm.Engine(wav.readUInt32LE(24));
  const meter = engine.loudness_meter();
  const left = Float32Array.from({ length: pcm.length / 2 }, (_, i) => pcm[i * 2] / 32768);
  const right = Float32Array.from({ length: pcm.length / 2 }, (_, i) => pcm[i * 2 + 1] / 32768);
  meter.process(left, right);
  const out = R.readMeter(meter);
  meter.free(); engine.free();
  return { ...out, frames: left.length };
}

async function live() {
  const { page, errors, context } = await open(1440, 900);
  await comp(page).click();
  check('live: no reading before anything plays', Object.values(await read(page)).every((v) => v === null), JSON.stringify(await read(page)));
  await page.getByRole('button', { name: 'Play the track' }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-loudness]')].every((el) => el.textContent !== '—'), null, T);
  await page.waitForTimeout(3000);
  const a = await read(page);
  check('live: all four read the music', a.integrated < -8 && a.integrated > -35 && a.shortTerm > -35 && a.truePeak <= 0 && a.truePeak > -20, JSON.stringify(a));

  const restart = page.waitForFunction(() => document.querySelector('[data-loudness="integrated"]')?.textContent === '—', null, { timeout: 5000, polling: 'raf' }).then(() => true, () => false);
  await page.getByRole('button', { name: 'Cue to the start' }).click();
  check('live: Cue while playing starts the reading again', await restart);
  await page.waitForFunction(() => document.querySelector('[data-loudness="integrated"]')?.textContent !== '—', null, T);

  const reset = page.getByRole('button', { name: 'Reset loudness reading' });
  await page.getByRole('button', { name: 'Stop the track', exact: true }).click();
  // The echo and room ring on, then the 3 s window has to empty.
  await page.waitForFunction(() => ['momentary', 'shortTerm'].every((k) => document.querySelector(`[data-loudness="${k}"]`)?.textContent === '—'), null, T).catch(() => {});
  const stopped = await read(page);
  check('live: stopped, the moving windows empty and the integrated reading stays', stopped.momentary === null && stopped.shortTerm === null && stopped.integrated !== null, JSON.stringify(stopped));
  await reset.click();
  await page.waitForTimeout(400);
  const cleared = await read(page);
  check('live: Reset clears integrated and true peak', cleared.integrated === null && cleared.truePeak === null, JSON.stringify(cleared));
  await page.getByRole('button', { name: 'Play the track' }).click();
  await page.waitForFunction(() => document.querySelector('[data-loudness="integrated"]').textContent !== '—', null, T);
  check('live: playing again reads again', (await read(page)).integrated !== null);
  // An auto mix: after the handover it is the new track's loudness, started again.
  const first = await page.evaluate(() => window.__BCKGRND_PROJECT__().trackId);
  await page.locator('button.mix-action', { hasText: 'Auto mix' }).click();
  await page.locator('button.mix-action', { hasText: 'Mixing' }).waitFor(T);
  const restarted = await page.waitForFunction(() => document.querySelector('[data-loudness="integrated"]')?.textContent === '—', null, { ...T, polling: 'raf' }).then(() => true, () => false);
  await page.waitForFunction((id) => window.__BCKGRND_PROJECT__().trackId !== id, first, T);
  await page.waitForFunction(() => (document.querySelector('[data-loudness="integrated"]')?.textContent ?? '—') !== '—', null, T);
  check('live: an auto mix hands over to a fresh reading of the new track', restarted, JSON.stringify(await read(page)));
  check('live: reading loudness is not an edit', await page.evaluate(() => window.__BCKGRND_EDITS__().length === 0));
  if (shots) await page.screenshot({ path: join(shots, 'comp-1440.png') });
  check('live: no page errors', errors.length === 0, errors.join('; '));
  await context.close();
}

async function exportMix() {
  const { page, errors, context } = await open(1440, 900);
  await page.getByRole('button', { name: /^Projects ·/ }).click();
  const group = page.locator('dialog.project-dialog').getByRole('group', { name: 'Export' });
  await group.waitFor(T);
  const select = group.getByLabel('Loudness');
  check('export: as mixed is the default', (await select.inputValue()) === '' && (await group.getByTestId('export-loudness-note').count()) === 0);
  const before = await page.evaluate(() => JSON.stringify(window.__BCKGRND_PROJECT__()));
  const go = async (target) => {
    await select.selectOption(target);
    const download = page.waitForEvent('download', T);
    await group.getByRole('button', { name: 'Export WAV' }).click();
    const file = measure(await (await download).path());
    await page.waitForFunction(() => /Exported .*LUFS/.test(document.querySelector('[data-testid="project-status"]')?.textContent ?? ''), null, T);
    return { ...file, notice: await page.getByTestId('project-status').textContent() };
  };
  const says = (r) => r.notice.includes(`${R.lufsText(r.integratedLufs)}, ${R.peakText(r.truePeakDbtp)}`);
  const plain = await go('');
  check('export: the notice says what the file measures', says(plain), plain.notice);
  const broadcast = await go('broadcast');
  check('export: Broadcast writes a −23 LUFS file of the same length', Math.abs(broadcast.integratedLufs + 23) <= 0.1 && broadcast.frames === plain.frames && says(broadcast), broadcast.notice);
  if (shots) await page.screenshot({ path: join(shots, 'export-1440.png') });
  const streaming = await go('streaming');
  const reached = Math.abs(streaming.integratedLufs + 14) <= 0.1;
  check('export: Streaming reaches −14 or says the ceiling held it', streaming.truePeakDbtp <= -0.99 && says(streaming) && reached !== /Held at/.test(streaming.notice), streaming.notice);
  check('export: the project is unchanged', before === await page.evaluate(() => JSON.stringify(window.__BCKGRND_PROJECT__())));
  check('export: no page errors', errors.length === 0, errors.join('; '));
  await context.close();
}

async function layout(name, width, height, touch) {
  const { page, errors, context } = await open(width, height, touch ? { hasTouch: true, isMobile: true } : {});
  if (!(await page.locator('.inspector').isVisible())) {
    await page.getByRole('button', { name: 'Show the inspector' }).first().click();
    await page.waitForTimeout(300);
  }
  await comp(page).click();
  const box = page.locator('.inspector-loudness');
  await box.scrollIntoViewIfNeeded();
  // The widest reading each can show.
  await page.evaluate(() => document.querySelectorAll('[data-loudness]').forEach((el) => { el.textContent = '−28.8'; }));
  const m = await page.evaluate(() => {
    const root = document.querySelector('.inspector-loudness');
    const b = document.querySelector('.inspector-loudness button').getBoundingClientRect();
    const scroller = root.closest('.inspector');
    return {
      fits: scroller.scrollHeight <= scroller.clientHeight,
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      cut: [...root.querySelectorAll('dt, dd, legend')].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline').map((el) => el.textContent),
      inside: root.getBoundingClientRect().right <= innerWidth + 0.5
        && [...root.querySelectorAll('dd')].every((el) => el.getBoundingClientRect().right <= el.parentElement.getBoundingClientRect().right + 0.5), button: Math.min(b.width, b.height),
      scroll: `${scroller.scrollHeight}/${scroller.clientHeight}`,
    };
  });
  check(`${name}: fits across, nothing cut`, !m.sideways && m.cut.length === 0 && m.inside, `${m.cut.join(',')} inspector ${m.scroll}`);
  if (!touch) check(`${name}: the Comp tab fits without scrolling`, m.fits, m.scroll);
  check(`${name}: Reset is ${touch ? 44 : 24} px`, m.button >= (touch ? 44 : 24) - 0.5, `${m.button}`);
  if (shots) await page.screenshot({ path: join(shots, `comp-${name}.png`) });
  if (touch) await page.reload().then(() => page.waitForSelector('article.stem'));
  await page.getByRole('button', { name: /^Projects ·/ }).first().click();
  const menu = await page.locator('dialog.project-dialog').getByLabel('Loudness').boundingBox();
  check(`${name}: the export's Loudness menu is ${touch ? 44 : 24} px and inside the window`, menu.height >= (touch ? 44 : 24) - 0.5 && menu.x >= 0 && menu.x + menu.width <= width, `${menu.width} x ${menu.height}`);
  check(`${name}: no page errors`, errors.length === 0, errors.join('; '));
  await context.close();
}

const guard = (name, f) => f().catch((e) => check(`${name}: ran to the end`, false, String(e.message).split('\n')[0]));
// Two pages at once: the export page renders in its own worker and isn't timed.
await Promise.all([guard('live', live), guard('export', exportMix)]);
for (const [name, w, h, touch] of [['1440x900', 1440, 900], ['1280x720', 1280, 720], ['1024x768', 1024, 768], ['390x844', 390, 844, true], ['360x780', 360, 780, true], ['844x390', 844, 390, true]]) {
  await guard(name, () => layout(name, w, h, touch));
}
await browser.close();
console.log(failures.length ? `\n${failures.length} failed, ${passed} passed: ${failures.join('; ')}` : `\nAll ${passed} loudness checks passed.`);
process.exit(failures.length ? 1 : 0);
