/**
 * Night 11B: the Arrangement drawer, a read-only timeline of a take
 * (frontend/ui/ArrangementDrawer.tsx).
 *
 * At 1440: a take with a scene, a fill, a 2-bar Rise and a held Beat Repeat, recorded
 * through the UI; then the Timeline toggle in the Take events drawer opens the
 * arrangement (folded by default, aria-expanded, focus to its heading). Each kind is
 * in its lane; spans are as long as their onsets say; every marker sits at its onset
 * on a bar grid whose bar 1 is the first event's song bar; names read "Fill, Busy
 * beat, bar 5 beat 4"; a click inspects (describeEvent's label and song position, the
 * take bar); the arrows move between events; zoom changes the bar width and the label
 * density; Esc closes and gives focus back; the open state survives a reload.
 *
 * At 1440, 1280, 1180 and 900 with a mouse (and the 375 phone): the scenes toolbar is
 * 70px with the drawer open and closed, the page neither grows nor scrolls sideways,
 * and the drawer is inside the window; on touch, markers and zoom are 44px.
 *
 * Run by tools/verify-ui.mjs (arrangementChecks), or on its own:
 *   node tools/verify-ui-arrangement.mjs [baseUrl]
 */

import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const RT = { timeout: 30000 };
const MOUSE_TOOLBAR_MAX = 70.5;
const SPARSE = 1;
const DROP = 3;

function kit(page) {
  const pad = (i) => page.locator('.scene-slot').nth(i).locator('.scene-pad');
  const play = async () => {
    if ((await page.locator('.app').getAttribute('data-playing')) === 'yes') return;
    await page.getByRole('button', { name: 'Play the track', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-playing') === 'yes', null, RT);
  };
  const events = () => page.evaluate(() => window.__BCKGRND_RECORDING__.recording()?.events ?? []);
  const waitFor = (kind, settled = false) =>
    page.waitForFunction(([k, s]) => (window.__BCKGRND_RECORDING__.recording()?.events ?? [])
      .some((e) => e.kind === k && (!s || (e.outcome ?? e.endedBy) !== 'open')), [kind, settled], RT);
  const record = async () => {
    await page.locator('.record-toggle').click();
    await page.waitForFunction(() => window.__BCKGRND_RECORDING__.state() === 'recording', null, RT);
  };
  const openTimeline = async () => {
    const events = page.getByRole('button', { name: 'Take events', exact: true });
    if ((await events.getAttribute('aria-expanded')) !== 'true') await events.click();
    await page.getByRole('button', { name: 'Timeline', exact: true }).click();
    await page.waitForSelector('.arrangement:not([hidden])');
  };
  return { pad, play, events, waitFor, record, openTimeline };
}

const measure = (page) =>
  page.evaluate(() => {
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el || !el.getClientRects().length) return null;
      const b = el.getBoundingClientRect();
      return { x: b.left, y: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height };
    };
    return {
      pageH: document.documentElement.scrollHeight,
      pageW: document.documentElement.scrollWidth,
      toolbar: box('.scene-toolbar')?.h ?? null,
      drawer: box('.arrangement'),
    };
  });

/** Bar width as drawn: the step between bar lines, read from the custom property. */
const barPx = (page) => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.arrangement-scroll')).getPropertyValue('--bar-px')));

