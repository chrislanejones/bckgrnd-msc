/**
 * The kick sidechain in the real app (Night 24, version 1.1), in Chromium.
 *
 * Drives the inspector's Side tab on a running build and checks that it starts bypassed,
 * with no project field and no meter reading; that the switch, each preset, the target, a
 * knob and Reset each reach the engine and the project, and are undoable edits; that both
 * meters read the engine only while it runs, and tell a cut kick from a kick that ducks;
 * that an auto mix keeps it across the deck handover; that Panic clears the readings and
 * not the setting; that a save, a reload, the recovery copy and a reopen keep it; and, at
 * six sizes, that nothing scrolls sideways or is cut, every control is 24 px with a mouse
 * and 44 px on touch, and using it moves neither Echo nor the Loop row.
 *
 * Usage: node tools/verify-ui-sidechain.mjs [base-url] [--shots <dir>]
 *        (default http://127.0.0.1:8090; screenshots are written only with --shots)
 */

import { build } from 'esbuild';
import { chromium } from 'playwright';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? resolve(args[shotsAt + 1]) : null;
const baseUrl = args.find((a, i) => !a.startsWith('--') && (shotsAt < 0 || i !== shotsAt + 1)) ?? 'http://127.0.0.1:8090';
if (shots) mkdirSync(shots, { recursive: true });
const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM && existsSync(process.env.PLAYWRIGHT_CHROMIUM) ? process.env.PLAYWRIGHT_CHROMIUM : undefined;

const failures = [];
let passed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (ok) passed += 1;
  else failures.push(name);
}

const bundled = await build({
  stdin: {
    contents: "export * from './frontend/lib/sidechain.ts'; export * from './frontend/lib/pump.ts'; export { readSnapshot } from './frontend/lib/snapshot.ts';",
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  write: false,
  logLevel: 'silent',
});
const lib = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
const library = JSON.parse(readFileSync(join(root, 'public/library/index.json'), 'utf8'));
const source = async (id) => JSON.parse(readFileSync(join(root, `public/library/${id}.json`), 'utf8')).track;
const preset = (id) => ({ enabled: true, ...lib.SIDECHAIN_PRESETS.find((p) => p.id === id).values });
const vectorOf = (d) => Array.from(lib.sidechainVector(d));

const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const T = { timeout: 15000 };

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

/** The rack's handles on one page. */
function rack(page) {
  const group = page.locator('.inspector-sidechain');
  return {
    group,
    tab: page.locator('.inspector-head').getByRole('button', { name: 'Sidechain', exact: true }),
    comp: page.locator('.inspector-head').getByRole('button', { name: 'Compressor', exact: true }),
    master: page.locator('.inspector-head').getByRole('button', { name: 'Master', exact: true }),
    legend: group.locator('.inspector-legend'),
    sw: group.getByRole('switch'),
    select: group.getByLabel('Sidechain preset'),
    reset: group.getByRole('button', { name: /^Reset sidechain/ }),
    advanced: group.locator('.comp-advanced-toggle'),
    gr: group.getByRole('meter', { name: 'Gain reduction' }),
    kick: group.getByRole('meter', { name: 'Kick trigger level' }),
    target: (name) => group.getByRole('radio', { name, exact: true }),
    slider: (name) => group.getByRole('slider', { name, exact: true }),
    project: () => page.evaluate(() => JSON.parse(JSON.stringify(window.__BCKGRND_PROJECT__()))),
    // Parameters are coalesced and posted on the next frame: wait for the match.
    sentIs: (d) => page.waitForFunction(
      (v) => JSON.stringify(window.__BCKGRND_SENT__().sidechain?.values ?? null) === JSON.stringify(v),
      vectorOf(d), T).then(() => true, () => false),
    /** Wait until a meter's spoken text matches. */
    reads: (name, pattern, timeout = 15000) => page.waitForFunction(
      ([n, p]) => new RegExp(p).test(document.querySelector(`.inspector-sidechain [role="meter"][aria-label="${n}"]`)?.getAttribute('aria-valuetext') ?? ''),
      [name, pattern], { timeout }).then(() => true, () => false),
    edits: () => page.evaluate(() => window.__BCKGRND_EDITS__().length),
    blur: () => page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined)),
  };
}

