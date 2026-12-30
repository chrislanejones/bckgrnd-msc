/**
 * The mix bus compressor in the real app (Night 23, version 1.1), in Chromium.
 *
 * Drives the inspector's Comp tab on a running build and checks that the master rack is
 * left as 1.0 had it; that the compressor starts bypassed, with no project field and no
 * meter reading; that the switch,
 * a preset, a knob and Reset each reach the engine (the message the worklet was sent) and
 * the project, and are one undoable edit each; that the gain-reduction meter shows a
 * reading only while the compressor runs; that Podcast Bed never claims to duck to a
 * voice; that a save and reopen keep the setting; and, at the six Night 23 sizes, that
 * nothing scrolls sideways, every control is 24 px with a mouse and 44 px on touch, the
 * tab fits a desktop window without scrolling, and using it moves neither Echo nor the
 * Loop row.
 *
 * Usage: node tools/verify-ui-dynamics.mjs [base-url] [--shots <dir>]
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
    contents: "export * from './frontend/lib/dynamics.ts'; export { readSnapshot } from './frontend/lib/snapshot.ts';",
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
const preset = (id) => ({ enabled: true, ...lib.DYNAMICS_PRESETS.find((p) => p.id === id).values });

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
  const group = page.locator('.inspector-comp');
  const r = {
    group,
    tab: page.locator('.inspector-head').getByRole('button', { name: 'Compressor', exact: true }),
    master: page.locator('.inspector-head').getByRole('button', { name: 'Master', exact: true }),
    legend: group.locator('.inspector-legend'),
    sw: group.getByRole('switch'),
    select: group.getByLabel('Compressor preset'),
    reset: group.getByRole('button', { name: /^Reset compressor/ }),
    advanced: group.locator('.comp-advanced-toggle'),
    meter: group.getByRole('meter', { name: 'Gain reduction' }),
    slider: (name) => group.getByRole('slider', { name, exact: true }),
    project: () => page.evaluate(() => JSON.parse(JSON.stringify(window.__BCKGRND_PROJECT__()))),
    sent: () => page.evaluate(() => JSON.parse(JSON.stringify(window.__BCKGRND_SENT__().dynamics ?? null))),
    // Parameters are coalesced and posted on the next frame, so the engine message can
    // trail the project by a frame: wait for it to match rather than read it once.
    sentIs: (d) => page.waitForFunction(
      (v) => JSON.stringify(window.__BCKGRND_SENT__().dynamics?.values ?? null) === JSON.stringify(v),
      vectorOf(d), T).then(() => true, () => false),
    edits: () => page.evaluate(() => window.__BCKGRND_EDITS__().length),
    blur: () => page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined)),
  };
  return r;
}

const vectorOf = (d) => Array.from(lib.dynamicsVector(d));

/**
 * Press an undo or redo key until the project shows the result. While playing, the step
 * before it restores the scene through the engine scheduler, and history waits for that
 * to land (useProjectHistory's `suspended`), so one press can be too early.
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

try {
  // ---- Desktop: the whole flow ------------------------------------------------------------
  const { page, errors } = await open(1440, 900);
  const c = rack(page);
  const rackKnobs = await page.locator('.inspector .knob').count();
  check('the master rack is as 1.0 had it: 14 knobs, no compressor', rackKnobs === 14 && (await c.group.count()) === 0, `${rackKnobs} knobs`);
  check('the inspector has a Comp tab', (await c.tab.count()) === 1 && (await c.tab.textContent())?.trim() === 'Comp');
  check('a fresh project has no dynamics field', (await c.project()).dynamics === undefined);
  check('nothing was sent to the engine for it', (await c.sent()) === null);

  await c.tab.click();
  check('the tab shows the compressor, saying bypassed', (await c.sw.isVisible())
    && /Mix bus compressor\s*,?\s*bypassed/.test((await c.legend.textContent()) ?? ''), (await c.legend.textContent())?.trim());
  check('the switch says bypassed', (await c.sw.getAttribute('aria-checked')) === 'false' && /Bypassed/.test(await c.sw.textContent()));
  check('while bypassed the knobs are disabled, and say why', (await c.slider('Threshold').isDisabled())
    && /bypassed/i.test(await c.slider('Threshold').evaluate((el) => {
      const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
      return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    })));
  check('Reset has nothing to reset', await c.reset.isDisabled());

  await page.getByRole('button', { name: 'Play the track' }).click();
  await page.waitForFunction(() => document.querySelector('.app')?.dataset.playing === 'yes', null, T);
  await page.waitForTimeout(800);
  check('playing and bypassed: the meter has no reading', (await c.meter.getAttribute('aria-valuetext')) === 'no reading'
    && (await c.group.locator('.comp-meter-value').textContent()) === '—');

  // A real key press: a browser sends no change for the option that is already selected.
  await c.select.focus();
  await page.keyboard.press('g');
  await page.waitForTimeout(200);
  check('bypassed: picking the preset it already matches turns it on', (await c.sw.getAttribute('aria-checked')) === 'true'
    && isDeepStrictEqual((await c.project()).dynamics, preset('gentle-glue')));
  await c.blur();
  await pressUntil(page, 'Control+z', () => window.__BCKGRND_PROJECT__().dynamics === undefined);

  // On: one edit, the default setting (which is Gentle Glue), sent to the engine.
  let before;
  await c.sw.click();
  let p = await c.project();
  check('the switch turns it on', (await c.sw.getAttribute('aria-checked')) === 'true' && p.dynamics?.enabled === true);
  check('on at the default values, which are Gentle Glue', isDeepStrictEqual(p.dynamics, preset('gentle-glue'))
    && (await c.select.inputValue()) === 'gentle-glue');
  check('the engine was sent the same setting', await c.sentIs(p.dynamics));
  await c.blur();
  await pressUntil(page, 'Control+z', () => window.__BCKGRND_PROJECT__().dynamics === undefined);
  check('one undo turns it back off, with no field', (await c.sw.getAttribute('aria-checked')) === 'false');
  await pressUntil(page, 'Control+Shift+z', () => window.__BCKGRND_PROJECT__().dynamics?.enabled === true);
  check('redo turns it on again', (await c.sw.getAttribute('aria-checked')) === 'true');
  await page.waitForFunction(() => /dB of gain reduction$/.test(document.querySelector('.comp-meter')?.getAttribute('aria-valuetext') ?? ''), null, T);
  check('on and playing: the meter reads the engine', /^(0\.0|−\d+\.\d) dB$/.test(await c.group.locator('.comp-meter-value').textContent()),
    await c.group.locator('.comp-meter-value').textContent());

  // A preset is one edit; undo and redo move between whole settings.
  await c.select.selectOption('punch');
  p = await c.project();
  check('Punch sets every value it names', isDeepStrictEqual(p.dynamics, preset('punch')));
  check('and reaches the engine', await c.sentIs(p.dynamics));
  await page.waitForTimeout(1500);
  const deepest = await page.evaluate(() => Number(document.querySelector('.comp-meter')?.getAttribute('aria-valuenow')));
  check('Punch on a playing track shows real gain reduction', deepest > 0.2 && deepest <= 20, `${deepest} dB`);
  await c.blur();
  await pressUntil(page, 'Control+z', () => window.__BCKGRND_PROJECT__().dynamics?.ratio === 2);
  p = await c.project();
  check('one undo returns the setting before the preset', isDeepStrictEqual(p.dynamics, preset('gentle-glue')));
  check('and the engine follows the undo', await c.sentIs(p.dynamics));
  await pressUntil(page, 'Control+Shift+z', () => window.__BCKGRND_PROJECT__().dynamics?.ratio === 4);
  check('redo brings the preset back', isDeepStrictEqual((await c.project()).dynamics, preset('punch')));

  // Each preset, and what Podcast Bed says it is.
  for (const id of ['gentle-glue', 'punch', 'parallel', 'podcast-bed']) {
    await c.select.selectOption(id);
    check(`preset ${id}: the project holds it exactly`, isDeepStrictEqual((await c.project()).dynamics, preset(id)));
  }
  const bedNote = await c.group.locator('.comp-note').textContent();
  check('Podcast Bed says it does not duck to a voice', /does not duck/i.test(bedNote), bedNote);

  // A knob from the keyboard: one step, one edit, and the preset becomes Custom.
  before = await c.edits();
  await c.slider('Threshold').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await c.blur();
  await page.waitForTimeout(100);
  p = await c.project();
  check('Threshold moves by its step from the keyboard', p.dynamics.thresholdDb === -21, String(p.dynamics.thresholdDb));
  check('the menu says Custom once a value leaves the preset', (await c.select.inputValue()) === 'current');
  check('the heading says Custom too', /Custom/.test(await c.legend.textContent()));
  check('the knob turn reached the engine', await c.sentIs(p.dynamics));
  check('two key presses on one knob are recorded as history', (await c.edits()) > before, `${before} → ${await c.edits()}`);

  // Advanced: folded, with its values on the toggle; open, three knobs.
  check('Advanced starts folded with its values', (await c.advanced.getAttribute('aria-expanded')) === 'false'
    && /6\.0 dB · 0\.0 dB · 100 ?%|6 dB/.test((await c.advanced.textContent()) ?? ''), (await c.advanced.textContent())?.trim());
  await c.advanced.click();
  check('Advanced opens Knee, Makeup and Mix', (await c.slider('Knee').isVisible()) && (await c.slider('Makeup').isVisible()) && (await c.slider('Mix').isVisible()));
  await c.slider('Makeup').focus();
  await page.keyboard.press('ArrowUp');
  await c.blur();
  p = await c.project();
  check('Makeup moves by half a dB', p.dynamics.makeupDb === 0.5, String(p.dynamics.makeupDb));

  // Bypass keeps the setting; the meter goes back to no reading.
  await c.sw.click();
  p = await c.project();
  check('bypass keeps the values in the project', p.dynamics?.enabled === false && p.dynamics.thresholdDb === -21 && p.dynamics.makeupDb === 0.5);
  await page.waitForFunction(() => document.querySelector('.comp-meter')?.getAttribute('aria-valuetext') === 'no reading', null, T);
  check('bypassed again: no reading', true);
  await c.sw.click();

  // Reset: default and bypassed, so the project has no field at all.
  await c.reset.click();
  p = await c.project();
  check('Reset returns to the default, bypassed, with no field', p.dynamics === undefined && (await c.sw.getAttribute('aria-checked')) === 'false');
  await c.blur();
  await pressUntil(page, 'Control+z', () => window.__BCKGRND_PROJECT__().dynamics?.enabled === true);
  check('Reset is undoable', (await c.project()).dynamics?.thresholdDb === -21);

  // A knob that unmounts mid-drag (the tab changes under the pointer) still closes its
  // edit, so project undo keeps working and takes the dragged value back.
  const editsBefore = await c.edits();
  const box = await c.slider('Threshold').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 60, { steps: 6 });
  const dragged = (await c.project()).dynamics?.thresholdDb;
  await c.master.evaluate((el) => el.click());
  await page.mouse.up();
  // Exactly one edit for the whole cut-short drag, not one per pointer move.
  await page.waitForFunction((n) => window.__BCKGRND_EDITS__().length > n, editsBefore, T).catch(() => {});
  const editsAdded = (await c.edits()) - editsBefore;
  await c.tab.click();
  await c.blur();
  let undid = false;
  try {
    await pressUntil(page, 'Control+z', () => window.__BCKGRND_PROJECT__().dynamics?.thresholdDb === -21);
    undid = true;
  } catch { /* reported below */ }
  check('a drag cut short by a tab change is one undoable edit', dragged !== -21 && editsAdded === 1 && undid, `dragged to ${dragged}, ${editsAdded} edit(s)`);

  // ---- Save and reopen ------------------------------------------------------------------
  await c.select.selectOption('parallel');
  await page.getByRole('button', { name: 'Stop the track', exact: true }).click();
  await page.getByRole('button', { name: 'Play the track', exact: true }).waitFor(T);
  const temp = mkdtempSync(join(tmpdir(), 'bckgrnd-dynamics-'));
  await page.getByRole('button', { name: /^Projects ·/ }).click();
  await page.getByLabel('Project name', { exact: true }).fill('Parallel bus');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.startsWith('Saved '), null, T);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download project file', exact: true }).click();
  const d = await downloaded;
  const path = join(temp, d.suggestedFilename());
  await d.saveAs(path);
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  check('save: version 7 with the compressor', saved.project.version === 7 && isDeepStrictEqual(saved.project.dynamics, preset('parallel')));
  check('save: the field follows the contract order', isDeepStrictEqual(Object.keys(saved.project.dynamics), lib.DYNAMICS_VECTOR));
  const reread = await lib.readSnapshot(saved, library.tracks, source);
  check('save: the file reads back canonically', isDeepStrictEqual(reread.project, saved.project));
  await page.getByRole('button', { name: 'Close projects', exact: true }).click();
  await page.reload();
  await page.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.(), null, T);
  check('a reload starts with the compressor off', (await c.project()).dynamics === undefined);
  await page.getByRole('button', { name: /^Projects ·/ }).click();
  await page.locator('li', { hasText: 'Parallel bus' }).getByRole('button', { name: 'Open', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.startsWith('Opened '), null, T);
  await page.getByRole('button', { name: 'Close projects', exact: true }).click();
  p = await c.project();
  check('reopen: the compressor setting', isDeepStrictEqual(p.dynamics, preset('parallel')));
  check('reopen: the engine was sent it', await c.sentIs(p.dynamics));
  await c.tab.click();
  check('reopen: the rack shows it', (await c.select.inputValue()) === 'parallel' && (await c.sw.getAttribute('aria-checked')) === 'true');
  check('no page errors on desktop', errors.length === 0, errors.join(' | '));
  await page.context().close();

  // ---- The six sizes ----------------------------------------------------------------------
  const sizes = [
    [1440, 900, false],
    [1280, 720, false],
    [1024, 768, false],
    [390, 844, true],
    [360, 780, true],
    [844, 390, true],
  ];
  for (const [w, h, touch] of sizes) {
    const tag = `${w}x${h}`;
    const { page: pg, errors: errs, context } = await open(w, h, touch ? { hasTouch: true, isMobile: true } : { deviceScaleFactor: shots ? 2 : 1 });
    const r = rack(pg);
    const wide = () => pg.evaluate(() => document.documentElement.scrollWidth);
    if (!(await pg.locator('.inspector').isVisible())) {
      const show = pg.getByRole('button', { name: 'Show the inspector' });
      if (await show.count()) await show.first().click();
      await pg.waitForTimeout(300);
    }
    await r.master.click();
    // Echo in the rack, and the Loop row on the deck: their size and where they sit in
    // their own container (the rack scrolls, so the viewport is no reference).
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
      check(`${tag}: the Comp tab fits without scrolling`, fit.scroll <= fit.client, `${fit.scroll}px of content in ${fit.client}px`);
    }
    await r.advanced.click();
    await pg.waitForTimeout(200);
    const loopWhileOpen = (await where()).loop;
    await r.master.click();
    const after = await where();
    check(`${tag}: the compressor moves neither Echo nor the Loop row`, isDeepStrictEqual(before, after) && loopWhileOpen === before.loop,
      `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
    await r.tab.click();
    check(`${tag}: no horizontal scroll`, (await wide()) <= w, `${await wide()}px`);
    const min = touch ? 44 : 24;
    // The group's own controls by their box; the knobs' value and Reset by where a tap or
    // click lands (they keep their look and take the size as a hit area, Night 9B).
    const small = await pg.evaluate((m) => {
      const out = [];
      const own = '.inspector-head button, .comp-head button, .comp-head select, .comp-advanced-toggle';
      for (const el of document.querySelectorAll(own)) {
        if (!el.getClientRects().length || el.closest('[hidden]')) continue;
        const b = el.getBoundingClientRect();
        if (b.width < m - 0.5 || b.height < m - 0.5) out.push(`${el.className || el.tagName} ${Math.round(b.width)}x${Math.round(b.height)}`);
      }
      const r = m / 2 - 1;
      for (const el of document.querySelectorAll('.inspector-comp .knob-value, .inspector-comp .knob-reset')) {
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
    check(`${tag}: every compressor control is at least ${min}px`, small.length === 0, [...new Set(small)].join(', '));
    const outside = await pg.evaluate(() => {
      const box = document.querySelector('.inspector-comp').getBoundingClientRect();
      return [...document.querySelectorAll('.inspector-comp .knob, .inspector-comp .comp-head, .inspector-comp .comp-meter')]
        .filter((el) => el.getClientRects().length)
        .filter((el) => { const b = el.getBoundingClientRect(); return b.left < box.left - 1 || b.right > box.right + 1; })
        .map((el) => el.className);
    });
    check(`${tag}: the open group stays inside the rack`, outside.length === 0, outside.join(', '));
    const knobs = await r.group.locator('.knob').count();
    check(`${tag}: seven compressor knobs`, knobs === 7, `${knobs}`);
    if (shots) {
      await r.group.scrollIntoViewIfNeeded();
      await pg.screenshot({ path: join(shots, `compressor-${tag}.png`), fullPage: false });
    }
    check(`${tag}: no page errors`, errs.length === 0, errs.join(' | '));
    await context.close();
  }
} catch (e) {
  check('the run completed', false, e.stack ?? String(e));
} finally {
  await browser.close();
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
