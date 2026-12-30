/**
 * The parameter matrices and the deck's held pads in the real app (Night 29), in Chromium.
 *
 * Both matrices (Side: Amount by Release; Comp: Threshold by Ratio), the same way: opening
 * one changes nothing, on or off the grid; bypassed, no cell can be picked or turns the
 * stage on; a pick sets both values and only those, reaches the project and the engine, and
 * is one step to undo and redo; knobs, presets, Reset, undo and a reopened project move the
 * lit cell; between cells it says Custom; the arrows move the focus without changing the
 * sound, Enter picks, Space stays play/stop. Then: a pick while an arrangement's sweeps
 * play, an auto mix to the other deck, a pick by touch, and, at six sizes, the fit and the
 * target sizes. On the deck: every held pad lets go on a touch cancel, window blur and
 * Panic, a latched loop outlives Echo, and no pad changes size when held.
 *
 * Usage: node tools/verify-ui-matrix.mjs [base-url]   (default http://127.0.0.1:8090)
 */

import { build } from 'esbuild';
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const baseUrl = process.argv[2] ?? 'http://127.0.0.1:8090';
const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM && existsSync(process.env.PLAYWRIGHT_CHROMIUM) ? process.env.PLAYWRIGHT_CHROMIUM : undefined;
const T = { timeout: 15000 };

const failures = [];
let passed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (ok) passed += 1;
  else failures.push(name);
}

const bundled = await build({
  stdin: { contents: "export * from './frontend/lib/sidechain.ts'; export * from './frontend/lib/dynamics.ts';", resolveDir: root, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'silent',
});
const lib = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

const SIDE = {
  field: 'sidechain', tab: 'Sidechain', stage: 'sidechain', grid: 'Amount by release', rowKey: 'amountDb', columnKey: 'releaseMs', rowKnob: 'Amount',
  rows: [2, 4, 6, 12], columns: [60, 120, 180, 250], rowName: (v) => `amount ${v.toFixed(1)} decibels`, columnName: (v) => `release ${v} milliseconds`,
  rest: ['Attack', 'Mix'], vector: lib.sidechainVector, defaults: lib.SIDECHAIN_DEFAULT,
  on: ['deep-pump', 12, 250], off: 'subtle-space',
};
const COMP = {
  field: 'dynamics', tab: 'Compressor', stage: 'compressor', grid: 'Threshold by ratio', rowKey: 'thresholdDb', columnKey: 'ratio', rowKnob: 'Threshold',
  rows: [-6, -12, -18, -24], columns: [1.5, 2, 4, 8], rowName: (v) => `threshold ${v.toFixed(1)} decibels`, columnName: (v) => `ratio ${v.toFixed(1)} to 1`,
  rest: ['Attack', 'Release'], vector: lib.dynamicsVector, defaults: lib.DYNAMICS_DEFAULT,
  on: ['parallel', -24, 4], off: 'punch',
};

const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
async function open(width, height, extra = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...extra });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => void d.accept());
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('article.stem');
  return { page, errors, context };
}