/**
 * Press an undo or redo key until the project shows the result: while playing, history
 * waits for the step before to land, so one press can be too early.
 */
async function pressUntil(page, key, test, arg) {
  const deadline = Date.now() + 10000;
  for (;;) {
    await page.keyboard.press(key);
    try {
      await page.waitForFunction(test, arg, { timeout: 700 });
      return;
    } catch (e) {
      if (Date.now() > deadline) throw e;
    }
  }
}

/** The deepest reduction and loudest kick shown over a while, in dB, from the readouts. */
const watch = (page, ms) => page.evaluate((time) => new Promise((done) => {
  const value = (n) => document.querySelector(`.inspector-sidechain [role="meter"][aria-label="${n}"] .comp-meter-value`)?.textContent ?? '';
  const number = (t) => Number(t.replace('−', '-').replace(' dB', ''));
  const out = { gr: 0, kick: -200, grNow: '', kickNow: '' };
  const end = performance.now() + time;
  const tick = () => {
    out.grNow = value('Gain reduction'); out.kickNow = value('Kick trigger level');
    const g = number(out.grNow), k = number(out.kickNow);
    if (Number.isFinite(g)) out.gr = Math.min(out.gr, g);
    if (Number.isFinite(k)) out.kick = Math.max(out.kick, k);
    if (performance.now() < end) requestAnimationFrame(tick); else done(out);
  };
  tick();
}), ms);

/** The dip row: its number, its words, and the curve's depth in each column of the canvas, 0 to 1. */
const dip = (page) => page.evaluate(() => {
  const row = document.querySelector('.pump');
  const c = row.querySelector('canvas');
  const d = c.width ? c.getContext('2d').getImageData(0, 0, c.width, c.height).data : [];
  const ink = getComputedStyle(c).color;
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  probe.fillStyle = ink; probe.fillRect(0, 0, 1, 1);
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
  const depth = Array.from({ length: d.length ? c.width : 0 }, (_, x) => {
    let n = 0;
    for (let y = 0; y < c.height; y += 1) { const i = 4 * (y * c.width + x); if (d[i + 3] > 200 && d[i] === r && d[i + 1] === g && d[i + 2] === b) n += 1; }
    return n / c.height;
  });
  return { text: row.querySelector('.comp-meter-value').textContent, label: row.getAttribute('aria-label'), depth };
});

/** The trace on its own: a known pump, whatever the readings' phase. */
function traceAlone() {
  const bar = 240 / 126, beat = bar / 4, part = 1664 / 48000 / 4;
  const run = (release, from, seconds, t = new lib.PumpTrace()) => {
    for (let at = from; at < from + seconds; at += 4 * part) {
      const db = Array.from({ length: 4 }, (_, i) => -12 * Math.exp(-(((at + i * part) % beat) / release)));
      t.push(db, 4 * part, Math.floor((at + 4 * part) / (beat / 4)) % 64, bar);
    }
    return t;
  };
  const t = run(0.25, 0.3, 8);
  const want = -12 * Math.exp(-beat / 0.25);
  check('trace: says how far down a known pump still is', Math.abs(t.stillDown - want) < 0.2, `${t.stillDown.toFixed(2)} for ${want.toFixed(2)} dB`);
  const at = (b) => t.cells.indexOf(Math.min(...t.cells.slice(b * 40, b * 40 + 40)), b * 40) - b * 40;
  check('trace: the kicks stand on the four beats', [0, 1, 2, 3].every((b) => at(b) <= 4), [0, 1, 2, 3].map(at).join(' '));
  const before = Array.from(t.cells);
  run(0.25, 8.3, 20, t);
  const moved = Math.max(...Array.from(t.cells, (v, i) => Math.min(...[-2, -1, 0, 1, 2].map((d) => Math.abs(v - before[(i + d + 160) % 160])))));
  check('trace: ten bars on it has not drifted', moved < 1, `${moved.toFixed(2)} dB at most`);
  for (let i = 0; i < 130; i += 1) t.push([0, 0, 0, 0], 4 * part, -1, bar);
  check('trace: no kick for two bars is no number, and a flat line', t.stillDown === null && t.cells.every((v) => v === 0));
}

