/**
 * Layout and interaction checks for the instrument's interface.
 *
 * `verify-audio` proves the engine sounds; this proves the layout described in
 * docs/DESIGN_PHILOSOPHY.md works: every width is usable without sideways scrolling,
 * focus is visible, every silent stem says why, the inspector and the pattern drawer
 * open and close, and the phone views show one view at a time. The Night 3 section holds
 * the scene strip, Fill, held effects, Compare A/B and Panic to docs/NIGHT3_PROTOCOL.md.
 *
 * Usage: node tools/verify-ui.mjs [baseUrl] [--only layout,rise,...]
 * Everything runs by default. --only picks parts (PARTS below), so the suite can run them
 * side by side; a name that isn't a part is an error, never a quiet pass.
 * Set PLAYWRIGHT_CHROMIUM to a Chromium binary if Playwright's own is not installed.
 */

import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { riseChecks } from './verify-ui-rise.mjs';
import { fillChecks } from './verify-ui-fills.mjs';
import { repeatChecks } from './verify-ui-repeat.mjs';
import { recordingChecks } from './verify-ui-recording.mjs';
import { drawerChecks } from './verify-ui-drawer.mjs';
import { arrangementChecks } from './verify-ui-arrangement.mjs';
import { exportChecks } from './verify-ui-export.mjs';

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:8080';
const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM && existsSync(process.env.PLAYWRIGHT_CHROMIUM)
    ? process.env.PLAYWRIGHT_CHROMIUM
    : undefined;

const PARTS = ['layout', 'rise', 'fills', 'repeat', 'recording', 'drawer', 'arrangement', 'export'];
const onlyAt = process.argv.indexOf('--only');
const only = onlyAt > 0 ? (process.argv[onlyAt + 1] ?? '').split(',') : PARTS;
const unknown = only.filter((p) => !PARTS.includes(p));
if (unknown.length) {
  console.error(`unknown part: ${unknown.join(', ') || '(none given)'}. Parts: ${PARTS.join(', ')}`);
  process.exit(2);
}
const runs = (part) => only.includes(part);

const failures = [];
function check(name, ok, detail) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
}

const browser = await chromium.launch({
  executablePath,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});

async function open(width, height, extra = {}) {
  const page = await browser.newPage({ viewport: { width, height }, ...extra });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('article.stem');
  // Layout is measured in the bundled typefaces, never in whatever the machine falls back to.
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return ['Outfit', 'Syne'].map((f) => [f, document.fonts.check(`700 16px "${f}"`) && [...document.fonts].some((x) => x.family.replaceAll('"', '') === f && x.status === 'loaded')]);
  });
  if (!fontsChecked) {
    fontsChecked = true;
    for (const [f, ok] of fonts) check(`the bundled ${f} typeface is loaded`, ok);
  }
  return { page, errors };
}
let fontsChecked = false;

const stemState = (page, id) =>
  page.evaluate((stem) => {
    const el = document.querySelector(`article.stem[aria-labelledby="stem-${stem}"]`);
    return { state: el?.dataset.state, text: el?.querySelector('.status-text')?.textContent };
  }, id);

const visible = (page, selector) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
  }, selector);