export async function arrangementChecks({ open, check }) {
  // ---- The walk-through at 1440 ------------------------------------------------------
  {
    const { page, errors } = await open(1440, 1000);
    const k = kit(page);
    let at = 'closed';
    try {
      check('arrangement: folded by default, nothing drawn', (await page.locator('.arrangement').isHidden())
        && (await page.evaluate(() => localStorage.getItem('bckgrnd-msc:arrangement-open'))) === null);

      at = 'record';
      await k.play();
      await k.record();
      await k.pad(SPARSE).click();
      await k.waitFor('scene');
      await page.locator('.fill-button').click();
      await k.waitFor('fill', true);
      const rise = page.getByRole('radio', { name: 'Rise into the scene over several bars' });
      if ((await rise.getAttribute('aria-checked')) !== 'true') await rise.click();
      await page.getByRole('radio', { name: 'Rise over 2 bars' }).click();
      await k.pad(DROP).click();
      await k.waitFor('rise', true);
      const repeatPad = page.getByRole('button', { name: 'Beat repeat, while held', exact: true });
      await repeatPad.scrollIntoViewIfNeeded();
      const rb = await repeatPad.boundingBox();
      await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
      await page.mouse.down();
      await k.waitFor('repeat');
      await page.waitForTimeout(600);
      await page.mouse.up();
      await k.waitFor('repeat', true);
      await page.locator('.record-toggle').click();
      await page.waitForFunction(() => window.__BCKGRND_RECORDING__.state() === 'stopped', null, RT);
      await page.evaluate(() => window.scrollTo(0, 0));

      at = 'open';
      const closed = await measure(page);
      await k.openTimeline();
      const toggle = page.getByRole('button', { name: 'Timeline', exact: true });
      const focus = await page.evaluate(() => ({ tag: document.activeElement?.tagName, inside: Boolean(document.activeElement?.closest('.arrangement')) }));
      check('arrangement: the Timeline toggle opens it (aria-expanded), focus to its heading',
        (await toggle.getAttribute('aria-expanded')) === 'true' && focus.tag === 'H2' && focus.inside
          && (await page.getByRole('region', { name: 'Arrangement', exact: true }).count()) === 1, JSON.stringify(focus));
      check('arrangement: headed Current take, and remembered as open',
        (await page.locator('.arrangement-source').textContent()) === 'Current take'
          && (await page.evaluate(() => localStorage.getItem('bckgrnd-msc:arrangement-open'))) === 'open');
      const opened = await measure(page);
      check('arrangement: open, the page is the same height and the toolbar the same 70px',
        opened.pageH === closed.pageH && opened.toolbar === closed.toolbar && opened.toolbar <= MOUSE_TOOLBAR_MAX && opened.pageW <= 1440,
        `page ${closed.pageH} -> ${opened.pageH}px, toolbar ${closed.toolbar} -> ${opened.toolbar}px`);
      check('arrangement: a bottom sheet inside the window', opened.drawer && opened.drawer.b <= 1000.5 && opened.drawer.x >= 0 && opened.drawer.r <= 1440, JSON.stringify(opened.drawer));

      at = 'lanes';
      const take = await k.events();
      const lanes = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.arrangement-lane')].map((l) =>
        [l.dataset.lane, [...l.querySelectorAll('.arrangement-marker')].map((m) => m.dataset.kind)])));
      check('arrangement: four lanes, Scenes, Fills, Rise and Repeat, and no Echo or Filter',
        JSON.stringify(Object.keys(lanes)) === '["scene","fill","rise","repeat"]', JSON.stringify(lanes));
      check('arrangement: the scene, the fill, the Rise and the repeat each in their lane',
        lanes.scene?.includes('scene') && lanes.fill?.includes('fill') && lanes.rise?.includes('rise') && lanes.repeat?.includes('repeat'), JSON.stringify(lanes));
      check('arrangement: one marker per event in the take', Object.values(lanes).flat().length === take.length, `${Object.values(lanes).flat().length} / ${take.length}`);

      // Positions: x = (onset + lead) * px per step, lead = the first event's step in its bar.
      const geo = await page.evaluate(() => {
        const pps = parseFloat(getComputedStyle(document.querySelector('.arrangement-scroll')).getPropertyValue('--step-px'));
        const track = document.querySelector('.arrangement-track').getBoundingClientRect().left;
        return {
          pps,
          markers: [...document.querySelectorAll('.arrangement-marker')].map((m) => {
            const b = m.parentElement.getBoundingClientRect();
            return { kind: m.dataset.kind, name: m.getAttribute('aria-label'), left: b.left - track, w: b.width, span: m.dataset.span === 'true' };
          }),
          bars: [...document.querySelectorAll('.arrangement-bar-number')].map((n) => n.textContent),
        };
      });
      const first = take.reduce((a, b) => (b.onset < a.onset ? b : a));
      const lead = (first.step % 16) - first.onset;
      const want = (e) => (e.onset + lead) * geo.pps;
      const byKind = (kind) => take.find((e) => e.kind === kind);
      const placedAt = (kind) => geo.markers.find((m) => m.kind === kind);
      const off = ['scene', 'fill', 'rise', 'repeat'].map((kind) => Math.abs(placedAt(kind).left - want(byKind(kind))));
      check('arrangement: every marker sits at its onset, bar 1 on the first event\'s song bar line',
        off.every((d) => d < 0.6), `off by ${off.map((d) => d.toFixed(1)).join('/')}px at ${geo.pps}px a step, lead ${lead}`);
      const spanOff = ['fill', 'rise', 'repeat'].map((kind) => Math.abs(placedAt(kind).w - (byKind(kind).endOnset - byKind(kind).onset) * geo.pps));
      check('arrangement: the fill, the Rise and the repeat are spans from onset to endOnset',
        spanOff.every((d) => d < 0.6), `off by ${spanOff.map((d) => d.toFixed(1)).join('/')}px`);
      check('arrangement: the Rise spans its 2 bars', Math.abs(placedAt('rise').w - 32 * geo.pps) < 0.6, `${placedAt('rise').w}px`);
      check('arrangement: bars are numbered 1 to N of the take', geo.bars[0] === '1' && geo.bars.length >= 3, geo.bars.join(' '));
      const names = geo.markers.map((m) => m.name);
      check('arrangement: markers are buttons named kind, what, bar and beat',
        names.every((n) => /^(Scene|Fill|Fill into|Rise|Repeat), .+, bar \d+ beat [1-4]$/.test(n)), names.join(' | '));

      at = 'inspect';
      const fillMarker = page.locator('.arrangement-marker[data-kind="fill"]').first();
      await fillMarker.click();
      const fillEvent = byKind('fill');
      const inspector = page.getByRole('region', { name: 'Selected event', exact: true });
      const said = await inspector.textContent();
      const want2 = await page.evaluate((seq) => {
        const e = window.__BCKGRND_RECORDING__.recording().events.find((x) => x.seq === seq);
        const beat = `Bar ${e.bar}.${e.beat}`;
        return { beat, pass: e.pass };
      }, fillEvent.seq);
      check('arrangement: a click selects it (aria-current) and the inspector shows it',
        (await fillMarker.getAttribute('aria-current')) === 'true' && /^Fill/.test(said) && said.includes(`Song${want2.beat}`) && /Take\s*Bar \d+\.\d/.test(said) && /Length16 steps · 1 bar/.test(said), said);
      check('arrangement: the inspector is a labeled region, not a live one',
        (await inspector.getAttribute('aria-live')) === null && (await page.locator('.arrangement-inspector [aria-live]').count()) === 0);
      await page.keyboard.press('ArrowRight');
      const next = await page.evaluate(() => ({ focus: document.activeElement?.getAttribute('aria-label'), current: document.querySelector('.arrangement-marker[aria-current="true"]')?.getAttribute('aria-label') }));
      // Time order as drawn: left edge, then lane (Scenes, Fills, Rise, Repeat).
      const laneOrder = ['scene', 'fillInto', 'fill', 'rise', 'repeat'];
      const inTime = [...geo.markers].sort((a, b) => a.left - b.left || laneOrder.indexOf(a.kind) - laneOrder.indexOf(b.kind));
      const fillName = placedAt('fill').name;
      const after = inTime[inTime.findIndex((m) => m.name === fillName) + 1]?.name;
      check('arrangement: ArrowRight moves to the next event in time, and selects it',
        next.focus === after && next.current === after, `${JSON.stringify(next)}, expected ${after}`);
      await page.keyboard.press('Home');
      const home = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
      check('arrangement: Home goes to the first event', home === inTime[0].name, `${home} / ${inTime[0].name}`);
      const tabStops = await page.locator('.arrangement-marker[tabindex="0"]').count();
      check('arrangement: the lanes are one tab stop', tabStops === 1, `${tabStops}`);

      at = 'zoom';
      const w0 = await barPx(page);
      await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
      const w1 = await barPx(page);
      await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
      await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
      const w2 = await barPx(page);
      check('arrangement: Zoom in widens a bar, Zoom out narrows it', w1 > w0 && w2 < w0, `${w0} -> ${w1} -> ${w2}px a bar`);
      const out = page.getByRole('button', { name: 'Zoom out', exact: true });
      for (let i = 0; i < 8 && (await out.getAttribute('aria-disabled')) !== 'true'; i++) await out.click();
      const dense = await page.evaluate(() => {
        const nums = [...document.querySelectorAll('.arrangement-bar-number')];
        return { px: parseFloat(getComputedStyle(document.querySelector('.arrangement-scroll')).getPropertyValue('--bar-px')), labels: nums.map((n) => n.textContent), gap: nums.length > 1 ? nums[1].getBoundingClientRect().left - nums[0].getBoundingClientRect().left : null };
      });
      // 8px a bar: labels every 4th bar (1, 5, 9...), still 32px apart.
      check('arrangement: zoomed all the way out, bar labels thin out and stay 32px apart',
        dense.px === 8 && dense.labels[0] === '1' && (dense.labels[1] === undefined || dense.labels[1] === '5') && (dense.gap === null || dense.gap >= 32)
          && (await page.getByRole('button', { name: 'Zoom out', exact: true }).getAttribute('aria-disabled')) === 'true',
        JSON.stringify(dense));
      // Ctrl + wheel over the lanes zooms in.
      const sb = await page.locator('.arrangement-scroll').boundingBox();
      await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, -100);
      await page.keyboard.up('Control');
      await page.waitForFunction((before) => parseFloat(getComputedStyle(document.querySelector('.arrangement-scroll')).getPropertyValue('--bar-px')) > before, dense.px, { timeout: 3000 }).catch(() => {});
      check('arrangement: Ctrl and the wheel zoom too', (await barPx(page)) > dense.px, `${dense.px} -> ${await barPx(page)}px`);

      at = 'Esc';
      await page.locator('.arrangement-marker').first().focus();
      await page.keyboard.press('Escape');
      check('arrangement: the first Esc deselects and keeps it open (Night 12)',
        (await page.locator('.arrangement-marker[aria-current="true"]').count()) === 0 && (await page.locator('.arrangement').isVisible()));
      await page.keyboard.press('Escape');
      await page.waitForSelector('.arrangement[hidden]', { state: 'attached' });
      check('arrangement: Esc closes it and gives focus back to the Timeline toggle',
        (await page.evaluate(() => document.activeElement?.classList.contains('timeline-toggle'))) && (await toggle.getAttribute('aria-expanded')) === 'false');
      check('arrangement: Esc closed only it, not the events drawer under it', (await page.locator('.events-drawer').isVisible()));
    } catch (e) {
      check('arrangement: the walk-through ran to the end', false, `at ${at}: ${String(e.message).split('\n').slice(0, process.env.VERIFY_VERBOSE ? 14 : 1).join(' | ')}`);
    }
    check('arrangement: no page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // ---- Night 12: the editor at 1440 ------------------------------------------------
  {
    const { page, errors } = await open(1440, 1000);
    const k = kit(page);
    const arr = page.locator('.arrangement');
    let at = 'record';
    try {
      await k.play();
      await k.record();
      await k.pad(SPARSE).click();
      await k.waitFor('scene');
      await page.locator('.fill-button').click();
      await k.waitFor('fill', true);
      const rise = page.getByRole('radio', { name: 'Rise into the scene over several bars' });
      if ((await rise.getAttribute('aria-checked')) !== 'true') await rise.click();
      await page.getByRole('radio', { name: 'Rise over 2 bars' }).click();
      await k.pad(DROP).click();
      await k.waitFor('rise', true);
      await page.locator('.record-toggle').click();
      await page.waitForFunction(() => window.__BCKGRND_RECORDING__.state() === 'stopped', null, RT);
      await page.evaluate(() => window.scrollTo(0, 0));
      const takeBefore = JSON.stringify(await page.evaluate(() => window.__BCKGRND_RECORDING__.recording()));

      at = 'arrange';
      const closed = await measure(page);
      await k.openTimeline();
      await arr.getByRole('button', { name: 'Arrange this take', exact: true }).click();
      await page.waitForSelector('.arrangement[data-source="working"] .arrangement-marker');
      const head = (await page.locator('.arrangement-head').textContent()) ?? '';
      check('editor: Arrange this take makes a working arrangement, headed "from" its take',
        /from /.test(head) && (await arr.getByRole('radio', { name: 'Edit', exact: true }).getAttribute('aria-checked')) === 'true', head);
      // The conversion's notes (what it chose: "a cancelled Rise was dropped"), quietly, when it has any.
      const status0 = (await page.locator('.arrangement-status').textContent()) ?? '';
      const notes = await page.evaluate(() => window.__BCKGRND_ARRANGEMENT__?.()?.notes ?? []);
      check('editor: the conversion notes show once, quietly, on the status line (none: nothing shown)',
        notes.length === 0 ? status0 === '' : status0 === notes.join(' · ') && (await page.locator('.arrangement-status').getAttribute('data-tone')) === 'note',
        `notes ${JSON.stringify(notes)}, status "${status0}"`);
      const opened = await measure(page);
      check('editor: editing, the page is the same height and the toolbar 70px',
        opened.pageH === closed.pageH && opened.toolbar === closed.toolbar && opened.toolbar <= MOUSE_TOOLBAR_MAX && opened.pageW <= 1440,
        `page ${closed.pageH} -> ${opened.pageH}px, toolbar ${opened.toolbar}px`);
      const lanePx = await page.evaluate(() => Math.round(document.querySelector('.arrangement-track').getBoundingClientRect().height));
      check('editor: lanes are 28 to 32px with a mouse', lanePx >= 28 && lanePx <= 32, `${lanePx}px`);

      // Where a marker is, in steps, from its left edge on the track.
      const stepOf = (kind) => page.evaluate((kd) => {
        const pps = parseFloat(getComputedStyle(document.querySelector('.arrangement-scroll')).getPropertyValue('--step-px'));
        const m = document.querySelector(`.arrangement-marker[data-kind="${kd}"]`);
        const track = m.closest('.arrangement-track').getBoundingClientRect().left;
        return Math.round((m.parentElement.getBoundingClientRect().left - track) / pps);
      }, kind);
      const count = () => page.locator('.arrangement-marker').count();
      const sceneMarker = page.locator('.arrangement-marker[data-kind="scene"]').first();

      at = 'select and drag';
      await arr.getByRole('radio', { name: 'Snap to the beat', exact: true }).click();
      await sceneMarker.click();
      check('editor: a click selects', (await sceneMarker.getAttribute('aria-current')) === 'true');
      const s0 = await stepOf('scene');
      const box = await sceneMarker.boundingBox();
      await page.mouse.move(box.x + 6, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + 6 + 30, box.y + box.height / 2, { steps: 4 });
      await page.mouse.move(box.x + 6 + 50, box.y + box.height / 2, { steps: 4 });
      const ghost = await page.evaluate(() => {
        const g = document.querySelector('.arrangement-ghost');
        if (!g) return null;
        const pps = parseFloat(getComputedStyle(document.querySelector('.arrangement-scroll')).getPropertyValue('--step-px'));
        return Math.round((g.getBoundingClientRect().left - g.closest('.arrangement-track').getBoundingClientRect().left) / pps);
      });
      await page.mouse.up();
      await page.waitForSelector('.arrangement-ghost', { state: 'detached', timeout: 2000 });
      const s1 = await stepOf('scene');
      check('editor: dragging shows a ghost on the beat grid while it moves', ghost !== null && ghost % 4 === 0, `ghost at step ${ghost}`);
      check('editor: a drag of 50px at 6px a step moves the scene two beats (snapped)', s1 - s0 === 8, `${s0} -> ${s1}`);

      at = 'keyboard nudge';
      await sceneMarker.focus();
      await page.keyboard.press('ArrowRight');
      const s2 = await stepOf('scene');
      await page.keyboard.press('Shift+ArrowRight');
      const s3 = await stepOf('scene');
      check('editor: → nudges a beat (the snap), Shift+→ a bar', s2 - s1 === 4 && s3 - s2 === 16, `${s1} -> ${s2} -> ${s3}`);
      check('editor: focus stays on the nudged event', (await page.evaluate(() => document.activeElement?.dataset.kind)) === 'scene');

      at = 'refused move';
      // The model snaps every kind to its own grid, so a refusal is a conflict: a scene
      // change dropped inside the Rise (bar 4 to its landing at bar 6) is one.
      const riseStart = await stepOf('rise');
      const sb = await sceneMarker.boundingBox();
      const target = riseStart + 16;
      await page.mouse.move(sb.x + 6, sb.y + sb.height / 2);
      await page.mouse.down();
      await page.mouse.move(sb.x + 6 + (target - s3) * 6, sb.y + sb.height / 2, { steps: 8 });
      const dropGhost = await page.evaluate(() => Boolean(document.querySelector('.arrangement-ghost')));
      await page.mouse.up();
      await page.waitForSelector('.arrangement-ghost', { state: 'detached', timeout: 2000 });
      const refused = { tone: await page.locator('.arrangement-status').getAttribute('data-tone'), text: await page.locator('.arrangement-status').textContent() };
      check('editor: a refused drop (a scene inside the Rise) springs back, and the status line says why',
        dropGhost && (await stepOf('scene')) === s3 && refused.tone === 'refused' && /Rise/.test(refused.text ?? ''), JSON.stringify(refused));

      at = 'delete, undo, redo';
      const n0 = await count();
      await sceneMarker.focus();
      await page.keyboard.press('Delete');
      const n1 = await count();
      await page.keyboard.press('Control+z');
      const n2 = await count();
      await page.keyboard.press('Control+Shift+z');
      const n3 = await count();
      await arr.getByRole('button', { name: 'Undo', exact: true }).click();
      const n4 = await count();
      check('editor: Delete removes; Ctrl+Z undoes; Ctrl+Shift+Z redoes; the Undo button undoes',
        n1 === n0 - 1 && n2 === n0 && n3 === n0 - 1 && n4 === n0, `${n0} -> ${n1} -> ${n2} -> ${n3} -> ${n4}`);
      await arr.getByRole('button', { name: 'Redo', exact: true }).click();
      await arr.getByRole('button', { name: 'Undo', exact: true }).click();
      check('editor: the Redo button redoes', (await count()) === n0);

      at = 'duplicate and insert';
      await page.locator('.arrangement-marker[data-kind="scene"]').first().focus();
      const before = await page.evaluate(() => document.activeElement?.dataset.key);
      await page.keyboard.press('Control+d');
      const after = await page.evaluate(() => ({ key: document.activeElement?.dataset.key, current: document.querySelector('.arrangement-marker[aria-current="true"]')?.dataset.key }));
      check('editor: Ctrl+D duplicates and selects the copy', (await count()) === n0 + 1 && after.key !== before && after.current === after.key, JSON.stringify({ before, after }));
      const scenes0 = await page.locator('.arrangement-lane[data-lane="scene"] .arrangement-marker').count();
      const fills0 = await page.locator('.arrangement-lane[data-lane="fill"] .arrangement-marker').count();
      await page.keyboard.press('Escape');
      await arr.getByRole('button', { name: 'Scene', exact: true }).click();
      await page.keyboard.press('Escape');
      await arr.getByRole('button', { name: 'Fill', exact: true }).click();
      check('editor: Insert Scene and Insert Fill add one to their lanes',
        (await page.locator('.arrangement-lane[data-lane="scene"] .arrangement-marker').count()) === scenes0 + 1
          && (await page.locator('.arrangement-lane[data-lane="fill"] .arrangement-marker').count()) === fills0 + 1,
        await page.locator('.arrangement-status').textContent());

      at = 'inspector';
      await page.locator('.arrangement-marker[data-kind="fill"]').first().click();
      await page.locator('.arrangement-inspector select').first().selectOption('busy');
      check('editor: the inspector edits the selection (fill style)', /Busy/.test((await page.locator('.arrangement-marker[data-kind="fill"]').first().textContent()) ?? ''));

      at = 'length';
      const lengthBars = () => page.evaluate(() => window.__BCKGRND_ARRANGEMENT__().working.lengthBars);
      const status = () => page.locator('.arrangement-status').textContent();
      await page.keyboard.press('Escape');
      const len0 = await lengthBars();
      const lengthInput = arr.getByLabel('Length', { exact: true });
      check('length: with nothing selected, the inspector shows the length', (await lengthInput.inputValue()) === String(len0), `${await lengthInput.inputValue()} / ${len0}`);
      // The field follows the model after a render: wait for it, don't race it.
      const fieldReads = (v) => page.waitForFunction(([want]) => document.querySelector('.arrangement-length-input')?.value === want, [String(v)], { timeout: 3000 }).then(() => true, () => false);
      await arr.getByRole('button', { name: 'Four bars longer', exact: true }).click();
      check('length: + adds a phrase (4 bars)', (await lengthBars()) === len0 + 4 && (await fieldReads(len0 + 4)), `${await lengthBars()} / field ${await lengthInput.inputValue()}`);
      await lengthInput.fill('1');
      await lengthInput.press('Enter');
      check('length: shorter than the events is refused, and says why', (await lengthBars()) === len0 + 4 && /can't be shorter than \d+ bars/.test((await status()) ?? '')
        && (await lengthInput.inputValue()) === String(len0 + 4), await status());
      await lengthInput.fill(String(len0 + 8));
      await lengthInput.press('Enter');
      check('length: a typed length is taken on Enter', (await lengthBars()) === len0 + 8);
      const minLen = await page.evaluate(() => window.__BCKGRND_ARRANGEMENT__().minLength());
      let edits = 2;
      for (let i = 0; i < 300 && (await lengthBars()) > minLen; i++) {
        await arr.getByRole('button', { name: 'Four bars shorter', exact: true }).click();
        edits += 1;
      }
      // One more at the fewest: refused, no undo step. (aria-disabled: Playwright won't click it.)
      await arr.getByRole('button', { name: 'Four bars shorter', exact: true }).dispatchEvent('click');
      check('length: - stops at the fewest bars that hold the events', (await lengthBars()) === minLen
        && (await arr.getByRole('button', { name: 'Four bars shorter', exact: true }).getAttribute('aria-disabled')) === 'true', `${await lengthBars()} / ${minLen}`);
      await page.locator('.arrangement-marker').first().focus();
      for (let i = 0; i < edits; i++) await page.keyboard.press('Control+z');
      check('length: undo walks every change back, one step each', (await lengthBars()) === len0, `${edits} undos -> ${await lengthBars()} / ${len0}`);

      at = 'multi-select';
      // (No Esc first: with nothing selected, Esc closes the drawer.)
      const nm0 = await count();
      const firstScene = page.locator('.arrangement-marker[data-kind="scene"]').first();
      const firstFill = page.locator('.arrangement-marker[data-kind="fill"]').first();
      await firstScene.click();
      await firstFill.click({ modifiers: ['Shift'] });
      check('multi-select: Shift+click adds; the new one is the selected one, the other marked',
        (await firstFill.getAttribute('aria-current')) === 'true' && (await firstScene.getAttribute('data-selected')) === 'true'
          && /also selected/.test((await firstScene.getAttribute('aria-label')) ?? ''));
      check('multi-select: the inspector says how many more', /and 1 more selected/.test((await page.locator('.arrangement-inspector').textContent()) ?? ''));
      await firstFill.click({ modifiers: ['Control'] });
      check('multi-select: Ctrl+click takes one out', (await page.locator('.arrangement-marker[data-selected]').count()) === 0
        && (await page.locator('.arrangement-marker[aria-current="true"]').count()) === 1);
      await firstFill.click({ modifiers: ['Shift'] });
      await firstFill.focus();
      await page.keyboard.press('Delete');
      check('multi-select: Delete removes every selected event, in one step', (await count()) === nm0 - 2 && /Deleted 2 events/.test((await status()) ?? ''), `${nm0} -> ${await count()}: ${await status()}`);
      await page.keyboard.press('Control+z');
      check('multi-select: one undo brings both back, still selected', (await count()) === nm0 && (await page.locator('.arrangement-marker[data-selected]').count()) === 1);
      await page.keyboard.press('Escape');
      check('multi-select: Esc clears the whole selection', (await page.locator('.arrangement-marker[data-selected], .arrangement-marker[aria-current="true"]').count()) === 0);

      at = '? hint';
      await arr.getByRole('button', { name: 'Keyboard shortcuts', exact: true }).click();
      check('editor: "?" lists the shortcuts', /Nudge a bar/.test((await page.locator('.arrangement-help').textContent()) ?? ''));
      await arr.getByRole('button', { name: 'Keyboard shortcuts', exact: true }).click();

      at = 'save and open';
      const snapshot = () => page.evaluate(() => [...document.querySelectorAll('.arrangement-marker')].map((m) => `${m.dataset.kind}@${m.parentElement.style.left}:${m.textContent}`).sort().join('|'));
      const was = await snapshot();
      const [download] = await Promise.all([page.waitForEvent('download', RT), arr.getByRole('button', { name: 'Save', exact: true }).click()]);
      const file = await download.path();
      check('editor: Save downloads the arrangement', /\.json$/.test(download.suggestedFilename()) && Boolean(file), download.suggestedFilename());
      check('editor: saved, the dirty mark goes', (await page.locator('.arrangement-dirty').count()) === 0);
      await page.locator('.arrangement-marker[data-kind="scene"]').first().focus();
      await page.keyboard.press('Delete');
      check('editor: an edit marks it dirty', (await page.locator('.arrangement-dirty').count()) === 1);
      // Opening over unsaved changes asks first; this walk-through says yes, here and below.
      const asked = [];
      page.on('dialog', (d) => { asked.push(d.message()); void d.accept(); });
      await page.locator('.arrangement input[type="file"]').setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/json', buffer: (await import('node:fs')).readFileSync(file) });
      await page.waitForFunction((w) => [...document.querySelectorAll('.arrangement-marker')].map((m) => `${m.dataset.kind}@${m.parentElement.style.left}:${m.textContent}`).sort().join('|') === w, was, { timeout: 5000 }).catch(() => {});
      check('editor: Open reads the saved file back: the same events in the same places', (await snapshot()) === was);
      check('editor: Open over unsaved changes asks first', asked.length === 1 && /has changes that aren't saved as a file/.test(asked[0]), asked.join(' | '));

      at = 'a conflict selects all its events';
      {
        const doc = JSON.parse((await import('node:fs')).readFileSync(file, 'utf8'));
        const sc = doc.events.find((e) => e.kind === 'scene');
        doc.events.push({ ...sc, id: 'clash', slot: sc.slot === 'drop' ? 'full' : 'drop' });
        await page.locator('.arrangement input[type="file"]').setInputFiles({ name: 'clash.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) });
        const conflict = page.locator('.arrangement-conflict').first();
        await conflict.waitFor({ state: 'visible', timeout: 5000 });
        await conflict.click();
        const picked = await page.evaluate(() => [...window.__BCKGRND_ARRANGEMENT__().selection]);
        check('conflict: clicking it selects every event in it', picked.length === 2 && picked.includes('clash') && picked.includes(sc.id)
          && (await page.locator('.arrangement-marker[aria-current="true"]').count()) === 1 && (await page.locator('.arrangement-marker[data-selected]').count()) === 1, JSON.stringify(picked));
        await page.locator('.arrangement-marker[aria-current="true"]').focus();
        await page.keyboard.press('Delete');
        check('conflict: Delete then clears it (both gone)', (await page.locator('.arrangement-conflict').count()) === 0
          && (await page.evaluate(() => window.__BCKGRND_ARRANGEMENT__().working.events.filter((e) => e.id === 'clash').length)) === 0);
        await page.locator('.arrangement input[type="file"]').setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/json', buffer: (await import('node:fs')).readFileSync(file) });
        await page.waitForFunction((w) => [...document.querySelectorAll('.arrangement-marker')].map((m) => `${m.dataset.kind}@${m.parentElement.style.left}:${m.textContent}`).sort().join('|') === w, was, { timeout: 5000 }).catch(() => {});
      }

      at = 'take unchanged';
      check('editor: the take is unchanged by every edit', JSON.stringify(await page.evaluate(() => window.__BCKGRND_RECORDING__.recording())) === takeBefore);
      await arr.getByRole('radio', { name: 'Take', exact: true }).click();
      check('editor: Take | Edit shows the take, read only, beside it',
        (await page.locator('.arrangement').getAttribute('data-source')) === 'current' && (await page.locator('.arrangement-toolbar [aria-label="Undo"]').count()) === 0);
      const initialText = (await page.locator('.arrangement-initial').textContent().catch(() => '')) ?? '';
      check('take inspector: with nothing selected, it shows what the take started from', /At Record\s*\d+ BPM/.test(initialText) && /Scene/.test(initialText) && /Repeat\s*1\/\d+/.test(initialText), initialText);
      await arr.getByRole('radio', { name: 'Edit', exact: true }).click();

      at = 'resize';
      const h0 = await page.evaluate(() => document.querySelector('.arrangement').getBoundingClientRect().height);
      const handle = arr.getByRole('separator', { name: 'Resize the arrangement' });
      await handle.focus();
      for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
      const h1 = await page.evaluate(() => document.querySelector('.arrangement').getBoundingClientRect().height);
      const hb = await handle.boundingBox();
      await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
      await page.mouse.down();
      await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 - 40, { steps: 4 });
      await page.mouse.up();
      const h2 = await page.evaluate(() => document.querySelector('.arrangement').getBoundingClientRect().height);
      check('editor: the handle resizes with the arrows (16px each) and by dragging',
        Math.round(h1 - h0) === 48 && Math.round(h2 - h1) === 40 && (await handle.getAttribute('aria-valuenow')) === String(Math.round(h2)), `${h0} -> ${h1} -> ${h2}px`);
      const stored = await page.evaluate(() => localStorage.getItem('bckgrnd-msc:arrangement-height'));
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('.arrangement:not([hidden])');
      const h3 = await page.evaluate(() => document.querySelector('.arrangement').getBoundingClientRect().height);
      check('editor: the height is remembered across a reload (bckgrnd-msc:arrangement-height)', stored === String(Math.round(h2)) && Math.round(h3) === Math.round(h2), `${stored} / ${h3}px`);
      const page2 = await measure(page);
      check('editor: taller, still no page growth and the toolbar 70px', page2.pageH === closed.pageH && page2.toolbar <= MOUSE_TOOLBAR_MAX, `${page2.pageH}px, ${page2.toolbar}px`);
    } catch (e) {
      check('editor: the walk-through ran to the end', false, `at ${at}: ${String(e.message).split('\n').slice(0, process.env.VERIFY_VERBOSE ? 14 : 1).join(' | ')}`);
    }
    check('editor: no page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // ---- Every width: toolbar 70px open and closed, no page scroll, in the window. ------
  for (const [w, h, extra] of [[1440, 900], [1280, 800], [1180, 800], [900, 800], [375, 667, { hasTouch: true, isMobile: true }], [360, 740, { hasTouch: true, isMobile: true }]]) {
    const touch = Boolean(extra?.hasTouch);
    const { page, errors } = await open(w, h, extra ?? {});
    const k = kit(page);
    try {
      await k.play();
      await k.record();
      await k.pad(SPARSE).click();
      await k.waitFor('scene');
      await page.evaluate(() => window.scrollTo(0, 0));
      const closed = await measure(page);
      await k.openTimeline();
      await page.waitForSelector('.arrangement-marker');
      const opened = await measure(page);
      const pageMoved = opened.pageH !== closed.pageH || opened.pageW > w;
      console.log(`      arrangement ${w}px: sheet ${opened.drawer ? `${Math.round(opened.drawer.w)}x${Math.round(opened.drawer.h)} at y ${Math.round(opened.drawer.y)}` : 'missing'}; page ${closed.pageH} -> ${opened.pageH}px; toolbar ${closed.toolbar} -> ${opened.toolbar}px`);
      check(`${w}px arrangement: open, the page neither grows nor scrolls sideways`, !pageMoved, `page ${closed.pageH} -> ${opened.pageH}px, ${opened.pageW}px wide`);
      if (!touch) {
        check(`${w}px arrangement: the scenes toolbar is 70px, open and closed`,
          closed.toolbar <= MOUSE_TOOLBAR_MAX && opened.toolbar === closed.toolbar, `${closed.toolbar} / ${opened.toolbar}px`);
      }
      check(`${w}px arrangement: the sheet is inside the window`,
        opened.drawer && opened.drawer.x >= -0.5 && opened.drawer.r <= w + 0.5 && opened.drawer.b <= h + 0.5 && opened.drawer.y >= 0, JSON.stringify(opened.drawer));
      if (touch) {
        const small = await page.evaluate(() => [...document.querySelectorAll('.arrangement button')]
          .filter((b) => b.getClientRects().length && (b.getBoundingClientRect().width < 44 || b.getBoundingClientRect().height < 44))
          .map((b) => `${b.getAttribute('aria-label') ?? b.textContent.trim()} ${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`));
        check(`${w}px arrangement: every button in it is 44 x 44 or more`, small.length === 0, small.join(', '));
        const dock = await page.evaluate(() => {
          const d = document.querySelector('.phone-dock')?.getBoundingClientRect();
          const a = document.querySelector('.arrangement').getBoundingClientRect();
          return d ? a.bottom <= d.top + 0.5 : true;
        });
        check(`${w}px arrangement: it stops above the view dock`, dock);
        // Nothing in it past its own edges: the header's zoom and Close, the inspector.
        const spill = await page.evaluate(() => {
          const a = document.querySelector('.arrangement');
          const r = a.getBoundingClientRect();
          return [...a.querySelectorAll('.arrangement-head *, .arrangement-inspector, .arrangement-scroll')]
            .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > r.right + 0.5)
            .map((el) => `${el.getAttribute('aria-label') ?? el.className} ${Math.round(el.getBoundingClientRect().right)}`)
            .concat(a.scrollWidth > a.clientWidth + 0.5 ? [`sheet scrollWidth ${a.scrollWidth}`] : []);
        });
        check(`${w}px arrangement: nothing spills past the sheet (zoom and Close in reach)`, spill.length === 0, spill.join(', '));
      }
      // Night 12: editing, at this width.
      const arr = page.locator('.arrangement');
      await arr.getByRole('button', { name: 'Arrange this take', exact: true }).click();
      await page.waitForSelector('.arrangement[data-source="working"] .arrangement-marker');
      await page.locator('.arrangement-marker').first().click();
      const editing = await measure(page);
      const tools = await page.evaluate(() => {
        const t = document.querySelector('.arrangement-toolbar').getBoundingClientRect();
        const a = document.querySelector('.arrangement');
        const row = document.querySelector('.arrangement-tools');
        const r = row.getBoundingClientRect();
        // Every visible tool, as drawn: its box and whether it is inside the row's box.
        const shown = [...row.querySelectorAll('button, select')].filter((e) => e.getClientRects().length && !e.closest('.sr-only'));
        const out = shown.filter((e) => { const b = e.getBoundingClientRect(); return b.left < r.left - 0.5 || b.right > r.right + 0.5; })
          .map((e) => e.getAttribute('aria-label') ?? e.textContent.trim());
        const tops = [...new Set(shown.map((e) => Math.round(e.getBoundingClientRect().top)))];
        const snap = [...row.querySelectorAll('.arrangement-snap, .arrangement-snap-compact')].find((e) => e.getClientRects().length);
        return { h: Math.round(t.height), spill: a.scrollWidth > a.clientWidth + 0.5, rows: tops.length, out, scrolls: row.scrollWidth > row.clientWidth + 0.5, snap: snap?.className ?? null };
      });
      console.log(`      editor ${w}px: sheet ${editing.drawer ? `${Math.round(editing.drawer.w)}x${Math.round(editing.drawer.h)} at y ${Math.round(editing.drawer.y)}` : 'missing'}; tools row ${tools.h}px; page ${editing.pageH}px; toolbar ${editing.toolbar}px`);
      check(`${w}px editor: editing, the page neither grows nor scrolls sideways, nothing spills past the sheet`,
        editing.pageH === closed.pageH && editing.pageW <= w && !tools.spill, `page ${closed.pageH} -> ${editing.pageH}px, spill ${tools.spill}`);
      if (!touch) {
        check(`${w}px editor: the scenes toolbar stays 70px`, editing.toolbar === closed.toolbar && editing.toolbar <= MOUSE_TOOLBAR_MAX, `${editing.toolbar}px`);
        check(`${w}px editor: the tools are one row`, tools.h <= 34, `${tools.h}px`);
      }
      check(`${w}px editor: the sheet is inside the window`,
        editing.drawer && editing.drawer.x >= -0.5 && editing.drawer.r <= w + 0.5 && editing.drawer.b <= h + 0.5 && editing.drawer.y >= 0, JSON.stringify(editing.drawer));
      if (touch) {
        // Mobile Night 4: two rows (compose, edit) that fit, not one that scrolls Snap,
        // Undo and Redo past the edge (measured at 393px on Mobile Night 2).
        check(`${w}px editor: the tools are two 44px rows, every one in view, none scrolled off`,
          tools.rows === 2 && tools.out.length === 0 && !tools.scrolls && tools.h <= 124,
          `${tools.rows} rows, ${tools.h}px, past the edge: ${tools.out.join(', ') || 'none'}, scrolls ${tools.scrolls}`);
        check(`${w}px editor: Snap is the phone's one picker, in the first row`, /arrangement-snap-compact/.test(tools.snap ?? ''), String(tools.snap));
        const small = await page.evaluate(() => [...document.querySelectorAll('.arrangement button, .arrangement select')]
          .filter((b) => b.getClientRects().length && (b.getBoundingClientRect().width < 44 || b.getBoundingClientRect().height < 44))
          .map((b) => `${b.getAttribute('aria-label') ?? b.textContent.trim()} ${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`));
        check(`${w}px editor: every button and menu in it is 44 x 44 or more, editing`, small.length === 0, small.join(', '));
        const left = () => page.evaluate(() => document.querySelector('.arrangement-marker[aria-current="true"]')?.parentElement.style.left);
        // A one-scene take makes a 1-bar arrangement: nudge by a sixteenth, inside it.
        await arr.getByRole('combobox', { name: 'Snap', exact: true }).selectOption('sixteenth');
        const l0 = await left();
        await arr.getByRole('button', { name: 'Nudge later', exact: true }).click();
        const l1 = await left();
        check(`${w}px editor: the inspector's ▶ nudges the selection (dragging is hard on a phone)`, l0 !== l1 && Boolean(l1), `${l0} -> ${l1}`);
      }
      // Night 26: a sweep and its fields, with a start value (its widest), at this width.
      await arr.getByRole('button', { name: 'Sweep', exact: true }).click();
      await page.waitForSelector('.arrangement-marker[data-kind="sweep"][aria-current="true"]');
      await arr.getByRole('combobox', { name: 'From', exact: true }).selectOption('set');
      await arr.getByRole('slider', { name: 'Start value', exact: true }).waitFor();
      await page.locator('.arrangement-inspector').scrollIntoViewIfNeeded();
      const sw = await page.evaluate((min) => {
        const a = document.querySelector('.arrangement');
        const box = a.getBoundingClientRect();
        const seen = [...a.querySelectorAll('.arrangement-inspector button, .arrangement-inspector select, .arrangement-inspector input')].filter((e) => e.getClientRects().length);
        const lanes = document.querySelector('.arrangement-scroll').getBoundingClientRect();
        return {
          fields: seen.length,
          // The phone's inspector scrolls: each field can be brought into view.
          out: seen.filter((e) => { e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); return b.left < box.left || b.right > box.right + 0.5 || b.bottom > box.bottom + 0.5; }).map((e) => e.getAttribute('aria-label') ?? e.id),
          small: seen.filter((e) => e.getBoundingClientRect().height < min || e.getBoundingClientRect().width < min).map((e) => `${e.getAttribute('aria-label') ?? e.type} ${Math.round(e.getBoundingClientRect().height)}`),
          lanes: Math.round(lanes.height), sheet: Math.round(box.height), pageW: document.documentElement.scrollWidth, pageH: document.documentElement.scrollHeight,
        };
      }, touch ? 44 : 20);
      check(`${w}px sweep: every field is inside the sheet and ${touch ? '44px or more' : 'usable'}, and the lanes still show`,
        sw.fields >= 5 && sw.out.length === 0 && sw.small.length === 0 && sw.lanes >= 40 && sw.pageW <= w && sw.pageH === closed.pageH, JSON.stringify(sw));
      if (process.env.VERIFY_SHOTS) await page.screenshot({ path: `${process.env.VERIFY_SHOTS}/sweep-${w}.png` });
    } catch (e) {
      check(`${w}px arrangement: the walk-through ran to the end`, false, String(e.message).split('\n').slice(0, process.env.VERIFY_VERBOSE ? 14 : 1).join(' | '));
    }
    check(`${w}px arrangement: no page errors`, errors.length === 0, errors.join('; '));
    await page.close();
  }

  // ---- The phone tier with a mouse: a narrow window's sweep sliders are 44px too. -------
  {
    const { page, errors } = await open(800, 900);
    try {
      await page.evaluate(() => localStorage.setItem('bckgrnd-msc:arrangement-open', 'open'));
      await page.reload({ waitUntil: 'networkidle' });
      const arr = page.locator('.arrangement');
      await arr.getByRole('button', { name: 'Start an empty arrangement', exact: true }).click();
      await arr.getByRole('button', { name: 'Sweep', exact: true }).click();
      await arr.getByRole('combobox', { name: 'From', exact: true }).selectOption('set');
      const tall = await arr.locator('.arrangement-sweep-value .fader').evaluateAll((es) => es.map((e) => Math.round(e.getBoundingClientRect().height)));
      check('800px with a mouse: both sweep sliders are 44px tall', tall.length === 2 && tall.every((h) => h >= 44), tall.join(', '));
    } catch (e) {
      check('800px sweep: the walk-through ran to the end', false, String(e.message).split('\n')[0]);
    }
    check('800px sweep: no page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // ---- Night 26: a phone on its side: the lanes and every sweep field can be reached. ---
  {
    const { page, errors } = await open(844, 390, { hasTouch: true, isMobile: true });
    try {
      await page.evaluate(() => localStorage.setItem('bckgrnd-msc:arrangement-open', 'open'));
      await page.reload({ waitUntil: 'networkidle' });
      const arr = page.locator('.arrangement');
      await arr.getByRole('button', { name: 'Start an empty arrangement', exact: true }).tap();
      await arr.getByRole('button', { name: 'Sweep', exact: true }).tap();
      const r = await page.evaluate(() => {
        const sheet = document.querySelector('.arrangement');
        const reach = (e) => {
          e.scrollIntoView({ block: 'nearest' });
          const [a, b] = [e.getBoundingClientRect(), sheet.getBoundingClientRect()];
          return a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5 && document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2)?.closest('.arrangement') === sheet;
        };
        const parts = [...sheet.querySelectorAll('.arrangement-marker, .arrangement-inspector select, .arrangement-inspector input, .arrangement-tools .arrangement-play')];
        return { parts: parts.length, missed: parts.filter((e) => !reach(e)).map((e) => e.getAttribute('aria-label') ?? e.className) };
      });
      check('844x390 sweep: Play, the sweep and its fields can each be scrolled into the sheet', r.parts >= 6 && r.missed.length === 0, JSON.stringify(r));
    } catch (e) {
      check('844x390 sweep: the walk-through ran to the end', false, String(e.message).split('\n')[0]);
    }
    check('844x390 sweep: no page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // ---- Night 26: sweeps at 1440 (ADR-040) --------------------------------------------
  {
    const { page, errors } = await open(1440, 1000);
    const k = kit(page);
    const arr = page.locator('.arrangement');
    let at = 'take';
    const ws = () => page.evaluate(() => window.__BCKGRND_ARRANGEMENT__().working);
    const load = (lengthBars, events) => page.evaluate(([bars, evs]) => {
      const ed = window.__BCKGRND_ARRANGEMENT__();
      ed.load({ ...ed.working, version: evs.some((e) => e.kind === 'sweep') ? 2 : 1, lengthBars: bars, events: evs }, []);
    }, [lengthBars, events]);
    const status = () => page.locator('.arrangement-status').textContent();
    try {
      await k.play();
      await k.record();
      await k.pad(SPARSE).click();
      await k.waitFor('scene');
      await page.locator('.record-toggle').click();
      await page.waitForFunction(() => window.__BCKGRND_RECORDING__.state() === 'stopped', null, RT);
      await k.openTimeline();
      check('sweep: a take has no Sweeps lane', (await page.locator('.arrangement-lane[data-lane="sweep"]').count()) === 0);
      await arr.getByRole('button', { name: 'Arrange this take', exact: true }).click();
      await page.waitForSelector('.arrangement[data-source="working"]');
      await load(8, []);

      at = 'insert';
      const lane = page.locator('.arrangement-lane[data-lane="sweep"]');
      await arr.getByRole('button', { name: 'Sweep', exact: true }).click();
      const marker = lane.locator('.arrangement-marker');
      check('sweep: + Sweep puts a filter sweep in its lane, named', (await marker.count()) === 1 && /^Sweep, Filter → .*Hz, bar 1 beat 1$/.test((await marker.first().getAttribute('aria-label')) ?? ''), await marker.first().getAttribute('aria-label'));

      at = 'edit';
      await arr.getByRole('combobox', { name: 'Control', exact: true }).selectOption('bass.volume');
      const to = arr.getByRole('slider', { name: 'To', exact: true });
      await to.focus();
      const undo0 = await page.evaluate(() => window.__BCKGRND_ARRANGEMENT__().working.events[0].to);
      for (let i = 0; i < 4; i += 1) await page.keyboard.press('PageUp');
      const e1 = (await ws()).events[0];
      check('sweep: another control starts at its own end; the slider sets it in the control\'s own words', undo0 === 0 && e1.target === 'bass.volume' && e1.to > 0 && e1.to < 1
        && /%/.test((await arr.locator('.arrangement-sweep-readout').textContent()) ?? '') && /percent/.test((await to.getAttribute('aria-valuetext')) ?? ''), `${e1.to}, ${await to.getAttribute('aria-valuetext')}`);
      const b = await to.boundingBox();
      await page.mouse.move(b.x + b.width * 0.5, b.y + b.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width * 0.8, b.y + b.height / 2, { steps: 6 });
      const during = (await ws()).events[0].to;
      await page.mouse.up();
      const after = (await ws()).events[0].to;
      await arr.getByRole('button', { name: 'Undo', exact: true }).click();
      check('sweep: a drag is one edit, made as it ends', during === e1.to && after !== e1.to && (await ws()).events[0].to === e1.to, `${e1.to} / ${during} / ${after}`);
      await arr.getByRole('combobox', { name: 'From', exact: true }).selectOption('set');
      check('sweep: a start value can be set', (await ws()).events[0].from === 1 && (await arr.getByRole('slider', { name: 'Start value', exact: true }).count()) === 1);
      await arr.getByRole('combobox', { name: 'Length', exact: true }).selectOption('32');
      check('sweep: and its length', (await ws()).events[0].length === 32);
      // Controls that snap to their middle: an arrow leaves it, either way, and a run of them carries on.
      // Focus stays on the slider, so the next arrow is its too and never nudges the sweep.
      const stuck = [];
      const at0 = (await ws()).events[0].at;
      for (const [control, middle] of [['fx.stereo', 0.5], ['fx.low', 1], ['fx.width', 1]]) {
        await arr.getByRole('combobox', { name: 'Control', exact: true }).selectOption(control);
        await arr.getByRole('combobox', { name: 'From', exact: true }).selectOption('here');
        await arr.getByRole('combobox', { name: 'From', exact: true }).selectOption('set');
        const start = arr.getByRole('slider', { name: 'Start value', exact: true });
        const from = async () => (await ws()).events[0].from;
        const v0 = await from();
        await start.focus();
        await page.keyboard.press('ArrowRight');
        const v1 = await from();
        await page.keyboard.press('ArrowRight');
        const v2 = await from();
        for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowLeft');
        const v3 = await from();
        if (!(v0 === middle && v1 > v0 && v2 > v1 && v3 < v0)) stuck.push(`${control} ${v0} -> ${v1} -> ${v2} -> ${v3}`);
      }
      check('sweep: the arrows move a value off the middle it snaps to, both ways', stuck.length === 0, stuck.join('; '));
      check('sweep: after a key edit the slider keeps the focus, and the sweep stays where it was',
        (await ws()).events[0].at === at0 && await arr.getByRole('slider', { name: 'Start value', exact: true }).evaluate((el) => document.activeElement === el), `${at0} -> ${(await ws()).events[0].at}`);
      // The same from a menu: an edit of the selection leaves the focus in the field.
      const len = arr.getByRole('combobox', { name: 'Length', exact: true });
      await len.focus();
      await len.selectOption('16');
      check('sweep: a menu keeps the focus after it changes the event', (await ws()).events[0].length === 16 && await len.evaluate((el) => document.activeElement === el));

      at = 'rows';
      await load(8, [
        { id: 'a', kind: 'sweep', at: 0, target: 'fx.filter', length: 32, to: 0.2 },
        { id: 'b', kind: 'sweep', at: 16, target: 'bass.volume', length: 32, to: 0 },
        { id: 'c', kind: 'sweep', at: 64, target: 'fx.width', length: 16, to: 0 },
      ]);
      await page.waitForFunction(() => document.querySelectorAll('.arrangement-marker[data-kind="sweep"]').length === 3, null, RT);
      const rows = await page.evaluate(() => [...document.querySelectorAll('.arrangement-marker[data-kind="sweep"]')].map((m) => {
        const t = m.closest('.arrangement-track').getBoundingClientRect(); const r = m.getBoundingClientRect();
        return { top: Math.round(r.top - t.top), inside: r.bottom <= t.bottom + 0.5 };
      }));
      check('sweep: two at once take a row each, inside the lane; one after them goes back to the first', rows.length === 3 && rows[1].top > rows[0].top + 20 && rows[2].top === rows[0].top && rows.every((r) => r.inside), JSON.stringify(rows));
      await marker.nth(2).click();
      await arr.getByRole('combobox', { name: 'Control', exact: true }).selectOption('fx.filter');
      await marker.nth(2).focus();
      for (let i = 0; i < 4; i += 1) await page.keyboard.press('Shift+ArrowLeft');
      check('sweep: two on one control can\'t overlap, and it says why', /does one sweep at a time/.test((await status()) ?? '') && (await ws()).events.find((e) => e.id === 'c').at >= 32, await status());

      at = 'play';
      // Four bars: the filter down over two, the bass out over all four, and Drop halfway.
      await load(4, [
        { id: 'f', kind: 'sweep', at: 0, target: 'fx.filter', length: 48, to: 0.1, from: 1 },
        { id: 'b', kind: 'sweep', at: 0, target: 'bass.volume', length: 64, to: 0, from: 0.9 },
        { id: 's', kind: 'scene', at: 16, slot: 'drop', crash: false },
      ]);
      const filter = page.getByRole('slider', { name: 'Cutoff', exact: true });
      const bass = page.getByRole('slider', { name: 'Bass volume', exact: true });
      const read = async () => [Number(await filter.inputValue()), Number(await bass.inputValue())];
      // Night 28: what sweeps move is no edit until the arrangement stops. Edits made before
      // and during it are, each with its own undo and its own recovery copy.
      const revision = async () => Number(/r(\d+)/.exec((await page.getByRole('button', { name: /^Projects ·/ }).first().getAttribute('aria-label')) ?? '')?.[1] ?? NaN);
      const recovery = () => page.evaluate(() => new Promise((done, fail) => {
        const open = indexedDB.open('bckgrnd-projects');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const store = open.result.objectStoreNames[0];
          const all = open.result.transaction(store).objectStore(store).getAll();
          all.onsuccess = () => { open.result.close(); done(Math.max(0, ...all.result.map((r) => r.recovery?.revision ?? 0))); };
        };
      }));
      await arr.getByRole('button', { name: 'Play the arrangement', exact: true }).click();
      const stepAt = (n) => page.waitForFunction((want) => Number(document.querySelector('.arrangement-playhead')?.getAttribute('data-step') ?? -1) >= want, n, RT);
      await stepAt(6);
      const r1 = await read();
      const rev1 = await revision();
      await stepAt(12);
      const [rev2, kept] = [await revision(), await recovery()];
      check('sweep: while it sweeps, the project gains no revisions and its recovery copy is written', rev1 > 0 && rev2 === rev1 && kept === rev1, `r${rev1} -> r${rev2}, recovery r${kept}`);
      await stepAt(28);
      const r2 = await read();
      check('sweep: the filter and the bass fader move on screen as it plays, through a scene landing', r2[0] < r1[0] && r2[1] < r1[1], `${r1} -> ${r2}`);
      // The hand takes the bass; the filter carries on.
      await bass.focus();
      await page.keyboard.press('End');
      const held = (await read())[1];
      await stepAt(40);
      const r3 = await read();
      check('sweep: a fader moved by hand stays where it was put; the other sweep carries on', r3[1] === held && held > r2[1] && r3[0] < r2[0], `${r2} -> ${r3}, held ${held}`);
      await page.waitForFunction(() => document.querySelector('.arrangement-status')?.textContent === 'Arrangement played to the end.', null, { timeout: 30_000 });
      await page.waitForTimeout(200);
      const r4 = await read();
      // The Drop landing, the bass by hand, and the sweeps' own result: three, not one a sixteenth.
      const rev4 = await revision();
      check('sweep: the whole run is a handful of revisions', rev4 > rev1 && rev4 <= rev1 + 4, `r${rev1} -> r${rev4}`);
      check('sweep: at the end the filter is at its target, the bass still by hand', r4[1] === held && Math.abs(r4[0] - Number(await filter.getAttribute('max')) * 0.1) <= Number(await filter.getAttribute('max')) * 0.011, `${r4}`);
      await arr.getByRole('button', { name: 'Play the arrangement', exact: true }).click();
      await stepAt(4);
      await page.waitForFunction(() => document.querySelector('.arrangement-status')?.textContent === 'Arrangement played to the end.', null, { timeout: 30_000 });
      await page.waitForTimeout(200);
      const r5 = await read();
      // One undo takes back everything the second run's sweeps did after Drop landed.
      await page.locator('body').click({ position: { x: 2, y: 2 } });
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(400);
      const r6 = await read();
      check('sweep: one undo takes the sweeps back whole', r6[1] > r5[1] && r6[0] !== r5[0], `${r5} -> ${r6}`);
      check('sweep: played again, the bass goes all the way down', r5[1] === Number(await bass.getAttribute('min')), `${r5}`);

      // Night 35: a sweep that has finished, with the arrangement still playing.
      at = 'after a sweep';
      const kick = page.getByRole('slider', { name: 'Kick volume', exact: true });
      const key = async (slider, k) => { await slider.focus(); await page.keyboard.press(k); await page.waitForTimeout(250); return revision(); };
      await load(8, [{ id: 'f', kind: 'sweep', at: 0, target: 'fx.filter', length: 16, to: 1, from: 0.3 }]);
      await arr.getByRole('button', { name: 'Play the arrangement', exact: true }).click();
      await stepAt(20);
      const swept = await filter.inputValue();
      const was = await revision();
      const turned = await key(filter, 'Home');
      const reset = await key(filter, 'Delete');
      check('sweep: a control put back by hand where a sweep left it is an edit, so Save has it', (await filter.inputValue()) === swept && turned === was + 1 && reset === turned + 1, `${swept}, r${was} -> r${turned} -> r${reset}`);
      await arr.getByRole('button', { name: 'Stop the arrangement', exact: true }).click();
      await load(8, [{ id: 'f', kind: 'sweep', at: 0, target: 'fx.filter', length: 16, to: 0.3, from: 1 }]);
      const kickWas = await kick.inputValue();
      await arr.getByRole('button', { name: 'Play the arrangement', exact: true }).click();
      await stepAt(20);
      const left = await filter.inputValue();
      await key(kick, 'Home');
      const kickSet = await kick.inputValue();
      await page.locator('body').click({ position: { x: 2, y: 2 } });
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(400);
      const [f1, m1] = [await filter.inputValue(), await kick.inputValue()];
      check('sweep: undoing another edit leaves the control where the sweep did', kickSet !== kickWas && m1 === kickWas && f1 === left, `filter ${left} -> ${f1}, kick ${kickWas} -> ${kickSet} -> ${m1}`);
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(400);
      check('sweep: and one more undo takes back the sweep', (await filter.inputValue()) === await filter.getAttribute('max') && (await kick.inputValue()) === kickWas, `filter ${left} -> ${await filter.inputValue()}`);
      await arr.getByRole('button', { name: 'Stop the arrangement', exact: true }).click();
    } catch (e) {
      check('sweep: the walk-through ran to the end', false, `at ${at}: ${String(e.message).split('\n').slice(0, process.env.VERIFY_VERBOSE ? 14 : 2).join(' | ')}`);
    }
    check('sweep: no page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // ---- Night 13: arrangement playback at 1440 (docs/ARRANGEMENT_PLAYBACK.md) -------
  {
    const { page, errors } = await open(1440, 1000);
    const k = kit(page);
    const arr = page.locator('.arrangement');
    let at = 'take';
    try {
      await k.play();
      await k.record();
      await k.pad(SPARSE).click();
      await k.waitFor('scene');
      await page.locator('.record-toggle').click();
      await page.waitForFunction(() => window.__BCKGRND_RECORDING__.state() === 'stopped', null, RT);
      await page.evaluate(() => window.scrollTo(0, 0));
      await k.openTimeline();
      await arr.getByRole('button', { name: 'Arrange this take', exact: true }).click();
      await page.waitForSelector('.arrangement[data-source="working"]');

      at = 'load';
      // Six bars with one of every kind: a scene, a Fill into with its crash, a repeat
      // and a Rise + Fill landing on bar 6.
      await page.evaluate(() => {
        const ed = window.__BCKGRND_ARRANGEMENT__();
        const w = ed.working;
        ed.load({ ...w, lengthBars: 6, events: [
          { id: 'p1', kind: 'scene', at: 4, slot: 'sparse', crash: false },
          { id: 'p2', kind: 'fill', at: 16, style: 'busy', length: 'bar', into: 'drop', crash: true },
          { id: 'p3', kind: 'repeat', at: 36, division: 8, length: 8 },
          { id: 'p4', kind: 'rise', at: 48, slot: 'build', bars: 2, withFill: true, crash: false },
        ] }, []);
      });
      await page.waitForFunction(() => document.querySelectorAll('.arrangement-marker').length >= 4, null, RT);
      check('playback: the play button sits first in the edit toolbar',
        (await page.locator('.arrangement-tools > button').first().getAttribute('aria-label')) === 'Play the arrangement');

      at = 'play';
      const t0 = Date.now();
      await arr.getByRole('button', { name: 'Play the arrangement', exact: true }).click();
      await page.waitForSelector('.arrangement-playhead', RT);
      const s1 = Number(await page.locator('.arrangement-playhead').getAttribute('data-step'));
      await page.waitForTimeout(700);
      const s2 = Number(await page.locator('.arrangement-playhead').getAttribute('data-step'));
      check('playback: Play shows a playhead that moves with the engine', s2 > s1 && s2 < 96, `${s1} -> ${s2}`);
      check('playback: the button becomes Stop while it plays',
        (await arr.getByRole('button', { name: 'Stop the arrangement', exact: true }).count()) === 1);
      await page.waitForFunction(() => document.body.innerText.includes('(arrangement)'), null, RT);
      check('playback: a scene the arrangement lands shows on the status line', true);

      at = 'end';
      await page.waitForFunction(() => document.querySelector('.arrangement-status')?.textContent === 'Arrangement played to the end.', null, { timeout: 30_000 });
      const took = (Date.now() - t0) / 1000;
      const bpm = await page.evaluate(() => window.__BCKGRND_ARRANGEMENT__().working.initial?.bpm ?? window.__BCKGRND_ARRANGEMENT__().working.bpm);
      const expect = (96 * 60) / bpm / 4;
      check('playback: six bars play to the end, then the deck stops', Math.abs(took - expect) < 2.5
        && (await page.locator('.app').getAttribute('data-playing')) !== 'yes'
        && (await page.locator('.arrangement-playhead').count()) === 0, `${took.toFixed(1)} s for ${expect.toFixed(1)} s at ${bpm} BPM`);

      at = 'stop';
      await arr.getByRole('button', { name: 'Play the arrangement', exact: true }).click();
      await page.waitForSelector('.arrangement-playhead', RT);
      await page.waitForTimeout(600);
      await arr.getByRole('button', { name: 'Stop the arrangement', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('.arrangement-status')?.textContent === 'Arrangement ended: stopped.', null, RT);
      check('playback: Stop ends it and says so', (await page.locator('.app').getAttribute('data-playing')) !== 'yes');

      at = 'refused';
      await page.evaluate(() => {
        const ed = window.__BCKGRND_ARRANGEMENT__();
        ed.load({ ...ed.working, track: 'not-this-track' }, []);
      });
      await arr.getByRole('button', { name: 'Play the arrangement', exact: true }).click();
      await page.waitForFunction(() => /This arrangement is for not-this-track/.test(document.querySelector('.arrangement-status')?.textContent ?? ''), null, RT);
      check('playback: an arrangement for another track is refused in plain English', (await page.locator('.app').getAttribute('data-playing')) !== 'yes');
    } catch (e) {
      check('playback: the walk-through ran to the end', false, `at ${at}: ${String(e.message).split('\n').slice(0, process.env.VERIFY_VERBOSE ? 14 : 1).join(' | ')}`);
    }
    check('playback: no page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { chromium } = await import('playwright');
  const baseUrl = process.argv[2] ?? 'http://127.0.0.1:8080';
  const executablePath =
    process.env.PLAYWRIGHT_CHROMIUM && existsSync(process.env.PLAYWRIGHT_CHROMIUM) ? process.env.PLAYWRIGHT_CHROMIUM : undefined;
  const failures = [];
  const check = (name, ok, detail) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
    if (!ok) failures.push(name);
  };
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const open = async (width, height, extra = {}) => {
    const page = await browser.newPage({ viewport: { width, height }, ...extra });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await page.waitForSelector('article.stem');
    await page.evaluate(() => document.fonts.ready);
    return { page, errors };
  };
  try {
    await arrangementChecks({ open, check });
  } finally {
    await browser.close();
  }
  if (failures.length) {
    console.error(`\n${failures.length} arrangement check(s) failed: ${failures.join(', ')}`);
    process.exit(1);
  }
  console.log('\nAll arrangement checks passed.');
}