async function desktop() {
  const { page, errors } = await open(1440, 900);
  const c = rack(page);
  check('the inspector has a Side tab beside Comp', isDeepStrictEqual(
    (await page.locator('.inspector-head .segmented-block').first().getByRole('button').allTextContents()).map((s) => s.trim()).slice(0, 3), ['Master', 'Comp', 'Side']));
  check('a fresh project has no sidechain field, and none was sent', (await c.project()).sidechain === undefined
    && await page.evaluate(() => window.__BCKGRND_SENT__().sidechain === undefined));

  await c.tab.click();
  check('the tab shows the sidechain, bypassed, keyed by the kick', (await c.sw.getAttribute('aria-checked')) === 'false'
    && /Kick sidechain\s*,?\s*bypassed/.test(await c.legend.textContent()) && /Trigger\s*Kick/.test(await c.group.textContent()));
  check('while bypassed the knobs are disabled, and say why', (await c.slider('Amount').isDisabled())
    && /bypassed/i.test(await c.slider('Amount').evaluate((el) => (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent ?? '').join(' '))));
  const ducks = c.group.getByRole('radiogroup', { name: 'Ducks' });
  check('and so is what it ducks', await ducks.getByRole('radio', { name: 'Bass' }).isDisabled()
    && /bypassed/i.test(await ducks.evaluate((el) => document.getElementById(el.getAttribute('aria-describedby'))?.textContent ?? '')));
  check('Reset has nothing to reset', await c.reset.isDisabled());

  await page.getByRole('button', { name: 'Play the track' }).click();
  await page.waitForFunction(() => document.querySelector('.app')?.dataset.playing === 'yes', null, T);
  await page.waitForTimeout(800);
  const idle = await watch(page, 300);
  check('playing and bypassed: both meters show a dash', idle.grNow === '—' && idle.kickNow === '—', `${idle.kickNow} / ${idle.grNow}`);
  const noDip = await dip(page);
  check('and the dip is empty, with no number', noDip.text === '—' && /no reading$/.test(noDip.label) && noDip.depth.every((v) => v === 0));

  // A real key press: a browser sends no change for the option that is already selected.
  await c.select.focus();
  await page.keyboard.press('k');
  await page.waitForTimeout(200);
  check('bypassed: picking the preset it already matches turns it on', (await c.sw.getAttribute('aria-checked')) === 'true'
    && isDeepStrictEqual((await c.project()).sidechain, preset('kick-space')));
  await c.blur();
  await pressUntil(page, 'Control+z', () => window.__BCKGRND_PROJECT__().sidechain === undefined);

  // On: one edit, the default setting (which is Kick Space).
  await c.sw.click();
  let p = await c.project();
  check('the switch turns it on at the default, which is Kick Space', isDeepStrictEqual(p.sidechain, preset('kick-space'))
    && (await c.select.inputValue()) === 'kick-space' && (await c.sw.getAttribute('aria-checked')) === 'true');
  check('the engine was sent the same setting', await c.sentIs(p.sidechain));
  await c.blur();
  await pressUntil(page, 'Control+z', () => window.__BCKGRND_PROJECT__().sidechain === undefined);
  check('one undo turns it back off, with no field', (await c.sw.getAttribute('aria-checked')) === 'false');
  await pressUntil(page, 'Control+Shift+z', () => window.__BCKGRND_PROJECT__().sidechain?.enabled === true);
  check('on and playing: both meters read the engine', (await c.reads('Gain reduction', 'dB of gain reduction$')) && (await c.reads('Kick trigger level', 'dB$')));

  // Presets: exact, one edit each, and never past their amount on the meter.
  for (const id of ['subtle-space', 'tight-bass', 'deep-pump', 'kick-space', 'deep-pump']) {
    if ((await c.select.inputValue()) === id) continue;
    await c.select.selectOption(id);
    const now = (await c.project()).sidechain;
    check(`preset ${id}: the project and the engine hold it exactly`, isDeepStrictEqual(now, preset(id)) && await c.sentIs(now));
  }
  await page.waitForTimeout(300);
  const pump = await watch(page, 2000);
  check('Deep Pump: the kick is heard, and the reduction is real and within 12 dB', pump.kick > -20 && pump.gr <= -6 && pump.gr >= -12.05, `kick ${pump.kick} dB, ${pump.gr} dB`);
  // The engine's own curve, rendered offline, says what the number should be.
  await page.waitForTimeout(2500);
  const shown = await dip(page);
  const down = Number(shown.text.replace('−', '-').replace(' dB', ''));
  check('the dip: four pumps over the bar, 12 dB deep', shown.depth.some((v) => v > 0.9)
    && [0, 1, 2, 3].every((b) => Math.max(...shown.depth.slice(Math.floor((b * shown.depth.length) / 4), Math.floor(((b + 1) * shown.depth.length) / 4))) > 0.8));
  check('the dip: still about 3 dB down at the next kick on Warehouse, and it says so', Math.abs(down + 2.9) < 0.5 && /still \d+\.\d dB down when the next kick lands$/.test(shown.label), `${shown.text}; ${shown.label}`);
  if (shots) await page.screenshot({ path: join(shots, 'sidechain-dip.png') });
  await c.blur();
  await pressUntil(page, 'Control+z', () => window.__BCKGRND_PROJECT__().sidechain?.amountDb === 6);
  check('one undo returns the whole setting before the preset, and the engine follows', isDeepStrictEqual((await c.project()).sidechain, preset('kick-space'))
    && await c.sentIs(preset('kick-space')));
  await pressUntil(page, 'Control+Shift+z', () => window.__BCKGRND_PROJECT__().sidechain?.amountDb === 12);
  check('redo brings it back', isDeepStrictEqual((await c.project()).sidechain, preset('deep-pump')));

  // A cut kick: the stage runs, hears nothing and ducks nothing. That is not the bypass dash.
  await page.getByRole('button', { name: 'Cut Kick', exact: true }).first().click();
  await page.waitForTimeout(1500);
  const silent = await watch(page, 900);
  check('kick cut: no trigger and no reduction, but not bypassed', silent.gr === 0 && silent.grNow === '0.0 dB' && silent.kickNow === 'quiet', `${silent.kickNow} / ${silent.grNow}`);
  await page.waitForTimeout(3000);
  const flat = await dip(page);
  check('kick cut: the dip is flat, with no number', flat.text === '—' && flat.depth.every((v) => v === 0) && /no dips yet$/.test(flat.label), `${flat.text}; ${flat.label}`);
  await page.getByRole('button', { name: 'Bring in Kick', exact: true }).first().click();
  await page.waitForTimeout(700);
  check('kick back: it ducks again', (await watch(page, 1500)).gr < -3);

  // Panic stops the sound and keeps the setting.
  await page.getByRole('button', { name: /^Panic/ }).first().click();
  // The gain releases at its own 250 ms rather than jumping, so give it time to reach 0.0.
  await page.waitForTimeout(2000);
  const panicked = await watch(page, 300);
  check('Panic: nothing left on the meters, and the setting is kept', ['0.0 dB', '—'].includes(panicked.grNow) && ['quiet', '—'].includes(panicked.kickNow)
    && isDeepStrictEqual((await c.project()).sidechain, preset('deep-pump')), `${panicked.kickNow} / ${panicked.grNow}`);
  const play = page.getByRole('button', { name: 'Play the track', exact: true });
  if (await play.count()) await play.click();
  await page.waitForTimeout(1000);
  check('playing again: it ducks as before', (await watch(page, 1500)).gr <= -6);

  // The target, a radio pair worked from the keyboard.
  await c.target('Music').focus();
  await page.keyboard.press('ArrowLeft');
  p = await c.project();
  check('the target moves to Bass from the keyboard, and the menu says Custom', p.sidechain.target === 'bass' && (await c.target('Bass').getAttribute('aria-checked')) === 'true'
    && (await c.select.inputValue()) === 'current' && /Custom/.test(await c.legend.textContent()) && await c.sentIs(p.sidechain));
  await c.blur();
  await pressUntil(page, 'Control+z', () => window.__BCKGRND_PROJECT__().sidechain?.target === 'music');
  check('the target is one undoable edit', isDeepStrictEqual((await c.project()).sidechain, preset('deep-pump')));

  // Knobs from the keyboard, and one knob's own reset.
  await c.slider('Amount').focus();
  await page.keyboard.press('ArrowDown');
  p = await c.project();
  check('Amount moves by half a dB from the keyboard', p.sidechain.amountDb === 11.5 && await c.sentIs(p.sidechain), String(p.sidechain.amountDb));
  await c.group.getByRole('button', { name: /^Reset Amount/i }).click();
  check("Amount's own reset goes to the default 6 dB", (await c.project()).sidechain.amountDb === 6);

  // Advanced: folded, its values on the toggle; each control is wired.
  check('Advanced starts folded with its values', (await c.advanced.getAttribute('aria-expanded')) === 'false' && /30\.0 dB.*4\.0.*6\.0 dB.*20 Hz/.test(await c.advanced.textContent()), await c.advanced.textContent());
  await c.advanced.click();
  for (const [name, key] of [['Attack', 'attackMs'], ['Release', 'releaseMs'], ['Mix', 'mix'], ['Threshold', 'thresholdDb'], ['Ratio', 'ratio'], ['Knee', 'kneeDb'], ['Key filter', 'keyHpfHz']]) {
    const was = (await c.project()).sidechain[key];
    await c.slider(name).focus();
    await page.keyboard.press(key === 'mix' ? 'ArrowDown' : 'ArrowUp');
    const now = (await c.project()).sidechain;
    check(`${name}: a key press changes the project and the engine`, now[key] !== was && await c.sentIs(now), `${was} → ${now[key]}`);
  }

  // Both decks: a mix to the next track keeps the setting and the meters go on reading.
  await c.select.selectOption('deep-pump');
  const mix = page.locator('button.mix-action', { hasText: 'Auto mix' });
  const first = (await c.project()).trackId;
  await mix.click();
  await page.locator('button.mix-action', { hasText: 'Mixing' }).waitFor(T);
  const during = await watch(page, 1500);
  await page.waitForFunction((id) => window.__BCKGRND_PROJECT__().trackId !== id, first, { timeout: 60000 });
  await page.locator('button.mix-action', { hasText: 'Auto mix' }).waitFor({ timeout: 60000 });
  if (!(await c.group.isVisible())) await c.tab.click();
  await page.waitForTimeout(500);
  const after = await watch(page, 2000);
  check('auto mix: the setting is kept on the other deck and still ducks', isDeepStrictEqual((await c.project()).sidechain, preset('deep-pump'))
    && during.grNow !== '—' && after.gr <= -3 && after.gr >= -12.05, `${first} → ${(await c.project()).trackId}: ${during.gr} dB in the mix, ${after.gr} dB after`);

  // Bypass keeps the values and goes back to a dash; Reset removes the field; undoable.
  await c.sw.click();
  p = await c.project();
  check('bypass keeps the values in the project', isDeepStrictEqual(p.sidechain, { ...preset('deep-pump'), enabled: false }));
  check('bypassed: both meters go back to no reading', (await c.reads('Gain reduction', '^no reading$')) && (await c.reads('Kick trigger level', '^no reading$')));
  await c.reset.click();
  check('Reset returns to the default, bypassed, with no field', (await c.project()).sidechain === undefined);
  await c.blur();
  await pressUntil(page, 'Control+z', () => window.__BCKGRND_PROJECT__().sidechain?.amountDb === 12);
  check('Reset is undoable', true);

  // Independent of the compressor.
  await c.comp.click();
  await page.locator('.inspector-comp').getByRole('switch').click();
  p = await c.project();
  check('the compressor and the sidechain are separate settings', p.dynamics?.enabled === true && p.sidechain?.enabled === false);
  await c.tab.click();
  await c.select.selectOption('tight-bass');
  check('Tight Bass over the compressor leaves the compressor alone', isDeepStrictEqual((await c.project()).dynamics, p.dynamics));

  // ---- Save, reload, reopen ---------------------------------------------------------------
  await page.getByRole('button', { name: 'Stop the track', exact: true }).click();
  await page.getByRole('button', { name: 'Play the track', exact: true }).waitFor(T);
  await page.waitForTimeout(600);
  const stopped = await watch(page, 200);
  check('stopped: no reduction is left on the meter', ['0.0 dB', '—'].includes(stopped.grNow), stopped.grNow);
  const still = await dip(page);
  check('stopped: the dip is empty', still.text === '—' && still.depth.every((v) => v === 0));
  const temp = mkdtempSync(join(tmpdir(), 'bckgrnd-sidechain-'));
  const projects = page.getByRole('button', { name: /^Projects ·/ });
  const status = (start) => page.waitForFunction((s) => document.querySelector('[data-testid="project-status"]')?.textContent?.startsWith(s), start, T);
  const close = () => page.getByRole('button', { name: 'Close projects', exact: true }).click();
  await projects.click();
  await page.getByLabel('Project name', { exact: true }).fill('Ducked bass');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await status('Saved ');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download project file', exact: true }).click();
  const d = await downloaded;
  const path = join(temp, 'ducked.bckgrnd.json');
  await d.saveAs(path);
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  check('save: version 7 with the sidechain, in the contract order', saved.project.version === 7 && isDeepStrictEqual(saved.project.sidechain, preset('tight-bass'))
    && isDeepStrictEqual(Object.keys(saved.project.sidechain), lib.SIDECHAIN_VECTOR));
  check('save: the file reads back canonically', isDeepStrictEqual((await lib.readSnapshot(saved, library.tracks, source)).project, saved.project));
  await close();
  await page.reload();
  await page.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.(), null, T);
  check('a reload starts with the sidechain off', (await c.project()).sidechain === undefined);
  await projects.click();
  await page.locator('li', { hasText: 'Ducked bass' }).getByRole('button', { name: 'Open', exact: true }).click();
  await status('Opened ');
  await close();
  await c.tab.click();
  check('reopen: the project, the engine and the rack have it', isDeepStrictEqual((await c.project()).sidechain, preset('tight-bass'))
    && await c.sentIs(preset('tight-bass')) && (await c.select.inputValue()) === 'tight-bass');
  await c.select.selectOption('subtle-space');
  await page.waitForTimeout(3500);
  await page.reload();
  await page.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.(), null, T);
  await projects.click();
  const recover = page.getByRole('button', { name: /Recover/i }).first();
  const offered = await recover.waitFor({ timeout: 5000 }).then(() => true, () => false);
  if (offered) await recover.click();
  const recovered = offered && await page.waitForFunction(() => window.__BCKGRND_PROJECT__().sidechain?.amountDb === 3, null, T).then(() => true, () => false);
  check('unsaved work: the recovery copy carries the change', recovered && isDeepStrictEqual((await c.project()).sidechain, preset('subtle-space')));
  check('no page errors on desktop', errors.length === 0, errors.join(' | '));
  await page.context().close();
}