function rack(page, m) {
  const group = page.locator('.inspector-comp');
  const grid = group.getByRole('grid', { name: m.grid, exact: true });
  const setting = () => page.evaluate((f) => JSON.parse(JSON.stringify(window.__BCKGRND_PROJECT__()[f] ?? null)), m.field);
  return {
    group, grid, setting,
    tab: page.locator('.inspector-head').getByRole('button', { name: m.tab, exact: true }),
    sw: group.getByRole('switch'),
    select: group.getByRole('combobox'),
    reset: group.getByRole('button', { name: new RegExp(`^Reset ${m.stage}`) }),
    view: (name) => group.getByRole('radio', { name, exact: true }),
    knob: (name) => group.getByRole('slider', { name, exact: true }),
    cell: (r, c) => grid.getByRole('gridcell', { name: `${m.rowName(r)}, ${m.columnName(c)}`, exact: true }),
    lit: () => grid.locator('[aria-selected="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))),
    corner: () => grid.locator('.matrix-corner').textContent(),
    heads: () => grid.locator('.matrix-head[data-on="yes"]').allTextContents(),
    readout: () => group.locator('.matrix-readout').textContent(),
    at: (r, c) => `${m.rowName(r)}, ${m.columnName(c)}`,
    sentIs: (d) => page.waitForFunction(([f, v]) => JSON.stringify(window.__BCKGRND_SENT__()[f]?.values ?? null) === JSON.stringify(v),
      [m.field, Array.from(m.vector(d))], { timeout: 4000 }).then(() => true, () => false),
    pairIs: (r, c) => page.waitForFunction(([f, rk, ck, rv, cv]) => { const d = window.__BCKGRND_PROJECT__()[f]; return d?.[rk] === rv && d?.[ck] === cv; },
      [m.field, m.rowKey, m.columnKey, r, c], { timeout: 5000 }).then(() => true, () => false),
  };
}
const blur = (page) => page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
/** One key press only: history lands on the next frames, so give it those first. */
async function press(page, key) { await page.waitForTimeout(120); await blur(page); await page.keyboard.press(key); await page.waitForTimeout(120); }
const playing = (page) => page.evaluate(() => document.querySelector('.app')?.dataset.playing === 'yes');

async function matrix(m) {
  const { page, errors, context } = await open(1440, 900);
  const c = rack(page, m);
  const tag = m.tab;
  await c.tab.click();
  check(`${tag}: opens on knobs, with Matrix beside them`, (await c.view('Knobs').getAttribute('aria-checked')) === 'true' && (await c.grid.count()) === 0);

  // Bypassed: shown, but nothing to pick, and no project field appears.
  await c.view('Matrix').click();
  const cells = c.grid.getByRole('gridcell');
  check(`${tag}: a 4 by 4 grid with named rows and columns`, (await cells.count()) === 16 && (await c.grid.getByRole('columnheader').count()) === 4 && (await c.grid.getByRole('rowheader').count()) === 4);
  for (const el of await cells.elementHandles()) await el.dispatchEvent('click');
  check(`${tag}: bypassed, no cell can be picked, and none turns it on`, (await cells.evaluateAll((els) => els.every((e) => e.disabled)))
    && (await c.setting()) === null && (await c.sw.getAttribute('aria-checked')) === 'false');
  check(`${tag}: bypassed, it says why`, /bypassed/i.test(await c.grid.evaluate((el) => el.getAttribute('aria-describedby').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' '))));
  check(`${tag}: the other main controls stay as knobs`, isDeepStrictEqual(await c.group.locator('.knob:visible').getByRole('slider').evaluateAll((els) => els.map((e) => e.labels?.[0]?.textContent || e.getAttribute('aria-label'))), m.rest)
    || (await Promise.all(m.rest.map((n) => c.knob(n).isVisible()))).every(Boolean) && !(await c.knob(m.rowKnob).count()));

  // On, at the default, which is on the grid.
  await c.sw.click();
  check(`${tag}: on, the default's own cell is lit`, isDeepStrictEqual(await c.lit(), [c.at(m.defaults[m.rowKey], m.defaults[m.columnKey])]) && (await c.corner()) === '');
  // Picked before the first Play, which is when the engine starts: it arrives with it.
  await c.cell(m.rows[3], m.columns[0]).click();
  await page.getByRole('button', { name: 'Play the track', exact: true }).click();
  check(`${tag}: a pick made before the first Play reaches the engine with it`, await c.sentIs({ ...m.defaults, enabled: true, [m.rowKey]: m.rows[3], [m.columnKey]: m.columns[0] }));
  await page.getByRole('button', { name: 'Stop the track', exact: true }).click();
  await c.cell(m.defaults[m.rowKey], m.defaults[m.columnKey]).click();
  await page.waitForTimeout(200);
  const start = await c.setting();

  // One pick: both values, nothing else, one undo, one redo.
  const [r, col] = [m.rows[1], m.columns[3]]; // neither is the default's, so both must move
  await c.cell(r, col).click();
  const picked = await c.setting();
  check(`${tag}: a pick sets both values and only those`, isDeepStrictEqual(picked, { ...start, [m.rowKey]: r, [m.columnKey]: col }), JSON.stringify(picked));
  check(`${tag}: the engine gets the same setting`, await c.sentIs(picked));
  check(`${tag}: its cell, row and column are lit, and only one cell`, isDeepStrictEqual(await c.lit(), [c.at(r, col)]) && (await c.heads()).length === 2);
  await press(page, 'Control+z');
  check(`${tag}: one undo takes back both`, isDeepStrictEqual(await c.setting(), start) && await c.sentIs(start) && isDeepStrictEqual(await c.lit(), [c.at(start[m.rowKey], start[m.columnKey])]));
  await press(page, 'Control+Shift+z');
  check(`${tag}: one redo brings both back`, isDeepStrictEqual(await c.setting(), picked) && await c.sentIs(picked));
  // The lit cell again: no edit, so undo still goes to the step before the pick.
  await c.cell(r, col).click();
  await press(page, 'Control+z');
  check(`${tag}: picking the lit cell again is no edit`, isDeepStrictEqual(await c.setting(), start));
  const missed = [];
  for (const rv of m.rows) for (const cv of m.columns) {
    await c.cell(rv, cv).click();
    const s = await c.setting();
    if (s[m.rowKey] !== rv || s[m.columnKey] !== cv || !(await c.sentIs(s))) missed.push(`${rv}/${cv}`);
  }
  check(`${tag}: all sixteen cells reach the project and the engine`, missed.length === 0, missed.join(', '));

  // Bypass by the switch: values kept, the grid shows them, nothing can be picked.
  await c.cell(r, col).click();
  await c.sw.click();
  check(`${tag}: bypassed again, the pair is kept and shown`, isDeepStrictEqual(await c.setting(), { ...picked, enabled: false }) && isDeepStrictEqual(await c.lit(), [c.at(r, col)]) && (await c.cell(m.rows[0], m.columns[0]).isDisabled()));
  await c.sw.click();

  // Knobs and matrix are one setting: off the grid by a knob, and opening snaps nothing.
  await c.view('Knobs').click();
  const slider = c.knob(m.rowKnob);
  await slider.focus();
  await page.keyboard.press('ArrowUp');
  const off = await c.setting();
  const undos = await page.evaluate(() => window.__BCKGRND_EDITS__().length);
  await c.view('Matrix').click();
  await page.waitForTimeout(200);
  check(`${tag}: opened off the grid, it moves nothing`, off[m.rowKey] !== r && isDeepStrictEqual(await c.setting(), off) && (await page.evaluate(() => window.__BCKGRND_EDITS__().length)) === undos);
  check(`${tag}: between cells it says Custom, with the exact value, and lights only the column that matches`,
    (await c.lit()).length === 0 && (await c.corner()) === 'Custom' && (await c.heads()).length === 1 && (await c.readout()).includes(Math.abs(off[m.rowKey]).toFixed(1)) && /custom/.test(await c.readout()), await c.readout());

  // Presets and Reset.
  const [on, pr, pc] = m.on;
  await c.select.selectOption(on);
  check(`${tag}: a preset on the grid lights its cell`, isDeepStrictEqual(await c.lit(), [c.at(pr, pc)]));
  await c.select.selectOption(m.off);
  check(`${tag}: a preset off the grid says Custom here and its name in the menu`, (await c.lit()).length === 0 && (await c.corner()) === 'Custom' && (await c.select.inputValue()) === m.off);
  await c.cell(m.rows[0], m.columns[0]).click();
  check(`${tag}: a pick away from a preset makes the menu Custom`, (await c.select.inputValue()) === 'current' && (await c.select.locator('option:checked').textContent()) === 'Custom');
  await c.reset.click();
  check(`${tag}: Reset goes to the default, bypassed, no field`, (await c.setting()) === null && isDeepStrictEqual(await c.lit(), [c.at(m.defaults[m.rowKey], m.defaults[m.columnKey])]));
  // A real key press: a browser sends no change for the option that is already selected.
  await c.select.focus();
  await page.keyboard.press(m.tab === 'Compressor' ? 'g' : 'k');
  await page.waitForTimeout(200);
  check(`${tag}: bypassed, its own preset turns it on and the cells with it`, isDeepStrictEqual(await c.setting(), { ...m.defaults, enabled: true })
    && isDeepStrictEqual(await c.lit(), [c.at(m.defaults[m.rowKey], m.defaults[m.columnKey])]) && !(await c.cell(m.rows[0], m.columns[0]).isDisabled()));
  await press(page, 'Control+z');
  await press(page, 'Control+z');
  check(`${tag}: undo brings the cell back after Reset`, await c.pairIs(m.rows[0], m.columns[0]) && isDeepStrictEqual(await c.lit(), [c.at(m.rows[0], m.columns[0])]));

  // The keyboard.
  const stops = () => c.grid.locator('[role="gridcell"][tabindex="0"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  check(`${tag}: one tab stop, the lit cell`, isDeepStrictEqual(await stops(), await c.lit()));
  await c.cell(m.rows[0], m.columns[0]).focus();
  const before = await c.setting();
  const focus = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  const path = [];
  for (const key of ['ArrowRight', 'ArrowDown', 'End', 'Home', 'Control+End', 'ArrowDown', 'ArrowUp', 'ArrowLeft']) { await page.keyboard.press(key); path.push(await focus()); }
  check(`${tag}: arrows, Home and End move the focus and stop at the edges`, isDeepStrictEqual(path, [[0, 1], [1, 1], [1, 3], [1, 0], [3, 3], [3, 3], [2, 3], [2, 2]].map(([a, b]) => c.at(m.rows[a], m.columns[b]))), path.at(-1));
  check(`${tag}: moving the focus changes nothing`, isDeepStrictEqual(await c.setting(), before));
  check(`${tag}: the focused cell has a visible ring`, await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; }));
  const was = await playing(page);
  await page.keyboard.press('Space');
  await page.waitForFunction((w) => (document.querySelector('.app')?.dataset.playing === 'yes') !== w, was, T);
  check(`${tag}: Space is play/stop here too, and picks nothing`, isDeepStrictEqual(await c.setting(), before));
  await page.keyboard.press('Enter');
  check(`${tag}: Enter picks the focused cell`, await c.pairIs(m.rows[2], m.columns[2]) && (await focus()) === c.at(m.rows[2], m.columns[2]));

  // Playing: the kept values survive a scene, and an auto mix to the other deck.
  const kept = await c.setting();
  await page.locator('.scene-pad').nth(1).click();
  await page.waitForTimeout(2500);
  check(`${tag}: a scene leaves it alone`, isDeepStrictEqual(await c.setting(), kept));
  const first = await page.evaluate(() => window.__BCKGRND_PROJECT__().trackId);
  await page.locator('button.mix-action', { hasText: 'Auto mix' }).click();
  await page.waitForFunction((id) => window.__BCKGRND_PROJECT__().trackId !== id, first, { timeout: 60000 });
  await page.locator('button.mix-action', { hasText: 'Auto mix' }).waitFor({ timeout: 60000 });
  if (!(await c.grid.isVisible())) await c.tab.click();
  check(`${tag}: on the other deck the setting and the lit cell are the same`, isDeepStrictEqual(await c.setting(), kept) && isDeepStrictEqual(await c.lit(), [c.at(m.rows[2], m.columns[2])]) && await c.sentIs(kept));
  await c.cell(m.rows[3], m.columns[1]).click();
  check(`${tag}: and a pick there works`, await c.pairIs(m.rows[3], m.columns[1]) && await c.sentIs(await c.setting()));

  // Save, reload, reopen. The view is the viewer's and is remembered; the values are the project's.
  const saved = await c.setting();
  await page.getByRole('button', { name: 'Stop the track', exact: true }).click();
  const projects = page.getByRole('button', { name: /^Projects ·/ });
  const status = (s) => page.waitForFunction((t) => document.querySelector('[data-testid="project-status"]')?.textContent?.startsWith(t), s, T);
  await projects.click();
  await page.getByLabel('Project name', { exact: true }).fill(`Matrix ${tag}`);
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await status('Saved ');
  await page.reload();
  await page.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.(), null, T);
  await c.tab.click();
  check(`${tag}: after a reload the matrix is still the view, and a new project is bypassed`, (await c.grid.isVisible()) && (await c.setting()) === null);
  await projects.click();
  await page.locator('li', { hasText: `Matrix ${tag}` }).getByRole('button', { name: 'Open', exact: true }).click();
  await status('Opened ');
  await page.getByRole('button', { name: 'Close projects', exact: true }).click();
  check(`${tag}: reopened, the project's cell is lit and the engine has it`, isDeepStrictEqual(await c.setting(), saved) && isDeepStrictEqual(await c.lit(), [c.at(m.rows[3], m.columns[1])]) && await c.sentIs(saved));
  check(`${tag}: no page errors`, errors.length === 0, errors.join(' | '));
  await context.close();
}