try {
  if (runs('layout')) {
  // ---- Every width: no sideways scroll, the transport is on screen. ----------
  for (const [name, w, h] of [
    ['desktop', 1440, 900],
    ['laptop', 1280, 800],
    ['tablet', 1024, 768],
    ['phone', 390, 844],
    ['small phone', 320, 640],
  ]) {
    const { page, errors } = await open(w, h);
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
    check(`${name}: no horizontal scroll`, scroll <= w, `${scroll}px wide at ${w}px`);
    const play = await page.getByRole('button', { name: 'Play the track' }).boundingBox();
    check(`${name}: play is in the first screen`, Boolean(play && play.y >= 0 && play.y + play.height <= h));
    check(`${name}: no page errors`, errors.length === 0, errors.join('; '));
    await page.close();
  }

  // ---- Half a screen and every step around it: the transport bar holds together. --
  for (const width of [1920, 1600, 1380, 1280, 1180, 1179, 1100, 1040, 1039, 1024, 960, 900, 899, 720, 390, 320]) {
    const { page } = await open(width, 900);
    const bar = await page.evaluate(() => {
      const transport = document.querySelector('.transport');
      const title = document.querySelector('.now-title .truncate');
      const items = [...transport.children].map((el) => ({ name: el.className, box: el.getBoundingClientRect() }));
      const overlaps = items.flatMap((a, i) => items.slice(i + 1).filter((b) => {
        const across = a.box.left < b.box.right - 1 && b.box.left < a.box.right - 1;
        const down = a.box.top < b.box.bottom - 1 && b.box.top < a.box.bottom - 1;
        return across && down;
      }).map((b) => `${a.name}/${b.name}`));
      const save = document.querySelector('.save-status').getBoundingClientRect();
      return {
        pageWidth: document.documentElement.scrollWidth,
        past: items.filter((i) => i.box.right > innerWidth + 0.5 || i.box.left < 0).map((i) => i.name),
        overlaps,
        titleCut: title.scrollWidth - title.clientWidth,
        saveHeight: save.height,
      };
    });
    check(`${width}px: the page doesn't scroll sideways`, bar.pageWidth <= width, `${bar.pageWidth}px`);
    check(`${width}px: nothing in the bar is past the window edge`, bar.past.length === 0, bar.past.join(', '));
    check(`${width}px: nothing in the bar overlaps`, bar.overlaps.length === 0, bar.overlaps.join(', '));
    // The longest stock names are 11 characters; 320px is the one width that may ellipsize.
    if (width > 320) check(`${width}px: the track name isn't cut off`, bar.titleCut <= 0, `${bar.titleCut}px cut`);
    check(`${width}px: the save status stays on one line`, bar.saveHeight < 50, `${bar.saveHeight}px tall`);
    const toggle = page.getByRole('button', { name: 'Hide the inspector' });
    const expected = width < 1180 && width >= 900;
    check(`${width}px: the inspector toggle is ${expected ? 'there' : 'not needed'}`, (await toggle.count()) === (expected ? 1 : 0));
    await page.close();
  }

  // The same bar in its widest states: touch sizes, and a finished take's Clear button.
  for (const hasTouch of [false, true]) {
    const { page } = await open(1440, 820, { hasTouch });
    const kind = hasTouch ? 'touch' : 'mouse';
    const fits = async (state) => {
      const bad = [];
      for (const width of [1600, 1440, 1439, 1380, 1366, 1365, 1300, 1280, 1279, 1240, 1200, 1180, 1179, 1024]) {
        await page.setViewportSize({ width, height: 820 });
        await page.waitForTimeout(60);
        const r = await page.evaluate(() => {
          const boxes = [...document.querySelector('.transport').children].map((el) => el.getBoundingClientRect()).filter((b) => b.width).sort((a, b) => a.left - b.left);
          const title = document.querySelector('.now-title .truncate');
          return {
            past: Math.round(boxes.at(-1).right - (innerWidth - 12)),
            overlap: boxes.some((b, i) => i > 0 && b.left < boxes[i - 1].right - 1),
            cut: title.scrollWidth - title.clientWidth,
          };
        });
        if (r.past > 0 || r.overlap || r.cut > 0) bad.push(`${width}: ${JSON.stringify(r)}`);
      }
      check(`${kind}, ${state}: the transport fits from 1024 to 1600px`, bad.length === 0, bad.join('; '));
      await page.setViewportSize({ width: 1440, height: 820 });
    };
    await fits('idle');
    await page.locator('.record-toggle').click();
    await page.getByRole('button', { name: 'Play the track', exact: true }).click();
    await page.waitForTimeout(1500);
    await fits('recording');
    await page.locator('.record-toggle').click();
    await page.locator('.record-clear').waitFor();
    await fits('with a take, playing');
    await page.getByRole('button', { name: 'Stop the track', exact: true }).click();
    await fits('with a take, stopped');
    await page.close();
  }

  // ---- Half screen: the right panel closes like the left, and comes back. ------
  {
    const { page } = await open(960, 900);
    const width = (sel) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().width, sel);
    const before = await width('.perform-area');
    await page.getByRole('button', { name: 'Hide the inspector' }).click();
    check('hiding the inspector removes it', !(await visible(page, '.inspector')));
    const after = await width('.perform-area');
    check('the decks take the inspector\'s room', after > before + 200, `${before}px to ${after}px`);
    await page.getByRole('button', { name: 'Show the inspector' }).click();
    check('showing the inspector brings it back', await visible(page, '.inspector'));
    await page.getByRole('button', { name: 'Hide the inspector' }).click();
    await page.getByRole('button', { name: 'Inspect Kick' }).click();
    check('Inspect reopens a hidden inspector', await visible(page, '.inspector'));
    // Hidden at half screen must not stay hidden once there is room for it.
    await page.getByRole('button', { name: 'Hide the inspector' }).click();
    await page.setViewportSize({ width: 1440, height: 900 });
    check('a wide window always shows the inspector', await visible(page, '.inspector'));
    await page.close();
  }

  // ---- Desktop: focus, state vocabulary, inspector, drawer. ---------------------
  {
    const { page } = await open(1440, 900);

    // Every button has a name a screen reader can say.
    const unnamed = await page.evaluate(() =>
      [...document.querySelectorAll('button, [role="button"], input, select')]
        .filter((el) => {
          const label =
            el.getAttribute('aria-label') ||
            el.getAttribute('aria-labelledby') ||
            el.textContent?.trim() ||
            (el.id && document.querySelector(`label[for="${el.id}"]`)) ||
            el.closest('label');
          return !label;
        })
        .map((el) => el.outerHTML.slice(0, 80)),
    );
    check('every control has an accessible name', unnamed.length === 0, unnamed.join(' | '));

    // Focus is visible: tab to the play button and read its outline.
    await page.keyboard.press('Tab');
    let outline = '';
    for (let i = 0; i < 6; i += 1) {
      outline = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return '';
        const s = getComputedStyle(el);
        return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 ? s.outlineColor : '';
      });
      if (outline) break;
      await page.keyboard.press('Tab');
    }
    check('keyboard focus draws a 2px outline', Boolean(outline), outline);

    // Stopped, every stem is Ready.
    check('stopped stems read Ready', (await stemState(page, 'kick')).text === 'Ready');

    await page.getByRole('button', { name: 'Play the track' }).click();
    await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-playing') === 'yes');
    await page.waitForTimeout(400);

    // Bar 1 of the intro: kick plays, the stab rests (it waits for bar 5).
    check('a stem with notes this bar reads Playing', (await stemState(page, 'kick')).state === 'playing');
    const stab = await stemState(page, 'stab');
    check('a stem the intro leaves out reads Rests this bar', stab.state === 'resting', stab.text);

    // Key 1 cuts the kick.
    await page.locator('body').click({ position: { x: 5, y: 600 } });
    await page.keyboard.press('1');
    const cut = await stemState(page, 'kick');
    check('key 1 cuts the kick, and it says Cut', cut.state === 'cut' && cut.text === 'Cut', cut.text);
    await page.keyboard.press('1');

    // A solo explains the silence it causes elsewhere.
    await page.getByRole('button', { name: 'Solo Bass' }).click();
    const off = await stemState(page, 'clap');
    check(
      'a stem silenced by another solo says whose',
      off.state === 'offBySolo' && off.text === 'Off: solo on Bass',
      off.text,
    );
    check('the soloed stem says Solo', (await stemState(page, 'bass')).state === 'soloed');
    check(
      'the save status says the mix is edited',
      (await page.locator('.save-status').textContent()) === 'Unsaved',
    );
    await page.getByRole('button', { name: 'Solo Bass' }).click();

    // Space stays play/stop after a mouse click on a badge, rather than pressing the
    // badge again.
    await page.getByRole('button', { name: 'Cut Clap' }).click();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-playing') === 'no');
    const clap = await stemState(page, 'clap');
    check('Space after clicking Cut stops playback and leaves the cut alone', clap.state === 'cut', clap.text);
    await page.getByRole('button', { name: 'Bring in Clap' }).click();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-playing') === 'yes');

    // Selecting a stem's spine opens it in the inspector.
    await page.getByRole('button', { name: 'Inspect Lead' }).click();
    check(
      'a stem opens in the inspector',
      (await page.locator('.inspector-stem-name').textContent()) === 'Lead',
    );

    // The pattern drawer opens on purpose and Escape closes it.
    check('the pattern drawer starts closed', !(await visible(page, '#pattern-drawer')));
    await page.getByRole('button', { name: 'Show the lead pattern' }).click();
    check('the pattern drawer opens', await visible(page, '#pattern-drawer'));
    // The drawer is the pattern editor now (tools/verify-editor.mjs covers editing).
    const notes = await page.locator('.piano-roll').count();
    check('the drawer opens on the lead lane', notes === 1 && (await page.getByTestId('editing-line').textContent()).startsWith('Lead · Bar'));
    await page.keyboard.press('Escape');
    check('Escape closes the drawer', !(await visible(page, '#pattern-drawer')));

    // Master controls: set the cutoff directly (as a screen reader would) and reset it.
    await page.getByRole('button', { name: 'Master', exact: true }).click();
    const filter = page.getByRole('slider', { name: 'Cutoff' });
    await filter.fill('500');
    check('a knob set directly moves off its default and offers Reset', await page.getByRole('button', { name: 'Reset cutoff' }).isEnabled());
    await page.getByRole('button', { name: 'Reset cutoff' }).click();
    check('Reset returns it home', (await filter.inputValue()) === '1000');

    await page.close();
  }

  // ---- Knobs: mouse, keyboard, typed values, reset, touch, circular drag. ------
  {
    const { page, errors } = await open(1440, 1000, { hasTouch: true });
    const knob = (label) =>
      page.locator('.knob').filter({ has: page.locator('label.knob-label', { hasText: new RegExp(`^${label}$`) }) });
    const edits = () => page.evaluate(() => window.__BCKGRND_EDITS__().length);
    const lastEdit = () => page.evaluate(() => window.__BCKGRND_EDITS__().at(-1));
    const sent = (key) => page.evaluate((k) => window.__BCKGRND_SENT__()[k], key);
    const shown = async (label) => (await knob(label).locator('.knob-value').textContent())?.replace(/\s+/g, ' ').trim();
    const norm = async (label) => Number(await knob(label).getAttribute('data-norm'));
    const exact = async (label) => Number(await knob(label).getAttribute('data-value'));
    // Let the per-frame coalescing flush before reading what was sent.
    const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const dialCenter = async (label) => {
      const dial = knob(label).locator('.knob-dial');
      await dial.scrollIntoViewIfNeeded();
      const b = await dial.boundingBox();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2, r: b.width / 2 };
    };
    const dragBy = async (label, dy, { shift = false, steps = 12 } = {}) => {
      const c = await dialCenter(label);
      if (shift) await page.keyboard.down('Shift');
      await page.mouse.move(c.x, c.y);
      await page.mouse.down();
      for (let i = 1; i <= steps; i += 1) await page.mouse.move(c.x, c.y - (dy * i) / steps);
      await page.mouse.up();
      if (shift) await page.keyboard.up('Shift');
      await frame();
    };

    await page.getByRole('button', { name: 'Play the track' }).click();
    const count = await page.locator('.inspector .knob').count();
    check('the master rack is knobs', count === 14, `${count} knobs`);
    const named = await knob('Cutoff').locator('input[type="range"]').getAttribute('aria-valuetext');
    check('a knob speaks its value in words', named === 'Open, 18 kilohertz', named);
    const label = await page.getByRole('slider', { name: 'Cutoff' }).count();
    check('a knob is a slider named by its label', label === 1);

    // Mouse: drag down closes the filter, and the engine gets exactly the knob's value.
    let before = await edits();
    await dragBy('Cutoff', -60);
    const cutoff = await norm('Cutoff');
    const filterSent = await sent('filter');
    check('dragging down turns the cutoff down', cutoff < 0.75 && cutoff > 0.5, `${await shown('Cutoff')}, position ${cutoff.toFixed(3)}`);
    check(
      'the engine got the value the knob shows',
      filterSent && filterSent.value === (await exact('Cutoff')),
      `sent ${filterSent?.value?.toFixed(6)} vs knob ${(await exact('Cutoff')).toFixed(6)}`,
    );
    check('a whole drag is one edit', (await edits()) === before + 1, JSON.stringify(await lastEdit()));
    check('the readout is in hertz', /^\d+(\.\d)? k?Hz$/.test(await shown('Cutoff')), await shown('Cutoff'));

    // Shift: the same drag moves a tenth as far.
    const a0 = await norm('Swing');
    await dragBy('Swing', 36);
    const coarse = (await norm('Swing')) - a0;
    const a1 = await norm('Swing');
    await dragBy('Swing', 36, { shift: true });
    const fine = (await norm('Swing')) - a1;
    check('Shift drags ten times finer', coarse > 0.15 && Math.abs(coarse / fine - 10) < 2, `coarse ${coarse.toFixed(3)} fine ${fine.toFixed(4)}`);

    // Reset: the badge appears once moved, and double-click goes home.
    check('a moved knob offers Reset', await knob('Cutoff').getByRole('button', { name: 'Reset cutoff' }).isEnabled());
    const c = await dialCenter('Cutoff');
    before = await edits();
    await page.mouse.dblclick(c.x, c.y);
    await frame();
    check('double-click resets the knob', (await shown('Cutoff')) === 'Open' && (await sent('filter'))?.value === 1);
    check('a reset is one edit', (await edits()) === before + 1);
    check('Reset hides again at the default', await knob('Cutoff').locator('.knob-reset').isDisabled());

    // Keyboard: arrows step, a held key is one edit, Home/End, Delete resets.
    const res = knob('Resonance').locator('input[type="range"]');
    await res.focus();
    const ring = await page.evaluate(() => {
      const dial = document.activeElement?.closest('.knob-dial');
      return dial ? getComputedStyle(dial).outlineStyle : 'none';
    });
    check('a focused knob draws its focus ring', ring !== 'none', ring);
    const r0 = await norm('Resonance');
    before = await edits();
    await page.keyboard.down('ArrowUp');
    await page.keyboard.down('ArrowUp');
    await page.keyboard.down('ArrowUp');
    await page.keyboard.up('ArrowUp');
    await frame();
    const r1 = await norm('Resonance');
    check('arrow keys step the knob', Math.abs(r1 - r0 - 0.03) < 0.002, `${r0.toFixed(3)} -> ${r1.toFixed(3)}`);
    check('a held arrow key is one edit', (await edits()) === before + 1);
    await page.keyboard.press('Shift+ArrowUp');
    check('Shift+arrow steps a tenth as far', Math.abs((await norm('Resonance')) - r1 - 0.001) < 0.0006);
    await page.keyboard.press('End');
    check('End goes to the top', (await shown('Resonance')) === '6.0 Q', await shown('Resonance'));
    await page.keyboard.press('Delete');
    await frame();
    check('Delete resets', (await shown('Resonance')) === '0.85 Q' && (await sent('filterQ'))?.value === 0.85, await shown('Resonance'));

    // Typed values: a frequency with a unit, then nonsense.
    await knob('Cutoff').locator('.knob-value').click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('1.2k');
    await page.keyboard.press('Enter');
    await frame();
    const typed = (await sent('filter'))?.value;
    const expected = Math.log(1200 / 240) / Math.log(75);
    check('typing 1.2k sets 1.2 kHz', (await shown('Cutoff')) === '1.2 kHz' && Math.abs(typed - expected) < 1e-6, `${await shown('Cutoff')}, sent ${typed}`);
    await knob('Cutoff').locator('.knob-value').click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('loud');
    await page.keyboard.press('Enter');
    const invalid = await knob('Cutoff').locator('.knob-edit').getAttribute('aria-invalid');
    check('a value that cannot be read is refused', invalid === 'true');
    await page.keyboard.press('Escape');
    check('Escape leaves the value alone', (await shown('Cutoff')) === '1.2 kHz');
    check('Escape in the field does not close anything else', await page.locator('.inspector').isVisible());
    await knob('Low').locator('.knob-value').click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('kill');
    await page.keyboard.press('Enter');
    await frame();
    check('the isolator reads Kill at the bottom', (await shown('Low')) === 'Kill' && (await sent('bands'))?.low === 0, await shown('Low'));

    // Touch: a real touch drag (CDP touch events, so the browser makes pointer events of
    // type touch), then one cancelled mid-drag. Neither may leave the knob held.
    const cdp = await page.context().newCDPSession(page);
    const touch = async (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }] });
    // Output folds by default; its heading opens it, and says it is open.
    const outputToggle = page.locator('.inspector-fold-toggle');
    check('Output starts folded, with its values on the heading',
      (await outputToggle.getAttribute('aria-expanded')) === 'false' && !(await knob('Width').isVisible()),
      (await outputToggle.textContent())?.trim());
    await outputToggle.click();
    check('its heading opens Output', (await outputToggle.getAttribute('aria-expanded')) === 'true' && (await knob('Width').isVisible()));
    const w = await dialCenter('Width');
    const w0 = await norm('Width');
    before = await edits();
    await touch('touchStart', w.x, w.y);
    for (let i = 1; i <= 10; i += 1) await touch('touchMove', w.x, w.y + i * 5);
    await touch('touchEnd', w.x, w.y + 50);
    await frame();
    const w1 = await norm('Width');
    check('a touch drag turns the knob', w1 < w0 - 0.1, `${w0.toFixed(3)} -> ${w1.toFixed(3)}`);
    check('a touch drag lets go and is one edit',
      (await knob('Width').getAttribute('data-dragging')) === null && (await edits()) === before + 1);
    before = await edits();
    await touch('touchStart', w.x, w.y);
    for (let i = 1; i <= 6; i += 1) await touch('touchMove', w.x, w.y - i * 5);
    await touch('touchCancel', w.x, w.y - 30);
    await frame();
    check('a cancelled touch never leaves the knob held',
      (await knob('Width').getAttribute('data-dragging')) === null && (await edits()) === before + 1);

    // Circular drag: crossing straight down (the gap between the stops, where the angle
    // wraps from +180 to -180) must not jump the value.
    await page.getByRole('button', { name: 'Round', exact: true }).click();
    const b = await dialCenter('Decay');
    const d0 = await norm('Decay');
    const around = async (fromDeg, toDeg) => {
      const at = (deg, radius = 1.4) => ({
        x: b.x + b.r * radius * Math.sin((deg * Math.PI) / 180),
        y: b.y - b.r * radius * Math.cos((deg * Math.PI) / 180),
      });
      // Grab the knob itself, then move round outside it: capture keeps the drag.
      const grab = at(fromDeg, 0.7);
      await page.mouse.move(grab.x, grab.y);
      await page.mouse.down();
      const p0 = at(fromDeg);
      await page.mouse.move(p0.x, p0.y);
      const steps = 24;
      for (let i = 1; i <= steps; i += 1) {
        const p = at(fromDeg + ((toDeg - fromDeg) * i) / steps);
        await page.mouse.move(p.x, p.y);
      }
      await page.mouse.up();
      await frame();
    };
    await around(-90, 0);
    const d1 = await norm('Decay');
    check('circular drag turns with the hand', Math.abs(d1 - d0 - 90 / 270) < 0.03, `${d0.toFixed(3)} -> ${d1.toFixed(3)}`);
    await around(160, 200);
    const d2 = await norm('Decay');
    check('crossing the bottom does not jump', Math.abs(d2 - d1 - 40 / 270) < 0.03, `${d1.toFixed(3)} -> ${d2.toFixed(3)}`);
    await page.getByRole('button', { name: 'Up and down', exact: true }).click();

    // Disabled: with the echo off, its feedback and return have nothing to act on.
    await page.getByRole('button', { name: 'Echo every dotted eighth' }).click();
    const fbDisabled = await knob('Feedback').locator('input[type="range"]').isDisabled();
    // The reason is said once for the group (the Time label), and on each knob for
    // screen readers through its description.
    const fbNote = await knob('Feedback')
      .locator('input[type="range"]')
      .evaluate((el) => (el.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim());
    const timeLabel = await page.locator('.inspector-group', { hasText: 'Echo' }).locator('.segmented-block .control-label').textContent();
    check('with the echo off, feedback is disabled and says why', fbDisabled && fbNote === 'Echo is off' && timeLabel === 'Time · off', `${fbNote} / ${timeLabel}`);
    await page.getByRole('button', { name: 'Echo every dotted eighth' }).click();
    check('turning the echo back on enables it', !(await knob('Feedback').locator('input[type="range"]').isDisabled()));

    // Externally updated: picking another track moves Tempo and Swing without a hand.
    await page.getByRole('button', { name: /^Tunnel,/ }).click();
    await page.waitForFunction(() => document.querySelector('.knob[data-updated="yes"]'));
    check('a knob moved from outside highlights', (await knob('Tempo').getAttribute('data-updated')) === 'yes');
    check('and shows the new value', (await shown('Tempo')) === '128 BPM', await shown('Tempo'));

    // A stem's echo send, in the stem inspector, reaches that stem's send.
    await page.getByRole('button', { name: 'Inspect Lead' }).click();
    await dragBy('Echo send', 40);
    const leadSend = await sent('send:5');
    check('a stem echo send knob reaches the engine', leadSend && leadSend.value === (await exact('Echo send')),
      `sent ${leadSend?.value} for ${await shown('Echo send')}`);

    // The vertical stem faders: grab without a jump, one edit per drag, Shift fine,
    // keys, typed values, Reset and double-click, and a cut that leaves the cap alone.
    const channel = page.locator('article.stem[aria-labelledby="stem-kick"]');
    const fader = channel.locator('.vfader');
    const level = async () => Number(await fader.getAttribute('data-value'));
    const home = await level();
    const body = channel.locator('.vfader-body');
    await body.scrollIntoViewIfNeeded();
    const fb = await body.boundingBox();
    // Grab low on the rail, far from the cap: nothing moves until the hand does.
    await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height - 6);
    await page.mouse.down();
    await frame();
    check('grabbing the rail away from the cap does not jump the fader', Math.abs((await level()) - home) < 1e-9);
    before = await edits();
    for (let i = 1; i <= 10; i += 1) await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height - 6 + i * 4);
    await page.mouse.up();
    await frame();
    const dropped = await level();
    check('dragging a stem fader down lowers it from where it was', dropped < home - 0.15, `${home} -> ${dropped}`);
    check('a stem fader drag is one edit', (await edits()) === before + 1, JSON.stringify(await lastEdit()));
    check('the engine got the fader value', Number((await sent('volume:0'))?.value) === dropped);
    // Shift: ten times finer.
    const f0 = await level();
    await page.mouse.move(fb.x + fb.width / 2, fb.y + 20);
    await page.keyboard.down('Shift');
    await page.mouse.down();
    for (let i = 1; i <= 10; i += 1) await page.mouse.move(fb.x + fb.width / 2, fb.y + 20 - i * 4);
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await frame();
    const fineMove = (await level()) - f0;
    check('Shift drags a fader ten times finer', fineMove > 0 && fineMove < 0.04, fineMove.toFixed(4));
    // Keyboard on the accessible slider.
    const slider = page.getByRole('slider', { name: 'Kick volume' });
    check('the fader is a vertical slider named for its stem',
      (await slider.getAttribute('aria-orientation')) === 'vertical' && /percent$/.test((await slider.getAttribute('aria-valuetext')) ?? ''));
    await slider.focus();
    const k0 = await level();
    await page.keyboard.press('ArrowUp');
    await frame();
    check('ArrowUp raises the fader 1%', Math.abs((await level()) - k0 - 0.01) < 1e-6, `${k0} -> ${await level()}`);
    await page.keyboard.press('End');
    check('End takes it to the top', (await level()) === 1);
    await page.keyboard.press('Home');
    check('Home takes it to the bottom', (await level()) === 0);
    // Typed value: the single-pointer alternative to dragging.
    await channel.locator('.vfader-readout').click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('64');
    await page.keyboard.press('Enter');
    await frame();
    check('typing 64 sets 64%', Math.abs((await level()) - 0.64) < 1e-9 && (await channel.locator('.vfader-readout').textContent()) === '64%');
    // Cutting the stem dims it but leaves the cap at the stored level.
    // Measure against the rail, not the viewport: clicking Cut may scroll it into view.
    const capPosition = () => fader.evaluate((el) =>
      el.querySelector('.vfader-cap').getBoundingClientRect().y -
      el.querySelector('.vfader-rail').getBoundingClientRect().y);
    const capBefore = await capPosition();
    await page.getByRole('button', { name: 'Cut Kick' }).click();
    await frame();
    const capAfter = await capPosition();
    check('a cut leaves the fader cap where the level is stored',
      Math.abs(capAfter - capBefore) < 0.5 && (await level()) === 0.64 &&
      (await channel.locator('.channel-meter').getAttribute('class')).includes('is-dimmed'));
    await page.getByRole('button', { name: 'Bring in Kick' }).click();
    // Reset: the visible button, then double-click, both to the track's own level.
    await page.getByRole('button', { name: "Reset Kick to the track's level" }).click();
    await frame();
    check("Reset returns the fader to the track's level", (await level()) === home && Number((await sent('volume:0'))?.value) === home);
    await slider.focus();
    await page.keyboard.press('Home');
    await body.dblclick();
    await frame();
    check("double-clicking a stem fader returns it to the track's level", (await level()) === home, `${await level()} vs ${home}`);

    check('knobs: no page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // ---- Scenes, musical timing and live performance (Night 3). ----------------
  // docs/NIGHT3_PROTOCOL.md: a pad reads Active only once the engine applied it, a
  // launch lands on the next bar, and held effects never reach the working mix.
  {
    const { page, errors } = await open(1440, 1000, { hasTouch: true });
    try {
      await page.waitForSelector('.scene-slot');
      const T = { timeout: 8000 };
      const slot = (i) => page.locator('.scene-slot').nth(i);
      const pad = (i) => slot(i).locator('.scene-pad');
      const stateOf = (i) => slot(i).getAttribute('data-state');
      const lineOf = async (i) => (await slot(i).locator('.scene-line').textContent())?.trim();
      const names = () => page.locator('.scene-name').allTextContents();
      const statusText = async () => (await page.locator('.scene-status').textContent())?.trim();
      const waitState = (i, states) =>
        page.waitForFunction(
          ([n, list]) => list.includes(document.querySelectorAll('.scene-slot')[n]?.getAttribute('data-state')),
          [i, [].concat(states)],
          T,
        );
      const waitLine = (i, re) =>
        page.waitForFunction(
          ([n, src]) => new RegExp(src).test(document.querySelectorAll('.scene-slot')[n]?.querySelector('.scene-line')?.textContent?.trim() ?? ''),
          [i, re.source],
          T,
        );
      const waitText = (selector, re) =>
        page.waitForFunction(
          ([sel, src]) => new RegExp(src).test(document.querySelector(sel)?.textContent?.trim() ?? ''),
          [selector, re.source],
          T,
        );
      const waitStatus = (re) => waitText('.scene-status', re);
      const knob = (label) =>
        page.locator('.knob').filter({ has: page.locator('label.knob-label', { hasText: new RegExp(`^${label}$`) }) });
      const shown = async (label) => (await knob(label).locator('.knob-value').textContent())?.replace(/\s+/g, ' ').trim();
      const playing = () => page.locator('.app').getAttribute('data-playing');
      const cancelScene = page.getByRole('button', { name: 'Cancel scene', exact: true });
      const selectedScenes = () => page.locator('.scene-pad[aria-pressed="true"]').count();
      const sceneMix = () => page.evaluate(() => {
        const { params, stems } = window.__BCKGRND_PROJECT__();
        return JSON.stringify({ stems, params: Object.fromEntries(Object.entries(params).filter(([id]) => id.startsWith('fx.'))) });
      });
      // A bar boundary, as the transport counts it: launching right after one leaves
      // nearly a whole bar (about 1.9 s at 126 BPM) before the next.
      const barNow = () => page.locator('.bar-readout .tabular-nums').textContent();
      const nextBar = async () => {
        const b = await barNow();
        await page.waitForFunction((was) => document.querySelector('.bar-readout .tabular-nums')?.textContent !== was, b, T);
      };
      // Every state each pad passes through. A queued line can be brief, so watch the
      // DOM rather than poll it.
      await page.evaluate(() => {
        const record = () =>
          document.querySelectorAll('.scene-slot').forEach((el, i) => {
            const t = `${el.getAttribute('data-state')}|${el.querySelector('.scene-line')?.textContent?.trim()}`;
            const seen = window.__SCENE_LINES__[i];
            if (seen.at(-1) !== t) seen.push(t);
          });
        window.__SCENE_LINES_RESET__ = () => {
          window.__SCENE_LINES__ = [[], [], [], []];
          record();
        };
        window.__SCENE_LINES_RESET__();
        new MutationObserver(record).observe(document.querySelector('.scene-pads'), {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
        });
      });
      const resetHistory = () => page.evaluate(() => window.__SCENE_LINES_RESET__());
      const history = (i) => page.evaluate((n) => window.__SCENE_LINES__[n], i);
      const releaseFx = page.getByRole('button', { name: 'Release FX' });
      const fillButton = page.locator('.fill-button');
      const filterPad = page.getByRole('button', { name: 'Filter hold, while held' });
      const echoPad = page.getByRole('button', { name: 'Echo throw, while held' });
      const center = async (locator) => {
        await locator.scrollIntoViewIfNeeded();
        const b = await locator.boundingBox();
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      };
      const cdp = await page.context().newCDPSession(page);
      const touch = (type, p) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y }] });
      const filterLegend = () =>
        page.locator('.inspector-legend').filter({ hasText: /^Filter/ }).textContent();
      const openMenu = async (i) => {
        await slot(i).locator('.scene-menu-button').click();
        await page.getByRole('dialog').waitFor();
      };
      const menuClosed = async () => (await page.getByRole('dialog').count()) === 0;

      // Stopped, never played.
      check('scenes: four pads, named Full, Sparse, Build, Drop',
        JSON.stringify(await names()) === '["Full","Sparse","Build","Drop"]', (await names()).join(', '));
      check('scenes: Bar is the default timing',
        (await page.getByRole('radio', { name: 'Launch on the next bar' }).getAttribute('aria-checked')) === 'true');
      check('scenes: Cancel is disabled with no selection or queue', await cancelScene.isDisabled());
      const fillTitle = await fillButton.getAttribute('title');
      check('fill: disabled while stopped, and the title says why',
        (await fillButton.isDisabled()) && /play/i.test(fillTitle ?? ''), fillTitle);
      check('held effects: Release FX is disabled with nothing held', await releaseFx.isDisabled());

      // A scene picked before the first Play is active at once and starts nothing.
      await page.getByRole('slider', { name: 'Cutoff' }).fill('450');
      const beforeScenes = await sceneMix();
      await pad(1).click();
      await waitState(1, 'active');
      await page.waitForTimeout(400);
      check('scenes: before the first Play a scene is Active at once',
        (await lineOf(1)) === 'Active' && (await statusText()) === 'Sparse active', `${await lineOf(1)} / ${await statusText()}`);
      check('scenes: and playback stays stopped', (await playing()) === 'no');
      check('scenes: the stopped scene set the mix (Sparse cuts the kick)', (await stemState(page, 'kick')).state === 'cut');
      check('scenes: Cancel is available for an active scene with nothing queued', !(await cancelScene.isDisabled()));
      await cancelScene.click();
      check('scenes: Cancel before Play restores the custom mix and clears selection',
        (await selectedScenes()) === 0 && (await sceneMix()) === beforeScenes && (await playing()) === 'no');
      await pad(1).click();
      await waitState(1, 'active');

      await page.getByRole('button', { name: 'Play the track' }).click();
      await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-playing') === 'yes');
      check('scenes: still active after Play', (await stateOf(1)) === 'active' && (await stemState(page, 'kick')).state === 'cut');

      // The status line is for discrete changes: nothing queued, it holds still while
      // the bars go by.
      const statusRole = await page.locator('.scene-status').evaluate((el) => `${el.getAttribute('role')}/${el.getAttribute('aria-live')}`);
      check('scenes: the status line is a polite live region', statusRole === 'status/polite', statusRole);
      await page.evaluate(() => {
        window.__STATUS_MUTATIONS__ = 0;
        new MutationObserver((m) => {
          window.__STATUS_MUTATIONS__ += m.length;
        }).observe(document.querySelector('.scene-status'), { subtree: true, childList: true, characterData: true });
      });
      const samples = [await statusText()];
      for (let i = 0; i < 3; i += 1) {
        await nextBar();
        samples.push(await statusText());
      }
      const statusMutations = await page.evaluate(() => window.__STATUS_MUTATIONS__);
      check('scenes: the status line does not change every beat',
        new Set(samples).size === 1 && statusMutations === 0, `${samples.join(' | ')}; ${statusMutations} mutations over 3 bars`);

      // Drop mid-bar: Queued · Bar N, then Active on that bar, with Drop's open filter.
      await page.getByRole('slider', { name: 'Cutoff' }).fill('500');
      const closedCutoff = await shown('Cutoff');
      await resetHistory();
      await nextBar();
      await pad(3).click();
      await waitLine(3, /^Queued · Bar \d+$/);
      const queuedLine = await lineOf(3);
      const queuedAnim = await pad(3).evaluate((el) => getComputedStyle(el).animationName);
      check('scenes: pressing Drop while playing shows Queued · Bar N', /^Queued · Bar \d+$/.test(queuedLine), queuedLine);
      check('scenes: a queued pad pulses (with motion allowed)', queuedAnim === 'scene-queued', queuedAnim);
      check('scenes: queued is not active yet: Sparse still is',
        (await stateOf(3)) === 'queued' && ['active', 'modified'].includes(await stateOf(1)), `Drop ${await stateOf(3)}, Sparse ${await stateOf(1)}`);
      await waitState(3, 'active');
      check('scenes: Drop becomes Active on the next bar', (await lineOf(3)) === 'Active' && (await statusText()) === 'Drop active', await statusText());
      // The transport's readout trails the engine's applied event by one telemetry tick.
      const announced = queuedLine.replace(/\D+/g, '').padStart(2, '0');
      const onTime = await page
        .waitForFunction((n) => document.querySelector('.bar-readout .tabular-nums')?.textContent === n, announced, { timeout: 500 })
        .then(() => true, () => false);
      check('scenes: it landed on the bar it announced', onTime, `announced ${queuedLine}, transport at bar ${await barNow()}`);
      check("scenes: the Cutoff knob shows Drop's open filter", (await shown('Cutoff')) === 'Open', `${closedCutoff} -> ${await shown('Cutoff')}`);
      const dropSeen = await history(3);
      check('scenes: the pad said Sending, then Queued, then Active',
        dropSeen.findIndex((s) => s.startsWith('sending')) < dropSeen.findIndex((s) => s.startsWith('queued')) &&
          dropSeen.findIndex((s) => s.startsWith('queued')) < dropSeen.findIndex((s) => s.startsWith('active')) &&
          dropSeen.some((s) => s.startsWith('sending')),
        dropSeen.join(' > '));

      // A knob moved afterwards: Active · Modified.
      await page.getByRole('slider', { name: 'Resonance' }).fill('600');
      await waitState(3, 'modified');
      check('scenes: moving a knob after a launch shows Active · Modified', (await lineOf(3)) === 'Active · Modified', await lineOf(3));

      // Build, then Sparse before the boundary: only Sparse lands, on Build's bar.
      await resetHistory();
      await nextBar();
      await pad(2).click();
      await waitLine(2, /^Queued · Bar \d+$/);
      const buildLine = await lineOf(2);
      await pad(1).click();
      await waitLine(1, /^Queued · Bar \d+$/);
      check("scenes: a second launch clears the first one's line",
        (await lineOf(2)) === '' && (await stateOf(2)) === 'available', `${await stateOf(2)} "${await lineOf(2)}"`);
      check("scenes: the replacement keeps the bar already announced", (await lineOf(1)) === buildLine, `${buildLine} vs ${await lineOf(1)}`);
      await waitState(1, 'active');
      const buildSeen = await history(2);
      check('scenes: only Sparse becomes active; Build never does',
        !buildSeen.some((s) => s.startsWith('active')) && (await stateOf(2)) === 'available' && (await stateOf(3)) === 'available',
        buildSeen.join(' > '));

      // Cancel clears both the queued launch and the active scene. Multiple scene
      // choices keep the original custom mix as the return point.
      await nextBar();
      await pad(0).click();
      await waitLine(0, /^Queued · Bar \d+$/);
      await cancelScene.click();
      await waitStatus(/^Scene cleared; previous mix restored$/);
      check('scenes: Cancel clears the queued line and active selection',
        (await lineOf(0)) === '' && (await selectedScenes()) === 0);
      await nextBar();
      await page.waitForTimeout(300);
      check('scenes: the queued scene cannot land after Cancel',
        (await selectedScenes()) === 0 && (await sceneMix()) === beforeScenes && (await playing()) === 'yes');
      check('scenes: status confirms the previous mix was restored',
        (await statusText()) === 'Scene cleared; previous mix restored', await statusText());
      check('scenes: Cancel goes back to disabled', await cancelScene.isDisabled());

      // Pressing the queued pad again withdraws only that launch.
      await pad(1).click();
      await waitState(1, 'active');
      await nextBar();
      await pad(0).click();
      await waitStatus(/^Full queued for bar \d+$/);
      await pad(0).click();
      const padCancelled = await waitStatus(/^Full cancelled$/).then(() => true, () => false);
      await nextBar();
      await page.waitForTimeout(300);
      check('scenes: pressing the queued pad again cancels it',
        padCancelled && (await stateOf(1)) === 'active' && (await stateOf(0)) === 'available',
        `${await statusText()}; Full ${await stateOf(0)}, Sparse ${await stateOf(1)}`);

      // Rise (Night 7, docs/NIGHT7_PROTOCOL.md): a pad press rises into its scene over
      // 2, 4 or 8 bars. The pad reads Rise · Bar N, Rising · k of n, then Active, and the
      // knobs move with the engine's base the whole way.
      {
        const RT = { timeout: 20000 };
        const filterNow = () => page.evaluate(() => window.__BCKGRND_PROJECT__().params['fx.filter']);
        const rise = page.getByRole('radio', { name: 'Rise into the scene over several bars' });
        const barsPicked = () => page.locator('.scene-build-bars .segment[aria-checked="true"]').textContent();
        check('rise: the bar picker is hidden until Rise is chosen', (await page.locator('.scene-build-bars').count()) === 0);
        await rise.click();
        check('rise: choosing Rise shows 2 · 4 · 8 bars, 4 picked',
          (await page.locator('.scene-build-bars .segment').count()) === 3 && (await barsPicked())?.trim() === '4', await barsPicked());
        await page.getByRole('radio', { name: 'Rise over 2 bars' }).click();
        check('rise: Rise stays on with 2 picked', (await rise.getAttribute('aria-checked')) === 'true' && (await barsPicked())?.trim() === '2');

        // Two bars into Drop from a closed filter: the cutoff opens gradually.
        await page.getByRole('slider', { name: 'Cutoff' }).fill('500');
        const start = await filterNow();
        await resetHistory();
        await nextBar();
        await pad(3).click();
        await waitLine(3, /^Rise · Bar \d+$/);
        const riseLine = await lineOf(3);
        const riseStatus = await statusText();
        await page.waitForFunction((src) => new RegExp(src).test(document.querySelectorAll('.scene-slot')[3]?.querySelector('.scene-line')?.textContent?.trim() ?? ''), /^Rising · 1 of 2$/.source, RT);
        await page.waitForTimeout(600);
        const mid = await filterNow();
        await page.waitForFunction(() => document.querySelectorAll('.scene-slot')[3]?.getAttribute('data-state') === 'active', null, RT);
        const end = await filterNow();
        const riseSeen = await history(3);
        check('rise: the pad says Rise · Bar N first', /^Rise · Bar \d+$/.test(riseLine), riseLine);
        check('rise: the status names the bars and the start bar', /^Drop rises over 2 bars from bar \d+$/.test(riseStatus ?? ''), riseStatus);
        check('rise: then Rising · 1 of 2, Rising · 2 of 2, then Active',
          ['building|Rising · 1 of 2', 'building|Rising · 2 of 2', 'active|Active'].every((t, k, all) => riseSeen.indexOf(t) >= 0 && (k === 0 || riseSeen.indexOf(t) > riseSeen.indexOf(all[k - 1]))),
          riseSeen.join(' > '));
        check('rise: the cutoff knob moves while it rises (store follows the engine base)', mid > start + 0.02 && mid < end - 0.02,
          `${start.toFixed(3)} -> ${mid.toFixed(3)} -> ${end.toFixed(3)}`);
        check("rise: it ends on Drop's open filter", (await shown('Cutoff')) === 'Open' && (await statusText()) === 'Drop active', `${await shown('Cutoff')}; ${await statusText()}`);

        // Pressing a rising pad again cancels it, and the knobs glide back.
        await page.getByRole('radio', { name: 'Rise over 4 bars' }).click();
        await page.getByRole('slider', { name: 'Cutoff' }).fill('500');
        const before = await filterNow();
        await nextBar();
        await pad(3).click();
        await page.waitForFunction((src) => new RegExp(src).test(document.querySelectorAll('.scene-slot')[3]?.querySelector('.scene-line')?.textContent?.trim() ?? ''), /^Rising · 2 of 4$/.source, RT);
        const moved = await filterNow();
        await pad(3).click();
        const cancelled = await waitStatus(/^Drop rise cancelled$/).then(() => true, () => false);
        await page.waitForTimeout(300);
        const back = await filterNow();
        check('rise: pressing the rising pad cancels it', cancelled, await statusText());
        check('rise: a cancelled rise brings the knobs back to where it started',
          moved > before + 0.02 && Math.abs(back - before) < 1e-4, `${before.toFixed(3)} -> ${moved.toFixed(3)} -> ${back.toFixed(3)}`);
        check('rise: the pad drops its line once cancelled', (await lineOf(3)) !== '' ? (await stateOf(3)) !== 'building' : true, `${await stateOf(3)} "${await lineOf(3)}"`);

        // A knob moved during a rise is the user's: the rise stops driving it.
        await page.getByRole('radio', { name: 'Rise over 2 bars' }).click();
        await nextBar();
        await pad(3).click();
        await page.waitForFunction((src) => new RegExp(src).test(document.querySelectorAll('.scene-slot')[3]?.querySelector('.scene-line')?.textContent?.trim() ?? ''), /^Rising · 1 of 2$/.source, RT);
        await page.getByRole('slider', { name: 'Cutoff' }).fill('800');
        // The store takes the turn: a timeout is its own failure, not a stale read. The
        // 0.500 this check used to see was the app, not the test: a base sent before the
        // turn reached the worklet took the knob back (Night 20, held deterministically
        // in tools/verify-ui-rise.mjs, "rise late telemetry").
        const took = await page.waitForFunction(() => Math.abs(window.__BCKGRND_PROJECT__().params['fx.filter'] - 0.8) < 1e-4, null, RT)
          .then(() => true, () => false);
        const mine = await filterNow();
        check('rise: the store takes a knob turned during the rise', took, mine.toFixed(3));
        await page.waitForFunction(() => ['active', 'modified'].includes(document.querySelectorAll('.scene-slot')[3]?.getAttribute('data-state')), null, RT);
        await page.waitForTimeout(300);
        check('rise: a knob turned during the rise stays where the user put it',
          Math.abs(mine - 0.8) < 1e-4 && Math.abs((await filterNow()) - mine) < 1e-4, `${mine.toFixed(3)} vs ${(await filterNow()).toFixed(3)}`);
        check('rise: and the scene reads Active · Modified', (await lineOf(3)) === 'Active · Modified', await lineOf(3));

        // Back to Next bar: the bar picker goes away and pads switch on one bar again.
        await page.getByRole('radio', { name: 'Launch on the next bar' }).click();
        check('rise: leaving Rise hides the bar picker', (await page.locator('.scene-build-bars').count()) === 0);
        await cancelScene.click();
        await waitStatus(/^Scene cleared; previous mix restored$/);
      }

      // Shift+1..4 launch by physical key. Each replaces the one before; then cancel.
      await page.locator('body').click({ position: { x: 5, y: 600 } });
      await resetHistory();
      await nextBar();
      for (let d = 1; d <= 4; d += 1) {
        await page.keyboard.press(`Shift+Digit${d}`);
        await waitState(d - 1, ['sending', 'queued']);
      }
      const shiftSeen = await Promise.all([0, 1, 2, 3].map(history));
      await cancelScene.click();
      await waitStatus(/^Scene cleared; previous mix restored$/);
      check('scenes: Shift+1..4 launch the four pads',
        shiftSeen.every((seen) => seen.some((s) => /^(sending|queued)/.test(s))), shiftSeen.map((s) => s.join(' > ')).join(' || '));

      // The menu: capture, rename (blank refused), duplicate, reset, Escape.
      await openMenu(3);
      await page.getByRole('button', { name: 'Capture current mix' }).click();
      check('menu: Capture current mix stores into the slot and closes',
        (await statusText()) === 'Captured the current mix into Drop' && (await menuClosed()), await statusText());
      await openMenu(0);
      await page.getByRole('button', { name: 'Rename…' }).click();
      const nameField = page.getByRole('textbox', { name: 'Scene name' });
      // The field takes focus in an effect after it renders; give it a moment.
      await nameField.evaluate((el) => new Promise((resolve) => {
        const start = performance.now();
        const poll = () => (el === document.activeElement || performance.now() - start > 1000 ? resolve(null) : requestAnimationFrame(poll));
        poll();
      }));
      check('menu: Rename… puts focus in the name field', await nameField.evaluate((el) => el === document.activeElement));
      await nameField.fill('   ');
      await page.getByRole('button', { name: 'Save name' }).click();
      check('menu: a blank name is refused (aria-invalid) and the menu stays open',
        (await nameField.getAttribute('aria-invalid')) === 'true' && !(await menuClosed()) && (await names())[0] === 'Full');
      await nameField.fill('');
      await nameField.focus();
      await resetHistory();
      await page.keyboard.press('Shift+Digit3');
      await page.waitForTimeout(250);
      const typedSeen = await Promise.all([0, 1, 2, 3].map(history));
      check('scenes: Shift+digit typed into the rename field types, and launches nothing',
        (await nameField.inputValue()) === '#' && typedSeen.every((seen) => !seen.some((s) => /^(sending|queued)/.test(s))),
        `field "${await nameField.inputValue()}"; ${typedSeen.map((s) => s.join(' > ')).join(' || ')}`);
      await nameField.fill('Intro');
      await page.getByRole('button', { name: 'Save name' }).click();
      check('menu: a valid name shows on the pad', (await names())[0] === 'Intro' && (await menuClosed()), (await names()).join(', '));
      await openMenu(3);
      await page.getByRole('button', { name: 'Duplicate Drop into the Build slot' }).click();
      check('menu: Duplicate copies into another slot',
        JSON.stringify(await names()) === '["Intro","Sparse","Drop","Drop"]' && (await menuClosed()), (await names()).join(', '));
      await openMenu(0);
      await page.getByRole('button', { name: 'Reset to factory' }).click();
      await openMenu(2);
      await page.getByRole('button', { name: 'Reset to factory' }).click();
      check('menu: Reset to factory restores the recipe name',
        JSON.stringify(await names()) === '["Full","Sparse","Build","Drop"]' && (await statusText()) === 'Build is back to its factory mix',
        `${(await names()).join(', ')} / ${await statusText()}`);
      await openMenu(1);
      await page.keyboard.press('Escape');
      check('menu: Escape closes it', (await menuClosed()) && (await slot(1).locator('.scene-menu-button').getAttribute('aria-expanded')) === 'false');
      await openMenu(1);
      await page.getByRole('button', { name: 'Rename…' }).click();
      await page.keyboard.press('Escape');
      check('menu: Escape closes it from the rename field too, renaming nothing',
        (await menuClosed()) && (await names())[1] === 'Sparse');

      // Fill: first press queues, second cancels; then one plays its bar and returns.
      await nextBar();
      await fillButton.click();
      await waitText('.fill-button', /^Fill · Bar \d+$/);
      check('fill: the first press queues it for the next bar', /^Fill · Bar \d+$/.test(await fillButton.textContent()), await fillButton.textContent());
      await fillButton.click();
      await page.waitForFunction(() => document.querySelector('.fill-button')?.getAttribute('data-state') === 'idle', null, T);
      check('fill: a second press before it starts cancels it',
        (await fillButton.textContent()) === 'Drum fill' && (await statusText()) === 'Fill cancelled', await statusText());
      await nextBar();
      await fillButton.click();
      await page.waitForFunction(() => document.querySelector('.fill-button')?.getAttribute('data-state') === 'playing', null, T);
      check('fill: it plays its bar, and the button is disabled meanwhile', await fillButton.isDisabled());
      await page.waitForFunction(() => document.querySelector('.fill-button')?.getAttribute('data-state') === 'idle', null, T);
      check('fill: then it returns to idle', (await fillButton.textContent()) === 'Drum fill' && !(await fillButton.isDisabled()));

      await nextBar();
      await page.getByRole('button', { name: 'Launch Full', exact: true }).click();
      await fillButton.click();
      await waitText('.fill-button', /^Fill · Bar \d+$/);
      await page.getByRole('button', { name: 'Stop the track', exact: true }).click();
      await page.waitForFunction(() => {
        const text = document.querySelector('.scene-status')?.textContent ?? '';
        return /cancelled.*Fill cancelled/i.test(text);
      }, null, T);
      check('Stop announces both the cancelled scene and fill', /cancelled.*Fill cancelled/i.test(await statusText()), await statusText());
      await page.getByRole('button', { name: 'Play the track', exact: true }).click();

      // Held Filter: pressed while the pointer is down (and captured), the knob keeps
      // showing the mix underneath, letting go releases it.
      await page.getByRole('slider', { name: 'Cutoff' }).fill('900');
      const baseCutoff = await shown('Cutoff');
      const f = await center(filterPad);
      await page.mouse.move(f.x, f.y);
      await page.mouse.down();
      await page.waitForFunction(() => document.querySelector('[aria-label="Filter hold, while held"]')?.getAttribute('aria-pressed') === 'true', null, T);
      const captured = await filterPad.evaluate((el) => el.hasPointerCapture(1));
      check('held: holding Filter presses the pad, with the pointer captured', captured);
      check('held: the Filter heading says held', (await filterLegend()) === 'Filter · held', await filterLegend());
      check('held: the Cutoff knob still shows its base value', (await shown('Cutoff')) === baseCutoff, `${baseCutoff} vs ${await shown('Cutoff')}`);
      check('held: Release FX is enabled while something is held', await releaseFx.isEnabled());
      await page.mouse.move(f.x + 220, f.y - 160);
      check('held: sliding off the pad keeps it held', (await filterPad.getAttribute('aria-pressed')) === 'true');
      await page.mouse.up();
      await page.waitForFunction(() => document.querySelector('[aria-label="Filter hold, while held"]')?.getAttribute('aria-pressed') === 'false', null, T);
      check('held: letting go releases it', (await filterLegend()) === 'Filter' && (await releaseFx.isDisabled()));

      // Held Echo, then the window loses focus: released.
      const e = await center(echoPad);
      await page.mouse.move(e.x, e.y);
      await page.mouse.down();
      await page.waitForFunction(() => document.querySelector('[aria-label="Echo throw, while held"]')?.getAttribute('aria-pressed') === 'true', null, T);
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      await page.waitForFunction(() => document.querySelector('[aria-label="Echo throw, while held"]')?.getAttribute('aria-pressed') === 'false', null, T);
      check('held: the window losing focus releases a held Echo', await releaseFx.isDisabled());
      await page.mouse.up();

      // Echo and Loop together (Night 21: Echo now leads the Loop row). A finger holds
      // Echo while the mouse picks a loop length; the loop latches and Echo stays held,
      // and letting go of Echo leaves the loop on.
      {
        const loopLabel = () => page.locator('.deck-foot .segmented-block').first().textContent();
        const at = await center(echoPad);
        await page.evaluate(() => document.activeElement?.blur());
        await touch('touchStart', at);
        await page.waitForFunction(() => document.querySelector('[aria-label="Echo throw, while held"]')?.getAttribute('aria-pressed') === 'true', null, T);
        await page.getByRole('button', { name: 'Loop 2 bars' }).click();
        const both = (await echoPad.getAttribute('aria-pressed')) === 'true'
          && (await page.getByRole('button', { name: 'Loop 2 bars' }).getAttribute('aria-pressed')) === 'true';
        check('held: Echo stays held while a loop length is picked', both, await loopLabel());
        await touch('touchEnd', at);
        await page.waitForFunction(() => document.querySelector('[aria-label="Echo throw, while held"]')?.getAttribute('aria-pressed') === 'false', null, T);
        check('held: letting go of Echo leaves the loop latched',
          (await page.getByRole('button', { name: 'Loop 2 bars' }).getAttribute('aria-pressed')) === 'true' && /Loop · 2 bars/.test(await loopLabel()),
          await loopLabel());
        await page.getByRole('button', { name: 'Loop 2 bars' }).click();
        check('held: picking the latched length again turns the loop off', /Loop · off/.test(await loopLabel()), await loopLabel());
      }

      // Release FX lets go while a finger still holds the pad. (The pad must not have
      // focus: a focused pad releases on blur, which would pass this for the wrong reason.)
      const touchHold = async () => {
        await page.evaluate(() => document.activeElement?.blur());
        const at = await center(filterPad);
        await touch('touchStart', at);
        await page.waitForFunction(() => document.querySelector('[aria-label="Filter hold, while held"]')?.getAttribute('aria-pressed') === 'true', null, T);
        return at;
      };
      let finger = await touchHold();
      await page.locator('body').click({ position: { x: 5, y: 600 } });
      check('held: a click elsewhere does not release a held pad', (await filterPad.getAttribute('aria-pressed')) === 'true');
      // A second finger tapping another control moves focus off the held pad. A touch
      // hold must survive that (hold Filter, tap Drop); only a keyboard hold ends on blur.
      await page.evaluate(() => {
        const pad = document.querySelector('[aria-label="Filter hold, while held"]');
        pad?.focus();
        document.querySelector('.scene-pad')?.focus();
      });
      check('held: focus moving to another control does not end a touch hold', (await filterPad.getAttribute('aria-pressed')) === 'true');
      await releaseFx.click();
      check('held: Release FX releases a held effect',
        (await filterPad.getAttribute('aria-pressed')) === 'false' && (await filterLegend()) === 'Filter' && (await releaseFx.isDisabled()));
      check('held: Release FX leaves the working mix alone', (await shown('Cutoff')) === baseCutoff, await shown('Cutoff'));
      await touch('touchEnd', finger);

      // Capture during a held Filter stores the base, not the held treatment.
      finger = await touchHold();
      const heldScroll = await page.evaluate(() => window.scrollY);
      await openMenu(0);
      await page.getByRole('button', { name: 'Capture current mix' }).click();
      const heldAtCapture = await filterPad.getAttribute('aria-pressed');
      // The mouse clicks above scrolled the page; put it back before the finger lifts,
      // or the lift lands as a tap on whatever now sits under it (a mixer channel).
      await page.evaluate((y) => window.scrollTo(0, y), heldScroll);
      await touch('touchEnd', finger);
      await page.getByRole('button', { name: 'Reset cutoff' }).click();
      await page.getByRole('radio', { name: 'Launch now' }).click();
      await pad(0).click();
      await waitState(0, 'active');
      check('held: a capture during a held Filter stores the base Cutoff',
        heldAtCapture === 'true' && (await shown('Cutoff')) === baseCutoff, `held ${heldAtCapture}; launched Full shows ${await shown('Cutoff')}, base ${baseCutoff}`);

      // Compare A/B on the bar: capture A, change, capture B, hear each, Exit.
      await page.getByRole('radio', { name: 'Launch on the next bar' }).click();
      const chip = (i) => page.locator('.compare-chip').nth(i);
      const chipText = async (i) => (await chip(i).textContent())?.trim();
      const waitChip = (i, text) =>
        page.waitForFunction(([n, t]) => document.querySelectorAll('.compare-chip')[n]?.textContent?.trim() === t, [i, text], T);
      const beforeCutoff = await shown('Cutoff');
      const beforeRes = await shown('Resonance');
      const namesBefore = JSON.stringify(await names());
      // Compare A/B folds into the scenes header (Night 9B): folded with nothing stored,
      // unfolded by its toggle, and held open by a capture, with a press saying why.
      const cmpToggle = page.getByRole('button', { name: 'Compare A/B' });
      check('compare: folded with nothing stored, the toolbar two rows',
        (await cmpToggle.getAttribute('aria-expanded')) === 'false' && (await page.locator('.compare-bar').count()) === 0);
      await cmpToggle.click();
      check('compare: the header toggle unfolds the row it controls',
        (await cmpToggle.getAttribute('aria-expanded')) === 'true' &&
          (await page.locator('.compare-bar').getAttribute('id')) === (await cmpToggle.getAttribute('aria-controls')));
      await page.getByRole('button', { name: 'Capture A' }).click();
      await cmpToggle.click({ force: true });
      const heldWhy = await page.locator('.scene-status').textContent();
      check('compare: a capture holds the row open, and pressing the toggle says why',
        (await cmpToggle.getAttribute('aria-disabled')) === 'true' && (await page.locator('.compare-bar').isVisible()) &&
          /stays open while comparing/.test(heldWhy ?? ''), heldWhy);
      check('compare: Capture A, and A is what is heard', (await chipText(0)) === 'A · Listening', await chipText(0));
      await page.getByRole('slider', { name: 'Cutoff' }).fill('300');
      const bCutoff = await shown('Cutoff');
      check('compare: editing after capture shows A · Modified', (await chipText(0)) === 'A · Modified', await chipText(0));
      await page.getByRole('button', { name: 'Capture B' }).click();
      check('compare: Capture B shows B · Listening',
        (await chipText(1)) === 'B · Listening' && (await chipText(0)) === 'A', `${await chipText(0)} / ${await chipText(1)}`);
      await nextBar();
      await chip(0).click();
      await waitChip(0, 'A · Queued');
      await waitChip(0, 'A · Listening');
      check('compare: listening to A lands on the bar and brings its knob back', (await shown('Cutoff')) === beforeCutoff, `${bCutoff} -> ${await shown('Cutoff')}`);
      await nextBar();
      await chip(1).click();
      await waitChip(1, 'B · Listening');
      check('compare: listening to B brings B back', (await shown('Cutoff')) === bCutoff, await shown('Cutoff'));
      await page.getByRole('slider', { name: 'Resonance' }).fill('250');
      await waitChip(1, 'B · Modified');
      await page.getByRole('button', { name: 'Update B' }).click();
      check('compare: Update B replaces B with what is playing', (await chipText(1)) === 'B · Listening', await chipText(1));
      await nextBar();
      await page.getByRole('button', { name: 'Exit comparison' }).click();
      await page.getByRole('button', { name: 'Capture A' }).waitFor(T);
      check('compare: Exit comparison brings back the mix from before Capture A',
        (await shown('Cutoff')) === beforeCutoff && (await shown('Resonance')) === beforeRes,
        `${await shown('Cutoff')} / ${await shown('Resonance')} vs ${beforeCutoff} / ${beforeRes}`);
      check('compare: the scene slots are unchanged, and Full is active again',
        JSON.stringify(await names()) === namesBefore && (await stateOf(0)) === 'active', `${(await names()).join(', ')}; Full ${await stateOf(0)}`);
      await page.getByRole('button', { name: 'Capture A' }).click();
      await page.getByRole('slider', { name: 'Cutoff' }).fill('400');
      const keptCutoff = await shown('Cutoff');
      await page.getByRole('button', { name: 'Keep current' }).click();
      check('compare: Keep current closes the comparison and keeps the mix',
        (await chipText(0)) === 'Capture A' && (await shown('Cutoff')) === keptCutoff && (await statusText()) === 'Kept the current mix',
        `${await chipText(0)} / ${await shown('Cutoff')} / ${await statusText()}`);
      // Keep current while a listen is still queued: what is heard now is kept, and the
      // queued one never lands over it.
      await page.getByRole('button', { name: 'Capture A' }).click();
      await page.getByRole('slider', { name: 'Cutoff' }).fill('600');
      await page.getByRole('button', { name: 'Capture B' }).click();
      const heardCutoff = await shown('Cutoff');
      await nextBar();
      await chip(0).click();
      await waitChip(0, 'A · Queued');
      await page.getByRole('button', { name: 'Keep current' }).click();
      await nextBar();
      await page.waitForTimeout(300);
      check('compare: Keep current with a listen queued keeps what was heard',
        (await shown('Cutoff')) === heardCutoff && (await chipText(0)) === 'Capture A',
        `${heardCutoff} -> ${await shown('Cutoff')}; ${await statusText()}`);

      // Panic with a launch queued: stopped, nothing queued, says Panic.
      await nextBar();
      await pad(3).click();
      await waitLine(3, /^Queued · Bar \d+$/);
      await page.getByRole('button', { name: 'Panic', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-playing') === 'no', null, T);
      await page.waitForTimeout(300);
      check('panic: stops playback, and the queued line clears',
        (await lineOf(3)) === '' && (await stateOf(3)) === 'available', `${await stateOf(3)} "${await lineOf(3)}"`);
      check('panic: the status line says Panic', /Panic/.test(await statusText()), await statusText());
      check('panic: Cancel remains available only if an active scene remains',
        (await cancelScene.isDisabled()) === ((await selectedScenes()) === 0));

    } catch (e) {
      check('scenes: the walk-through ran to the end', false, String(e.message).split('\n')[0]);
    }
    check('scenes: no page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // ---- Scenes with reduced motion: a queued pad holds still but still says so. --
  {
    const { page, errors } = await open(1440, 1000, { reducedMotion: 'reduce' });
    try {
      await page.getByRole('button', { name: 'Play the track' }).click();
      await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-playing') === 'yes');
      const b = await page.locator('.bar-readout .tabular-nums').textContent();
      await page.waitForFunction((was) => document.querySelector('.bar-readout .tabular-nums')?.textContent !== was, b, { timeout: 8000 });
      const drop = page.locator('.scene-slot').nth(3);
      await drop.locator('.scene-pad').click();
      await page.waitForFunction(() => /^Queued · Bar \d+$/.test(document.querySelectorAll('.scene-slot')[3]?.querySelector('.scene-line')?.textContent?.trim() ?? ''), null, { timeout: 8000 });
      const anim = await drop.locator('.scene-pad').evaluate((el) => getComputedStyle(el).animationName);
      const line = (await drop.locator('.scene-line').textContent())?.trim();
      check('reduced motion: a queued pad does not animate', anim === 'none', anim);
      check('reduced motion: it still says Queued · Bar N', /^Queued · Bar \d+$/.test(line ?? ''), line);
    } catch (e) {
      check('reduced motion: the walk-through ran to the end', false, String(e.message).split('\n')[0]);
    }
    check('reduced motion: no page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // ---- Scenes during an auto-mix: launching waits, and says so. ----------------
  {
    const { page, errors } = await open(1440, 1000);
    try {
      // Night 11B: "Panic abandons the mix" fails only in the full suite. Keep a trail
      // of what crosses the worklet port (messages sent, telemetry and mixEnd
      // received) so a failure says which half failed and what happened after Panic.
      await page.addInitScript(() => {
        const trail = (window.__MIX_TRAIL__ = { sent: [], got: [], last: null });
        const t0 = performance.now();
        const at = () => Math.round(performance.now() - t0);
        const post = MessagePort.prototype.postMessage;
        MessagePort.prototype.postMessage = function (message, ...rest) {
          const type = message && typeof message === 'object' ? message.type : typeof message;
          if (type && !['volume', 'send'].includes(type)) trail.sent.push([at(), type, message?.action ?? message?.deck ?? '']);
          return post.call(this, message, ...rest);
        };
        const desc = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage');
        Object.defineProperty(MessagePort.prototype, 'onmessage', {
          configurable: true,
          get() { return desc.get.call(this); },
          set(handler) {
            desc.set.call(this, handler && ((e) => {
              const m = e.data;
              if (m?.type === 'telemetry') {
                const f = m.frame;
                const now = { playing: f[9] === 1, deck: f[10] === 0 ? 'a' : 'b', mixing: f[11] === 1, step: f[8] };
                const was = trail.last;
                if (!was || was.playing !== now.playing || was.deck !== now.deck || was.mixing !== now.mixing) trail.got.push([at(), 'telemetry', JSON.stringify(now)]);
                trail.last = now;
              } else if (m?.type && m.type !== 'sceneEvents') trail.got.push([at(), m.type, m.deck ?? '']);
              return handler.call(this, e);
            }));
          },
        });
      });
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('.scene-slot');
      await page.getByRole('button', { name: 'Play the track' }).click();
      await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-playing') === 'yes');
      await page.getByRole('button', { name: 'Compare A/B' }).click();
      await page.getByRole('button', { name: 'Capture A' }).click();
      await page.getByRole('button', { name: /^Auto mix/ }).click();
      await page.waitForFunction(() => document.querySelector('.scene-pad')?.disabled === true, null, { timeout: 8000 });
      const lines = (await page.locator('.scene-line').allTextContents()).map((t) => t.trim());
      const padsOff = await page.locator('.scene-pad').evaluateAll((els) => els.every((el) => el.disabled));
      check('mixing: every scene pad is disabled and says Available after mix',
        padsOff && lines.every((t) => t === 'Available after mix'), lines.join(' | '));
      const chipA = page.locator('.compare-chip').nth(0);
      check('mixing: Compare listen and Exit are disabled, and say why',
        (await chipA.isDisabled()) && (await chipA.getAttribute('title')) === 'Available after mix' &&
          (await page.getByRole('button', { name: 'Exit comparison' }).isDisabled()));
      const fill = page.locator('.fill-button');
      check('mixing: Fill is disabled, and says why',
        (await fill.isDisabled()) && (await fill.getAttribute('title')) === 'Available after mix', await fill.getAttribute('title'));
      // A press (a touch user's only way to ask: there is no tooltip) says it in the status line.
      await fill.click({ force: true });
      const fillWhy = (await page.locator('.scene-status').textContent())?.trim();
      check('mixing: pressing Fill says why in the status line', fillWhy === 'Fill: Available after mix', fillWhy);
      await page.locator('body').click({ position: { x: 5, y: 600 } });
      await page.keyboard.press('Shift+Digit2');
      await page.waitForTimeout(200);
      check('mixing: Shift+2 launches nothing', (await page.locator('.scene-slot').nth(1).getAttribute('data-state')) === 'unavailable');
      const filterPad = page.getByRole('button', { name: 'Filter hold, while held' });
      await filterPad.scrollIntoViewIfNeeded();
      const fb = await filterPad.boundingBox();
      await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(200);
      check('mixing: a held effect is refused', (await filterPad.getAttribute('aria-pressed')) !== 'true');
      const refusedStatus = await page.locator('.scene-status').textContent();
      check('mixing: the refused effect explains when it is available', /available after mix/i.test(refusedStatus), refusedStatus);
      await page.mouse.up();
      const panicAt = await page.evaluate(() => {
        const t = window.__MIX_TRAIL__;
        return t ? t.sent.length : 0;
      });
      await page.getByRole('button', { name: 'Panic', exact: true }).click();
      // The pads come back at once; playback reports stopped on the next telemetry
      // frame. Wait for both rather than reading the second straight after the first.
      await page.waitForFunction(
        () => document.querySelector('.scene-pad')?.disabled === false &&
          document.querySelector('.app')?.getAttribute('data-playing') === 'no',
        null,
        { timeout: 8000 },
      ).catch(() => {});
      const afterPanic = await page.evaluate((from) => {
        const t = window.__MIX_TRAIL__;
        return {
          playing: document.querySelector('.app')?.getAttribute('data-playing'),
          padsOn: [...document.querySelectorAll('.scene-pad')].map((el) => (el.disabled ? 0 : 1)).join(''),
          lines: [...document.querySelectorAll('.scene-line')].map((el) => el.textContent?.trim()).join(' | '),
          status: document.querySelector('.scene-status')?.textContent?.trim(),
          liveWave: [...document.querySelectorAll('.deck-wave')].map((el) => el.getAttribute('data-live')).join(','),
          telemetry: t?.last,
          sentAfterPanic: t?.sent.slice(Math.max(0, from - 2)),
          got: t?.got.slice(-8),
        };
      }, panicAt);
      const panicOk = afterPanic.playing === 'no' && !afterPanic.padsOn.includes('0');
      check('mixing: Panic abandons the mix and the pads come back', panicOk, panicOk ? '' : JSON.stringify(afterPanic));
    } catch (e) {
      check('mixing: the walk-through ran to the end', false, String(e.message).split('\n')[0]);
    }
    check('mixing: no page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // ---- Panic against a stale telemetry frame (Night 12). -------------------------
  // A frame the worklet posted just before it handled Panic can be read just after
  // the host applied Panic. It said "playing", and if the audio thread then stalled
  // nothing corrected it: the transport read playing after Panic. Forced here: hold
  // the last frame before Panic, drop every later one (a stalled render thread with
  // the context still running), deliver the held frame after Panic, and read it.
  {
    const { page, errors } = await open(1440, 1000);
    try {
      await page.addInitScript(() => {
        const tel = (window.__STALE_TEL__ = { mode: 'pass', deliver: null });
        const desc = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage');
        Object.defineProperty(MessagePort.prototype, 'onmessage', {
          configurable: true,
          get() { return desc.get.call(this); },
          set(handler) {
            desc.set.call(this, handler && ((e) => {
              if (e.data?.type === 'telemetry' && tel.mode !== 'pass') {
                if (tel.mode === 'hold' && e.data.frame[9] === 1) tel.deliver = () => handler.call(this, e);
                return;
              }
              return handler.call(this, e);
            }));
          },
        });
      });
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('article.stem');
      const playing = () => page.locator('.app').getAttribute('data-playing');
      const waitPlaying = (want) => page.waitForFunction((w) => document.querySelector('.app')?.getAttribute('data-playing') === w, want, { timeout: 5000 });
      await page.getByRole('button', { name: 'Play the track' }).click();
      await waitPlaying('yes');
      // Keep the newest frame that says playing, then let none through.
      await page.evaluate(() => { window.__STALE_TEL__.mode = 'hold'; });
      await page.waitForFunction(() => window.__STALE_TEL__.deliver !== null, null, { timeout: 5000 });
      await page.evaluate(() => { window.__STALE_TEL__.mode = 'drop'; });
      await page.getByRole('button', { name: 'Panic', exact: true }).click();
      await waitPlaying('no');
      await page.evaluate(() => window.__STALE_TEL__.deliver());
      // Not a wait for something to change: nothing should, and a second is ~30
      // frames' worth of time in which none arrive.
      await page.waitForTimeout(1000);
      const after = await playing();
      check('stale telemetry: a frame from before Panic, read after it, does not say playing again', after === 'no', after);
      await page.evaluate(() => { window.__STALE_TEL__.mode = 'pass'; });
      await page.waitForTimeout(300);
      check('stale telemetry: frames after Panic still say stopped', (await playing()) === 'no');
      // Play sets "playing" itself; the bar readout shows and moves only on telemetry,
      // so it moving shows current frames are taken.
      await page.getByRole('button', { name: 'Play the track' }).click();
      const readout = () => page.evaluate(() => document.querySelector('.bar-readout .tabular-nums')?.textContent ?? null);
      const shown = await page.waitForFunction(() => Boolean(document.querySelector('.bar-readout .tabular-nums')?.textContent), null, { timeout: 8000 })
        .then(() => true, () => false);
      const bar = await readout();
      const moved = shown && await page.waitForFunction((was) => document.querySelector('.bar-readout .tabular-nums')?.textContent !== was, bar, { timeout: 8000 })
        .then(() => true, () => false);
      check('stale telemetry: after Panic, Play plays and the playhead moves (current frames are taken)', moved && (await playing()) === 'yes', `${bar} -> ${await readout()}`);
    } catch (e) {
      check('stale telemetry: the walk-through ran to the end', false, String(e.message).split('\n')[0]);
    }
    check('stale telemetry: no page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // ---- A stalled audio thread says so (Night 12 parking lot). -------------------
  // The render thread stops calling `process` with the context still running: no
  // telemetry arrives. Forced by dropping every frame on the page while playing.
  {
    const { page, errors } = await open(1440, 1000);
    try {
      await page.addInitScript(() => {
        const tel = (window.__STALL_TEL__ = { drop: false });
        const desc = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage');
        Object.defineProperty(MessagePort.prototype, 'onmessage', {
          configurable: true,
          get() { return desc.get.call(this); },
          set(handler) {
            desc.set.call(this, handler && ((e) => (e.data?.type === 'telemetry' && tel.drop ? undefined : handler.call(this, e))));
          },
        });
      });
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('article.stem');
      const banner = page.locator('.audio-error[data-stalled]');
      await page.getByRole('button', { name: 'Play the track' }).click();
      await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-playing') === 'yes', null, { timeout: 5000 });
      // Frames flowing: two seconds, more than the stall time, with no word.
      await page.waitForTimeout(2000);
      check('stall: playing with telemetry flowing says nothing', (await banner.count()) === 0);
      const t0 = Date.now();
      await page.evaluate(() => { window.__STALL_TEL__.drop = true; });
      const said = await banner.waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false);
      const took = Date.now() - t0;
      check('stall: no telemetry while playing says "Audio has stalled"', said && /Audio has stalled/.test((await banner.textContent()) ?? ''), `${took} ms`);
      check('stall: not before the stall time (1.5 s)', took >= 1400, `${took} ms`);
      check('stall: it is an alert, with no Resume button', (await banner.getAttribute('role')) === 'alert' && (await banner.locator('button').count()) === 0);
      check('stall: the transport still reads playing (said, not acted on)', (await page.locator('.app').getAttribute('data-playing')) === 'yes');
      await page.evaluate(() => { window.__STALL_TEL__.drop = false; });
      const gone = await banner.waitFor({ state: 'detached', timeout: 2000 }).then(() => true, () => false);
      check('stall: frames again clear it', gone);
      await page.getByRole('button', { name: 'Stop the track', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-playing') === 'no', null, { timeout: 5000 });
      // A few frames after Stop, so the last one taken says stopped.
      await page.waitForTimeout(300);
      await page.evaluate(() => { window.__STALL_TEL__.drop = true; });
      await page.waitForTimeout(2500);
      check('stall: stopped, missing frames say nothing', (await banner.count()) === 0);
      await page.evaluate(() => { window.__STALL_TEL__.drop = false; });
    } catch (e) {
      check('stall: the walk-through ran to the end', false, String(e.message).split('\n')[0]);
    }
    check('stall: no page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  }

  // ---- Rise (Night 7 timed builds), the rest of the contract: tools/verify-ui-rise.mjs.
  if (runs('rise')) await riseChecks({ open, check });

  // ---- Fills (Night 8: Fill at, Fill → Drop, Rise + Fill, prefs): tools/verify-ui-fills.mjs.
  if (runs('fills')) await fillChecks({ open, check });

  // ---- Beat Repeat (Night 10: the held pad, its releases, the division pref): tools/verify-ui-repeat.mjs.
  if (runs('repeat')) await repeatChecks({ open, check });

  // ---- Performance recording (docs/PERFORMANCE_EVENTS.md): tools/verify-ui-recording.mjs.
  if (runs('recording')) await recordingChecks({ open, check });

  // ---- The take's events drawer and Fill length's place (Night 11): tools/verify-ui-drawer.mjs.
  if (runs('drawer')) await drawerChecks({ open, check });

  // ---- The take as a timeline (Night 11B): tools/verify-ui-arrangement.mjs.
  if (runs('arrangement')) await arrangementChecks({ open, check });

  // ---- Exporting the arrangement (Night 14): tools/verify-ui-export.mjs.
  if (runs('export')) await exportChecks({ open, check });

  if (runs('layout')) {
  // ---- Tablet: the library is an overlay opened from the transport. -----------
  {
    const { page } = await open(1024, 768);
    check('tablet: the library starts hidden', !(await visible(page, '#library')));
    await page.getByRole('button', { name: 'Open the library' }).click();
    await page.waitForTimeout(300);
    check('tablet: the transport opens the library', await visible(page, '#library'));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check('tablet: Escape closes the library', !(await visible(page, '#library')));
    await page.close();
  }

  // ---- Density, reach and the text floor. ---------------------------------------
  // Rendered text under 11px, ignoring visually hidden text and words collapsed to 0.
  const smallText = (page) =>
    page.evaluate(() => {
      const found = new Set();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const el = node.parentElement;
        if (!node.textContent.trim() || !el || el.closest('.sr-only, dialog:not([open]), [hidden]')) continue;
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (box.width <= 1 || box.height <= 1 || style.visibility === 'hidden') continue;
        const size = parseFloat(style.fontSize);
        if (size > 0 && size < 11) found.add(`${size}px ${el.className || el.tagName} "${node.textContent.trim().slice(0, 16)}"`);
      }
      return [...found];
    });
  const inView = (page, selector) =>
    page.evaluate((sel) => {
      const b = document.querySelector(sel)?.getBoundingClientRect();
      return Boolean(b && b.width && b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth);
    }, selector);

  {
    // Compact density is the default for a mouse on a desktop-sized window.
    const { page } = await open(1440, 900);
    check('1440x900: Panic is on screen without scrolling', await inView(page, '.panic-button'));
    const mixer = await page.evaluate(() => {
      const bank = document.querySelector('.mixer-bank').getBoundingClientRect();
      const reset = Math.max(...[...document.querySelectorAll('.channel-reset')].map((el) => el.getBoundingClientRect().bottom));
      return { bottom: Math.round(Math.max(bank.bottom, reset)), height: innerHeight };
    });
    check('1440x900: the whole mixer, Reset row included, is above the fold', mixer.bottom <= mixer.height, `bottom at ${mixer.bottom}px`);
    // Compact must not shrink a mouse target below 24px.
    const compactTargets = await page.evaluate(() =>
      ['.channel-actions .stem-badge', '.stems-toolbar .segment', '.track-badge', '.fav', '.panic-button', '.play']
        .flatMap((sel) => [...document.querySelectorAll(sel)].map((el) => ({ sel, b: el.getBoundingClientRect() })))
        .filter(({ b }) => b.width && (b.height < 24 || b.width < 24))
        .map(({ sel, b }) => `${sel} ${Math.round(b.width)}x${Math.round(b.height)}`),
    );
    check('1440x900: compact targets stay at least 24px', compactTargets.length === 0, compactTargets.join(', '));
    let small = await smallText(page);
    check('1440x900: no rendered text under 11px', small.length === 0, small.join('; '));
    await page.getByRole('button', { name: 'Edit patterns' }).click();
    await page.locator('#pattern-drawer').waitFor({ state: 'visible' });
    small = await smallText(page);
    check('1440x900 patterns open: no rendered text under 11px', small.length === 0, small.join('; '));
    await page.close();
  }

  for (const width of [1179, 960, 900]) {
    const { page } = await open(width, 800);
    check(`${width}px: Panic is on screen without scrolling`, await inView(page, '.panic-button'));
    const small = await smallText(page);
    check(`${width}px: no rendered text under 11px`, small.length === 0, small.join('; '));
    await page.close();
  }

  {
    const { page } = await open(390, 844, { hasTouch: true, isMobile: true });
    check('390x844: Panic is on screen without scrolling', await inView(page, '.panic-button'));
    const small = await smallText(page);
    check('390x844: no rendered text under 11px', small.length === 0, small.join('; '));
    const targets = await page.evaluate(() => {
      const groups = {
        Panic: '.panic-button',
        'Release FX': '.deck-safety .text-button',
        'Loop segments': '.deck-panel .segment',
        'library toggle': '.transport-brand .icon-button',
        'fader readouts': '.vfader-readout',
        // The finger's grab area, and the range a screen reader's touch lands on (Night 21:
        // that one was the rail column's 35px).
        'fader grab areas': '.vfader-body',
        'fader controls': '.vfader-input',
        'Hold FX and Echo pads': '.deck-panel .hold-fx .pad, .deck-panel .deck-foot .pad',
        'scene options': '.scene-menu-button',
        'stem selection': '.stems-toolbar .segment',
      };
      return Object.entries(groups).map(([name, sel]) => {
        const boxes = [...document.querySelectorAll(sel)].map((el) => el.getBoundingClientRect()).filter((b) => b.width);
        return { name, n: boxes.length, min: boxes.length ? Math.round(Math.min(...boxes.map((b) => Math.min(b.width, b.height)))) : 0 };
      });
    });
    for (const t of targets) check(`390x844: ${t.name} targets are at least 44px`, t.n > 0 && t.min >= 44, `${t.n} found, smallest ${t.min}px`);
    // The short stem-selection labels stay on one line, and keep their full names.
    const lines = await page.evaluate(() =>
      [...document.querySelectorAll('.stems-toolbar .segment')].map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].filter((r) => r.width).map((r) => Math.round(r.top))).size;
      }),
    );
    check('390x844: stem selection labels are one line each', lines.every((n) => n === 1), lines.join(','));
    check('390x844: stem selection keeps its full names',
      (await page.getByRole('button', { name: 'Drums only', exact: true }).count()) === 1);
    await page.locator('.save-status').click();
    const dialogButtons = await page.evaluate(() =>
      [...document.querySelectorAll('.project-dialog button')].filter((el) => el.getBoundingClientRect().width).map((el) => Math.round(el.getBoundingClientRect().height)),
    );
    check('390x844: project dialog buttons are at least 44px', dialogButtons.length > 0 && Math.min(...dialogButtons) >= 44, dialogButtons.join(','));
    await page.close();
  }

  // ---- Deck rows (Night 21): Echo leads the Loop row; Filter, Repeat, its division
  // and Release FX keep the Hold FX row. One Echo pad, reading order = Tab order, nothing
  // clipped, every width.
  for (const [width, height, extra] of [
    [1440, 900, {}], [1280, 720, {}], [1024, 768, {}], [900, 800, {}],
    [390, 844, { hasTouch: true, isMobile: true }], [360, 780, { hasTouch: true, isMobile: true }],
    [844, 390, { hasTouch: true, isMobile: true }],
  ]) {
    const { page, errors } = await open(width, height, extra);
    const tag = `${width}x${height}`;
    const deck = page.locator('.deck-panel');
    if (!(await deck.isVisible())) await page.getByRole('tab', { name: /perform/i }).first().click().catch(() => {});
    await deck.scrollIntoViewIfNeeded();
    const d = await page.evaluate(() => {
      const box = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height }; };
      const name = (el) => el.getAttribute('aria-label') || el.textContent.trim();
      const hold = document.querySelector('.deck-panel .hold-fx');
      const foot = document.querySelector('.deck-panel .deck-foot');
      const echo = [...document.querySelectorAll('[aria-label="Echo throw, while held"]')];
      const loops = [...foot.querySelectorAll('button')].filter((el) => /^Loop /.test(name(el)));
      const panel = box(document.querySelector('.deck-panel'));
      const controls = [...document.querySelectorAll('.deck-panel .deck-pads button')].filter((el) => el.getBoundingClientRect().width);
      const order = [];
      for (let i = 1; i < controls.length; i++) {
        const a = box(controls[i - 1]), b = box(controls[i]);
        const below = b.t >= a.b - 1;
        const sameLineAfter = Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0 && b.l >= a.r - 1;
        if (!below && !sameLineAfter) order.push(`${name(controls[i - 1])} -> ${name(controls[i])}`);
      }
      return {
        echoes: echo.length,
        echoInFoot: echo.length === 1 && foot.contains(echo[0]),
        hold: [...hold.querySelectorAll('button')].map(name),
        echo: echo[0] && box(echo[0]),
        loop: loops.map(box),
        loopNames: loops.map(name),
        clipped: controls.filter((el) => { const b = box(el); return b.l < panel.l - 0.5 || b.r > panel.r + 0.5; }).map(name),
        order,
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        stacked: getComputedStyle(foot).gridTemplateColumns.split(' ').length === 3,
        smallest: Math.round(Math.min(...controls.map((el) => { const b = el.getBoundingClientRect(); return Math.min(b.width, b.height); }))),
      };
    });
    check(`deck ${tag}: one Echo pad, in the Loop row`, d.echoes === 1 && d.echoInFoot, `${d.echoes} found`);
    check(`deck ${tag}: the Hold FX row is Filter, Repeat, its three divisions and Release FX`,
      JSON.stringify(d.hold) === JSON.stringify(['Filter hold, while held', 'Beat repeat, while held', 'Repeat every quarter note', 'Repeat every eighth note', 'Repeat every sixteenth note', 'Release FX']),
      d.hold.join(', '));
    check(`deck ${tag}: all five loop lengths, after Echo`,
      JSON.stringify(d.loopNames) === JSON.stringify(['Loop 1 bar', 'Loop 2 bars', 'Loop 4 bars', 'Loop 8 bars', 'Loop 16 bars']), d.loopNames.join(', '));
    check(`deck ${tag}: ${d.stacked ? 'Echo sits right above the loop lengths' : 'Echo and the loop lengths share a row, bottoms level'}`,
      d.stacked
        ? d.echo.b <= d.loop[0].t && d.loop[0].t - d.echo.b < 48 && Math.abs(d.echo.l - d.loop[0].l) < 1
        : Math.abs(d.echo.b - d.loop[0].b) <= 1 && d.echo.r <= d.loop[0].l,
      JSON.stringify({ echo: d.echo, loop: d.loop[0] }));
    check(`deck ${tag}: reading order is Tab order`, d.order.length === 0, d.order.join('; '));
    check(`deck ${tag}: nothing clipped or wider than the page`, d.clipped.length === 0 && d.overflowX <= 0, `${d.clipped.join(', ')} overflow ${d.overflowX}`);
    check(`deck ${tag}: every deck control is at least ${extra.isMobile ? 44 : 24}px`, d.smallest >= (extra.isMobile ? 44 : 24), `${d.smallest}px`);
    check(`deck ${tag}: no page errors`, errors.length === 0, errors.join('; '));
    await page.close();
  }

  // ---- Responsive (Night 8): the narrow desktop tiers and short windows. ---------
  // Scenes toolbar, mouse: Switch on, Rise's 2 · 4 · 8 (with Finish with Fill) and Cancel
  // share one row at every compact width, including the stacked tier around 1180px, and
  // choosing Rise never adds a row, even with Fill's widest label. Since Night 8 the Drum
  // fill sits on the fill row under it (tools/verify-ui-fills.mjs measures that row).
  for (const width of [1440, 1280, 1279, 1200, 1180, 1100, 1024, 960, 900]) {
    const { page } = await open(width, 900);
    const toolbar = () => page.evaluate(() => {
      const bar = document.querySelector('.scene-toolbar');
      const top = (sel) => bar.querySelector(sel)?.getBoundingClientRect().top;
      const switchOn = top(':scope > .segmented-block');
      const rows = [':scope > .segmented-block', '.scene-build-bars', '.scene-strip-actions'].map(top).filter((t) => t !== undefined);
      return { h: Math.round(bar.getBoundingClientRect().height * 10) / 10, oneRow: rows.every((t) => Math.abs(t - switchOn) < 3) };
    });
    const off = await toolbar();
    await page.getByRole('radio', { name: 'Rise into the scene over several bars' }).click();
    const on = await toolbar();
    const widest = await page.evaluate(() => {
      const fill = document.querySelector('.fill-button');
      const was = fill.textContent;
      fill.textContent = 'Fill · Bar 16';
      const bar = document.querySelector('.scene-toolbar');
      const h = bar.getBoundingClientRect().height;
      fill.textContent = was;
      return Math.round(h * 10) / 10;
    });
    check(`${width}px: Switch on, Rise bars and Cancel share one row`, off.oneRow && on.oneRow, `off ${off.oneRow}, on ${on.oneRow}`);
    check(`${width}px: choosing Rise adds no row to the scenes toolbar`, on.h === off.h && widest === off.h, `${off.h}px, ${on.h}px with Rise, ${widest}px with "Fill · Bar 16"`);
    await page.close();
  }

  // Inspector, mouse: the master rack fits the window with nothing to scroll, at rest
  // (Output folded) and on a stem, down to 1366 x 640. It fits with Output open too,
  // except below 680px tall, where Output stays an opt-in scroll. Knobs stay 48px
  // (--knob-size, compact), 40px below 680px tall (the short-window rack).
  for (const [w, h] of [[1440, 900], [1366, 640], [1280, 800], [1180, 800], [1024, 768]]) {
    const { page } = await open(w, h);
    const fit = () => page.evaluate(() => {
      const el = document.querySelector('.inspector');
      return { client: el.clientHeight, scroll: el.scrollHeight };
    });
    const dials = await page.evaluate(() =>
      [...document.querySelectorAll('.inspector .knob-dial')]
        .filter((d) => d.getClientRects().length > 0) // Output's folded knobs are not rendered
        .map((d) => `${Math.round(d.getBoundingClientRect().width)}x${Math.round(d.getBoundingClientRect().height)}`));
    const dial = h < 680 ? '40x40' : '48x48';
    check(`${w}x${h}: inspector knobs are ${dial.split('x')[0]}px`, dials.length > 0 && dials.every((d) => d === dial), [...new Set(dials)].join(', '));
    const master = await fit();
    check(`${w}x${h}: the master rack fits without scrolling`, master.scroll <= master.client, `${master.scroll}px of content in ${master.client}px`);
    if (h >= 680) {
      await page.locator('.inspector-fold-toggle').click();
      const open = await fit();
      check(`${w}x${h}: the master rack fits with Output open`, open.scroll <= open.client, `${open.scroll}px of content in ${open.client}px`);
      await page.locator('.inspector-fold-toggle').click();
    }
    await page.getByRole('button', { name: 'Inspect Lead' }).click();
    const stem = await fit();
    check(`${w}x${h}: a stem's controls fit without scrolling`, stem.scroll <= stem.client, `${stem.scroll}px of content in ${stem.client}px`);
    await page.close();
  }

  // Pattern drawer: its body holds the canvas, selection, actions and message line with
  // nothing to scroll at rest, down to a 640px-tall window, and the transport stays in view.
  for (const [w, h] of [[1440, 900], [1366, 640], [1280, 720], [1024, 768]]) {
    const { page } = await open(w, h);
    await page.getByRole('button', { name: 'Edit patterns' }).click();
    await page.locator('#pattern-drawer').waitFor({ state: 'visible' });
    await page.waitForTimeout(250);
    const d = await page.evaluate(() => {
      const body = document.querySelector('#pattern-drawer .editor-body');
      return {
        client: body.clientHeight,
        scroll: body.scrollHeight,
        drawerTop: Math.round(document.querySelector('#pattern-drawer').getBoundingClientRect().top),
        transportBottom: Math.round(document.querySelector('.transport').getBoundingClientRect().bottom),
      };
    });
    check(`${w}x${h}: the drawer body does not scroll at rest`, d.scroll <= d.client, `${d.scroll}px of content in ${d.client}px`);
    check(`${w}x${h}: the transport stays above the open drawer`, d.drawerTop >= d.transportBottom, `drawer at ${d.drawerTop}px, transport ends at ${d.transportBottom}px`);
    await page.close();
  }

  // Output's fold is remembered per viewer; folded when nothing is stored.
  {
    const { page } = await open(1440, 900);
    const toggle = page.locator('.inspector-fold-toggle');
    const expanded = () => toggle.getAttribute('aria-expanded');
    check('Output starts folded with nothing stored', (await expanded()) === 'false');
    await toggle.click();
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('article.stem');
    check('an opened Output stays open after a reload',
      (await expanded()) === 'true' && (await page.getByRole('slider', { name: 'Width' }).isVisible()));
    await toggle.click();
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('article.stem');
    check('a folded Output stays folded after a reload', (await expanded()) === 'false');
    await page.close();
  }

  // 375px phone: no sideways scrolling in any view, with the sheet open or Rise on, and
  // every button a thumb presses is at least 44px both ways.
  for (const h of [667, 812]) {
    const { page } = await open(375, h, { hasTouch: true, isMobile: true });
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth);
    const under44 = (scope) => page.evaluate((sc) =>
      [...document.querySelectorAll(`${sc} button, ${sc} [role="button"]`)]
        .map((el) => ({ el, b: el.getBoundingClientRect() }))
        .filter(({ el, b }) => b.width > 1 && b.height > 1 && !el.closest('.sr-only, [hidden]') &&
          getComputedStyle(el).visibility !== 'hidden' && (b.width < 44 || b.height < 44))
        .map(({ el, b }) => `${String(el.className).split(' ')[0] || el.tagName} ${Math.round(b.width)}x${Math.round(b.height)}`), scope);
    for (const view of ['Perform', 'Mix', 'Edit']) {
      await page.getByRole('button', { name: view, exact: true }).click();
      await page.waitForTimeout(150);
      check(`375x${h} ${view}: no horizontal scroll`, (await wide()) <= 375, `${await wide()}px`);
      if (view !== 'Edit') {
        const small = [...new Set(await under44('.workspace'))];
        check(`375x${h} ${view}: buttons are at least 44px`, small.length === 0, small.join(', '));
      }
    }
    await page.getByRole('button', { name: 'Perform', exact: true }).click();
    await page.getByRole('radio', { name: 'Rise into the scene over several bars' }).click();
    check(`375x${h}: Rise on, no horizontal scroll`, (await wide()) <= 375, `${await wide()}px`);
    await page.getByRole('button', { name: 'Show the inspector' }).click();
    await page.waitForTimeout(300);
    check(`375x${h}: inspector sheet open, no horizontal scroll`, (await wide()) <= 375, `${await wide()}px`);
    const head = [...new Set(await under44('.inspector-head'))];
    check(`375x${h}: the sheet's tabs and drag setting are at least 44px`, head.length === 0, head.join(', '));
    await page.close();
  }

  // ---- Phone: one view at a time. --------------------------------------------
  {
    const { page } = await open(390, 844, { hasTouch: true, isMobile: true });
    const panels = async () => ({
      decks: await visible(page, '.deck-panel'),
      stems: await visible(page, '.stems-panel'),
      inspector: await visible(page, '.inspector'),
      drawer: await visible(page, '#pattern-drawer'),
    });
    let p = await panels();
    check('phone Perform: deck and stems, no inspector', p.decks && p.stems && !p.inspector && !p.drawer, JSON.stringify(p));
    await page.getByRole('button', { name: 'Mix', exact: true }).click();
    p = await panels();
    check('phone Mix: stems, no deck, inspector waits for its button', !p.decks && p.stems && !p.inspector && !p.drawer, JSON.stringify(p));
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    p = await panels();
    check('phone Edit: pattern only', !p.decks && !p.stems && !p.inspector && p.drawer, JSON.stringify(p));
    await page.getByRole('button', { name: 'Perform', exact: true }).click();
    await page.waitForTimeout(100);

    // The knobs live in a sheet from the right, opened like the library.
    const knobsButton = page.locator('.transport .inspector-toggle');
    const kb = await knobsButton.boundingBox();
    check('phone: the inspector button is in the bar at 44px', Boolean(kb && kb.width >= 44 && kb.height >= 44 && kb.x + kb.width <= 390), JSON.stringify(kb));
    await page.getByRole('button', { name: 'Show the inspector' }).click();
    await page.waitForTimeout(300);
    const sheet = await page.locator('.inspector').boundingBox();
    check('phone: the inspector opens over Perform', await visible(page, '.inspector'));
    check('phone: the inspector sheet fits the screen', Boolean(sheet && sheet.x >= 0 && sheet.x + sheet.width <= 390 && sheet.y >= 0), JSON.stringify(sheet));
    // Edit left it on the stem's tab; the master rack is one tap away.
    await page.locator('.inspector').getByText('Master', { exact: true }).click();
    const sheetKnobs = await page.locator('.inspector .knob').count();
    check('phone: the sheet has the master knobs', sheetKnobs === 14, `${sheetKnobs} knobs`);
    // Night 9B: a finger's 44px on every knob value, Reset and pill in the sheet. The value
    // and Reset keep their look and take the size as a hit area, so it is measured where
    // a tap lands (elementFromPoint), 21px out from each control's center every way.
    const smallHits = await page.evaluate(() => {
      const misses = [];
      for (const el of document.querySelectorAll('.inspector .knob-value, .inspector .knob-reset, .inspector .segment')) {
        if (!el.getClientRects().length) continue;
        el.scrollIntoView({ block: 'center' });
        const b = el.getBoundingClientRect();
        const x = b.left + b.width / 2;
        const y = b.top + b.height / 2;
        const lands = [[-21, 0], [21, 0], [0, -21], [0, 21]].every(([dx, dy]) => el.contains(document.elementFromPoint(x + dx, y + dy)));
        if (!lands) misses.push(`${el.className.split(' ')[0]} ${el.getAttribute('aria-label') ?? el.textContent.trim()}`);
      }
      return misses;
    });
    check('phone: every knob value, Reset and pill in the sheet takes a 44px tap', smallHits.length === 0, smallHits.join(', '));
    const tabsBox = await page.locator('.view-tabs').boundingBox();
    check('phone: the sheet stops above the view tabs', Boolean(sheet && tabsBox && sheet.y + sheet.height <= tabsBox.y + 1), `${sheet && sheet.y + sheet.height} vs ${tabsBox && tabsBox.y}`);
    await page.getByRole('button', { name: 'Close the inspector' }).click({ position: { x: 10, y: 300 } });
    await page.waitForTimeout(300);
    check('phone: tapping outside closes the inspector', !(await visible(page, '.inspector')));
    await page.getByRole('button', { name: 'Show the inspector' }).click();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check('phone: Escape closes the inspector', !(await visible(page, '.inspector')));
    await page.getByRole('button', { name: 'Show the inspector' }).click();
    await page.getByRole('button', { name: 'Open the library' }).click();
    await page.waitForTimeout(300);
    check('phone: opening the library closes the inspector', !(await visible(page, '.inspector')) && (await visible(page, '.library-panel')));
    await page.getByRole('button', { name: 'Close the library' }).first().click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Inspect Kick' }).click();
    await page.waitForTimeout(300);
    check('phone: Inspect opens the sheet on that stem',
      (await visible(page, '.inspector')) && (await page.locator('.inspector-stem-name').textContent()) === 'Kick');
    const tabs = await page.locator('.view-tabs').boundingBox();
    check('phone: the view tabs sit at the bottom of the screen', Boolean(tabs && tabs.y + tabs.height <= 844 && tabs.y > 700));
    await page.close();
  }
  }
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log('\nAll interface checks passed.');