async function size(w, h, touch) {
  const tag = `${w}x${h}`;
  const { page: pg, errors: errs, context } = await open(w, h, touch ? { hasTouch: true, isMobile: true } : { deviceScaleFactor: shots ? 2 : 1 });
  const r = rack(pg);
  if (!(await pg.locator('.inspector').isVisible())) {
    const show = pg.getByRole('button', { name: 'Show the inspector' });
    if (await show.count()) await show.first().click();
    await pg.waitForTimeout(300);
  }
  await r.master.click();
  // Echo in the rack, and the Loop row on the deck, each against its own container.
  const where = () => pg.evaluate(() => {
    const rel = (el, to) => {
      if (!el || !to) return null;
      const b = el.getBoundingClientRect();
      const t = to.getBoundingClientRect();
      return [b.left - t.left, b.top - t.top, b.width, b.height].map(Math.round).join(',');
    };
    const groups = [...document.querySelectorAll('.inspector .inspector-group')];
    const echo = groups.find((g) => /^Echo/.test(g.querySelector('.inspector-legend')?.textContent ?? ''));
    const loops = [...document.querySelectorAll('button')].filter((b) => /^Loop \d+ bars?$/.test(b.getAttribute('aria-label') ?? b.textContent?.trim() ?? ''));
    const deck = loops[0]?.closest('.deck-panel') ?? loops[0]?.parentElement ?? null;
    return { echo: rel(echo, groups[0]), loop: loops.map((l) => rel(l, deck)).join('|') };
  });
  const before = await where();
  await r.tab.click();
  await r.group.waitFor(T);
  await r.sw.click();
  if (!touch) {
    const fit = await pg.evaluate(() => ({ client: document.querySelector('.inspector').clientHeight, scroll: document.querySelector('.inspector').scrollHeight }));
    check(`${tag}: the Side tab fits without scrolling`, fit.scroll <= fit.client, `${fit.scroll}px of content in ${fit.client}px`);
  }
  if (shots) await pg.screenshot({ path: join(shots, `sidechain-${tag}.png`) });
  await r.advanced.click();
  await pg.waitForTimeout(200);
  const loopWhileOpen = (await where()).loop;
  await r.master.click();
  const after = await where();
  check(`${tag}: the sidechain moves neither Echo nor the Loop row`, before.echo !== null && isDeepStrictEqual(before, after) && loopWhileOpen === before.loop,
    `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  await r.tab.click();
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`${tag}: no horizontal scroll`, wide <= w, `${wide}px`);
  const cutTabs = await pg.evaluate(() => [...document.querySelectorAll('.inspector-head button, .inspector-sidechain .segment')]
    .filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent));
  check(`${tag}: no tab or pill cuts its word`, cutTabs.length === 0, cutTabs.join(', '));
  const min = touch ? 44 : 24;
  // The group's own controls by their box; the knobs' value and Reset by where a tap or
  // click lands (they take the size as a hit area, Night 9B).
  const small = await pg.evaluate((m) => {
    const out = [];
    const own = '.inspector-head button, .comp-head button, .comp-head select, .comp-advanced-toggle, .inspector-sidechain .segment';
    for (const el of document.querySelectorAll(own)) {
      if (!el.getClientRects().length || el.closest('[hidden]')) continue;
      const b = el.getBoundingClientRect();
      if (b.width < m - 0.5 || b.height < m - 0.5) out.push(`${el.className || el.tagName} ${Math.round(b.width)}x${Math.round(b.height)}`);
    }
    const r = m / 2 - 1;
    for (const el of document.querySelectorAll('.inspector-sidechain .knob-value, .inspector-sidechain .knob-reset')) {
      if (!el.getClientRects().length || el.closest('[hidden]')) continue;
      el.scrollIntoView({ block: 'center' });
      const b = el.getBoundingClientRect();
      const x = b.left + b.width / 2;
      const y = b.top + b.height / 2;
      const lands = [[-r, 0], [r, 0], [0, -r], [0, r]].every(([dx, dy]) => el.contains(document.elementFromPoint(x + dx, y + dy)));
      if (!lands) out.push(`${el.className.split(' ')[0]} hit area under ${m}px`);
    }
    return out;
  }, min);
  check(`${tag}: every sidechain control is at least ${min}px`, small.length === 0, [...new Set(small)].join(', '));
  const outside = await pg.evaluate(() => {
    const box = document.querySelector('.inspector-sidechain').getBoundingClientRect();
    return [...document.querySelectorAll('.inspector-sidechain .knob, .inspector-sidechain .comp-head, .inspector-sidechain .comp-meter, .pump, .pump *, .inspector-sidechain .sidechain-route')]
      .filter((el) => el.getClientRects().length)
      .filter((el) => { const b = el.getBoundingClientRect(); return b.left < box.left - 1 || b.right > box.right + 1; })
      .map((el) => el.className);
  });
  check(`${tag}: the open group stays inside the rack, with eight knobs`, outside.length === 0 && (await r.group.locator('.knob').count()) === 8, outside.join(', '));
  check(`${tag}: no page errors`, errs.length === 0, errs.join(' | '));
  await context.close();
}

try {
  traceAlone();
  await desktop();
  for (const [w, h, touch] of [[1440, 900], [1280, 720], [1024, 768], [390, 844, true], [360, 780, true], [844, 390, true]]) await size(w, h, Boolean(touch));
} catch (e) {
  check('the run completed', false, e.stack ?? String(e));
} finally {
  await browser.close();
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