/** A pick while sweeps move other controls: kept, and its own step. */
async function automation() {
  const { page, errors, context } = await open(1440, 1000);
  const c = rack(page, SIDE);
  await c.tab.click();
  await c.sw.click();
  await c.view('Matrix').click();
  await page.getByRole('button', { name: 'Play the track', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.app')?.dataset.playing === 'yes', null, T);
  await page.locator('.record-toggle').click();
  await page.waitForFunction(() => window.__BCKGRND_RECORDING__.state() === 'recording', null, T);
  await page.locator('.scene-slot').nth(1).locator('.scene-pad').click();
  await page.waitForFunction(() => (window.__BCKGRND_RECORDING__.recording()?.events ?? []).some((e) => e.kind === 'scene'), null, T);
  await page.locator('.record-toggle').click();
  await page.waitForFunction(() => window.__BCKGRND_RECORDING__.state() === 'stopped', null, T);
  await page.getByRole('button', { name: 'Take events', exact: true }).click();
  await page.getByRole('button', { name: 'Timeline', exact: true }).click();
  const arr = page.locator('.arrangement');
  await arr.getByRole('button', { name: 'Arrange this take', exact: true }).click();
  await page.waitForSelector('.arrangement[data-source="working"]');
  await page.evaluate(() => {
    const ed = window.__BCKGRND_ARRANGEMENT__();
    ed.load({ ...ed.working, version: 2, lengthBars: 4, events: [{ id: 'f', kind: 'sweep', at: 0, target: 'fx.filter', length: 64, to: 0.1, from: 1 }] }, []);
  });
  const filter = () => page.evaluate(() => window.__BCKGRND_PROJECT__().params['fx.filter']);
  const step = (n) => page.waitForFunction((w) => Number(document.querySelector('.arrangement-playhead')?.getAttribute('data-step') ?? -1) >= w, n, { timeout: 30000 });
  await arr.getByRole('button', { name: 'Play the arrangement', exact: true }).click();
  await step(12);
  const f1 = await filter();
  await c.cell(12, 60).evaluate((el) => el.click()); // the timeline may cover it
  const at = await c.setting();
  await step(40);
  const f2 = await filter();
  check('automation: a pick lands while a sweep plays, and the sweep carries on', at.amountDb === 12 && at.releaseMs === 60 && isDeepStrictEqual(await c.setting(), at) && f2 < f1 && await c.sentIs(at), `filter ${f1} -> ${f2}`);
  await page.waitForFunction(() => document.querySelector('.arrangement-status')?.textContent === 'Arrangement played to the end.', null, { timeout: 30000 });
  await page.waitForTimeout(300);
  check('automation: at the end the pick is still there', isDeepStrictEqual(await c.setting(), at));
  await press(page, 'Control+z');
  check('automation: undo takes the sweep back first, and leaves the pick', isDeepStrictEqual(await c.setting(), at));
  await press(page, 'Control+z');
  const undone = await c.setting();
  check('automation: the next undo takes back the pick whole', undone?.amountDb === 6 && undone.releaseMs === 180, JSON.stringify(undone));
  check('automation: no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

/** Held pads: every way a hold ends without a lift, and the loop beside Echo. */
async function deck() {
  const { page, errors, context } = await open(1440, 900, { hasTouch: true });
  const client = await context.newCDPSession(page);
  const touch = (type, p) => client.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y }] : [] });
  const pads = ['Echo throw, while held', 'Filter hold, while held', 'Beat repeat, while held'];
  const isHeld = (name, on) => page.waitForFunction(([n, v]) => document.querySelector(`[aria-label="${n}"]`)?.getAttribute('aria-pressed') === v, [name, String(on)], T).then(() => true, () => false);
  const heights = () => page.evaluate(() => [...new Set([...document.querySelectorAll('.deck-pads .pad')].map((p) => Math.round(p.getBoundingClientRect().height * 10) / 10))]);
  const play = async () => {
    if (!(await playing(page))) await page.getByRole('button', { name: 'Play the track', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.app')?.dataset.playing === 'yes', null, T);
    await page.waitForTimeout(400);
  };
  await play();
  await page.locator('.deck-panel').scrollIntoViewIfNeeded();
  check('deck: every pad is the same height', (await heights()).length === 1, (await heights()).join(', '));
  const loop = page.getByRole('button', { name: 'Loop 4 bars', exact: true });
  await loop.click();
  for (const name of pads) {
    const pad = page.locator(`[aria-label="${name}"]`);
    const short = name.split(',')[0];
    for (const [how, end] of [
      ['a touch cancel', () => touch('touchCancel')],
      ['the window losing focus', () => page.evaluate(() => window.dispatchEvent(new Event('blur')))],
      ['Panic', () => page.getByRole('button', { name: /^Panic/ }).first().evaluate((el) => el.click())],
    ]) {
      await play();
      await blur(page);
      const b = await pad.boundingBox();
      await touch('touchStart', { x: b.x + b.width / 2, y: b.y + b.height / 2 });
      const down = await isHeld(name, true);
      const same = isDeepStrictEqual(await pad.evaluate((el) => { const r = el.getBoundingClientRect(); return [r.width, r.height]; }), [b.width, b.height]) && (await heights()).length === 1;
      await end();
      const up = await isHeld(name, false);
      if (how !== 'a touch cancel') await touch('touchEnd');
      check(`deck: ${short} holds without changing size, and ${how} lets it go`, down && same && up && (await page.getByRole('button', { name: 'Release FX' }).isDisabled()), JSON.stringify({ down, same, up }));
      if (how !== 'Panic') check(`deck: the loop is still on after ${short} and ${how}`, (await loop.getAttribute('aria-pressed')) === 'true');
      else if ((await loop.getAttribute('aria-pressed')) !== 'true') await loop.click();
    }
  }
  check('deck: no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

async function size(w, h, mobile) {
  const tag = `${w}x${h}`;
  const { page, errors, context } = await open(w, h, mobile ? { hasTouch: true, isMobile: true } : {});
  if (!(await page.locator('.inspector').isVisible())) await page.getByRole('button', { name: 'Show the inspector' }).first().click();
  for (const m of [SIDE, COMP]) {
    const c = rack(page, m);
    await c.tab.click();
    await c.sw.click();
    await c.view('Matrix').click();
    const f = await page.evaluate((min) => {
      const grid = document.querySelector('.matrix');
      const box = document.querySelector('.inspector-comp').getBoundingClientRect();
      const insp = document.querySelector('.inspector');
      const small = [...grid.querySelectorAll('.matrix-cell'), ...document.querySelectorAll('.setting-view button')].map((e) => e.getBoundingClientRect())
        .filter((b) => b.width < min - 0.5 || b.height < min - 0.5).map((b) => `${Math.round(b.width)}x${Math.round(b.height)}`);
      const cut = [...document.querySelectorAll('.matrix-head, .matrix-corner, .matrix-axis, .setting-view button')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent);
      const g = grid.getBoundingClientRect();
      return { small, cut, inside: g.left >= box.left - 1 && g.right <= box.right + 1, wide: document.documentElement.scrollWidth, client: insp.clientHeight, scroll: insp.scrollHeight };
    }, mobile ? 44 : 24);
    check(`${tag} ${m.tab}: cells and the switch are at least ${mobile ? 44 : 24}px`, f.small.length === 0, [...new Set(f.small)].join(', '));
    check(`${tag} ${m.tab}: inside the rack, nothing cut, no sideways scroll`, f.inside && f.cut.length === 0 && f.wide <= w, `${f.wide}px ${f.cut.join(', ')}`);
    if (!mobile) check(`${tag} ${m.tab}: the matrix view fits without scrolling`, f.scroll <= f.client, `${f.scroll}px in ${f.client}px`);
    if (mobile) {
      await c.cell(m.rows[3], m.columns[3]).tap();
      check(`${tag} ${m.tab}: a tap picks`, await c.pairIs(m.rows[3], m.columns[3]));
      const last = c.group.locator('.comp-advanced-toggle');
      await last.scrollIntoViewIfNeeded();
      check(`${tag} ${m.tab}: Advanced can be reached under it`, await last.isVisible());
    }
    await c.view('Knobs').click();
  }
  check(`${tag}: no page errors`, errors.length === 0, errors.join(' | '));
  await context.close();
}

const run = (name, fn) => fn().catch((e) => check(`${name} ran to the end`, false, String(e.stack ?? e).split('\n').slice(0, 6).join(' | ')));
await Promise.all([run('Side', () => matrix(SIDE)), run('Comp', () => matrix(COMP))]);
await Promise.all([run('automation', automation), run('deck', deck)]);
const sizes = [[1440, 900], [1280, 720], [1024, 768], [390, 844, true], [360, 780, true], [844, 390, true]];
for (const some of [sizes.slice(0, 3), sizes.slice(3)]) await Promise.all(some.map(([w, h, mobile]) => run(`${w}x${h}`, () => size(w, h, Boolean(mobile)))));
await browser.close();
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
