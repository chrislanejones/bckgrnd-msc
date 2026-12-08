/**
 * The chord editor and melodic variation in the real app (Night 16), in Chromium.
 *
 * Drives the Pattern editor's Chords and Vary → Melodic panels on the static build
 * and checks what a listener can't see: a chord pick is one undoable edit that every
 * note lane follows; it reaches the engine (at once when stopped, queued for the next
 * bar while playing, with no transport restart); undo, redo and Restore original
 * bring back exactly what was there; a preset, a key and the scale change the record;
 * Generate previews a seeded melody that Keep commits and the same seed repeats; Reset
 * lane goes back to the track's part in the song's chords; a save and reopen keep it
 * all; and on a phone nothing scrolls sideways and the chord controls are 44 px.
 *
 * Usage: node tools/verify-ui-harmony.mjs [base-url]   (default http://127.0.0.1:8090)
 */

import { build } from 'esbuild';
import { chromium } from 'playwright';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const baseUrl = process.argv[2] ?? 'http://127.0.0.1:8090';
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
    contents: "export * from './frontend/lib/contract.ts'; export * from './frontend/lib/harmony.ts'; export { readSnapshot } from './frontend/lib/snapshot.ts'; export { factoryPattern } from './frontend/lib/patterns.ts';",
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

try {
  const { page, errors } = await open(1440, 1100);
  const editor = page.locator('#pattern-drawer');
  const project = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__BCKGRND_PROJECT__())));
  const changeState = () => page.getByTestId('change-line').getAttribute('data-state');
  const changeText = () => page.getByTestId('change-line').textContent();
  const undo = editor.locator('.editor-actions').getByRole('button', { name: /^Undo/ });
  const redo = editor.locator('.editor-actions').getByRole('button', { name: /^Redo/ });
  const panel = editor.locator('.chord-panel');
  const card = (i) => panel.locator('.chord-card').nth(i);
  const cardName = async (i) => (await card(i).locator('.chord-card-name').textContent())?.trim();
  const cards = async () => Promise.all((await panel.locator('.chord-card-name').all()).map(async (c) => (await c.textContent()).trim()));
  const choice = (name) => panel.locator('.chord-choice', { has: page.locator('.chord-choice-name', { hasText: new RegExp(`^${name}$`) }) });
  const track = await source('warehouse');
  const orig = lib.originalHarmony('warehouse');

  await page.getByRole('button', { name: 'Inspect Bass' }).click();
  await page.getByRole('button', { name: /Show the bass pattern/ }).click();
  await editor.waitFor();
  await editor.getByRole('button', { name: 'Chords', exact: true }).click();
  await panel.waitFor();

  // ---- The track's own chords ---------------------------------------------------------
  check('chords: Warehouse opens in A minor', (await panel.locator('select').inputValue()) === '9'
    && (await panel.getByRole('button', { name: 'Minor', exact: true }).getAttribute('aria-pressed')) === 'true');
  check('chords: its four bars, with numerals', isDeepStrictEqual(await cards(), ['Am', 'Am', 'F', 'Em'])
    && (await card(2).locator('.chord-card-roman').textContent()) === 'VI');
  check('chords: seven diatonic choices', isDeepStrictEqual(
    await panel.locator('.chord-choice-name').allTextContents(), ['Am', 'Bdim', 'C', 'Dm', 'Em', 'F', 'G']));
  check('chords: nothing to restore yet', await panel.getByRole('button', { name: /Restore original/ }).isDisabled());

  // ---- One pick, stopped: one undo step, every note lane, applied at once -------------
  await card(1).click();
  check('chords: picking a bar names it', (await panel.locator('.chord-choose').textContent()) === 'Choose a chord for bar 2');
  await choice('Dm').click();
  await page.waitForFunction(() => window.__BCKGRND_PROJECT__().harmony, null, T);
  let p = await project();
  check('pick: the record says Am Dm F Em', isDeepStrictEqual(p.harmony, { key: 9, scale: 'minor', bars: 4, chords: [1, 4, 6, 5] }));
  const want = lib.harmonyChange(track, {}, orig, p.harmony);
  check('pick: every note lane the rule moves, and nothing else',
    isDeepStrictEqual(Object.keys(p.patterns).sort(), Object.keys(want).sort()) && Object.keys(p.patterns).every((l) => ['bass', 'stab', 'lead', 'pad', 'arp'].includes(l)),
    Object.keys(p.patterns).join());
  check('pick: the lanes are exactly the rule\'s', Object.entries(want).every(([l, x]) => isDeepStrictEqual(p.patterns[l].events, x.events)));
  check('pick: one undo step, named', (await undo.getAttribute('aria-label')) === 'Undo Bar 2 → Dm', await undo.getAttribute('aria-label'));
  check('pick: in the music (stopped: at once)', (await changeState()) === 'audible', await changeText());
  check('pick: the card shows Dm', (await cardName(1)) === 'Dm');

  await undo.click();
  p = await project();
  check('undo: harmony and lanes back exactly', p.harmony === undefined && Object.keys(p.patterns).length === 0);
  check('undo: the card is Am again', (await cardName(1)) === 'Am');
  await redo.click();
  p = await project();
  check('redo: the pick again', isDeepStrictEqual(p.harmony?.chords, [1, 4, 6, 5]) && Object.keys(p.patterns).length > 0);

  // ---- Presets, length, key and scale ------------------------------------------------
  await panel.getByRole('button', { name: 'Classic', exact: true }).click();
  check('preset: Classic in A minor', isDeepStrictEqual(await cards(), ['Am', 'G', 'F', 'G']));
  await panel.getByRole('button', { name: '8 bars', exact: true }).click();
  check('length: 8 bars keeps the four and repeats them', isDeepStrictEqual(await cards(), ['Am', 'G', 'F', 'G', 'Am', 'G', 'F', 'G']));
  await panel.getByRole('button', { name: 'Classic', exact: true }).click();
  check('preset: Classic at 8 bars', isDeepStrictEqual(await cards(), ['Am', 'G', 'F', 'G', 'Am', 'G', 'F', 'Em']));
  await panel.locator('select').selectOption('0');
  await panel.getByRole('button', { name: 'Major', exact: true }).click();
  p = await project();
  check('key and scale: C major, the same degrees', isDeepStrictEqual(p.harmony, { key: 0, scale: 'major', bars: 8, chords: [1, 7, 6, 7, 1, 7, 6, 5] })
    && isDeepStrictEqual(await cards(), ['C', 'Bdim', 'Am', 'Bdim', 'C', 'Bdim', 'Am', 'G']));
  // The bass follows the roots: each bass note on a downbeat that played the old root plays the new one.
  const bassRoots = p.patterns.bass.events.filter((e) => e.step % 16 === 2).length;
  check('bass: still playing on its own steps', bassRoots > 0 && p.patterns.bass.events.length === lib.factoryPattern(track, 'bass').events.length);
  await panel.getByRole('button', { name: /Copy progression/ }).click();
  await page.waitForFunction(() => /C major · C \| Bdim/.test(document.querySelector('#pattern-drawer .editor-message')?.textContent ?? ''), null, T).catch(() => {});
  check('copy: shows the progression it copied', /^(Copied|Progression): C major · C \| Bdim \| Am/.test((await editor.locator('.editor-message').textContent()) ?? ''),
    await editor.locator('.editor-message').textContent());

  // ---- Save and reopen -----------------------------------------------------------------
  const temp = mkdtempSync(join(tmpdir(), 'bckgrnd-harmony-'));
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Projects ·/ }).click();
  await page.getByLabel('Project name', { exact: true }).fill('Chords in C');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.startsWith('Saved '), null, T);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download project file', exact: true }).click();
  const d = await downloaded;
  const path = join(temp, d.suggestedFilename());
  await d.saveAs(path);
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  check('save: version 5 with the harmony', saved.project.version === 5 && isDeepStrictEqual(saved.project.harmony, p.harmony));
  const reread = await lib.readSnapshot(saved, library.tracks, source);
  check('save: the file reads back canonically', isDeepStrictEqual(reread.project, saved.project));
  await page.getByRole('button', { name: 'Close projects', exact: true }).click();
  await page.reload();
  await page.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.(), null, T);
  await page.getByRole('button', { name: /^Projects ·/ }).click();
  await page.locator('li', { hasText: 'Chords in C' }).getByRole('button', { name: 'Open', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.startsWith('Opened '), null, T);
  await page.getByRole('button', { name: 'Close projects', exact: true }).click();
  const reopened = await project();
  check('reopen: the harmony and every moved lane', isDeepStrictEqual(reopened.harmony, saved.project.harmony)
    && isDeepStrictEqual(reopened.patterns, saved.project.patterns));
  await page.locator('[aria-controls="pattern-drawer"]').click();
  await editor.waitFor();
  if (!(await panel.count())) await editor.getByRole('button', { name: 'Chords', exact: true }).click();
  check('reopen: the editor shows the saved chords', isDeepStrictEqual(await cards(), ['C', 'Bdim', 'Am', 'Bdim', 'C', 'Bdim', 'Am', 'G']));

  // ---- Restore original: factory lanes exactly -----------------------------------------
  await panel.getByRole('button', { name: /Restore original/ }).click();
  p = await project();
  check('restore: no harmony, no lane overrides', p.harmony === undefined && Object.keys(p.patterns).length === 0, Object.keys(p.patterns).join());
  check('restore: the cards are the track\'s', isDeepStrictEqual(await cards(), ['Am', 'Am', 'F', 'Em']));
  await undo.click();
  check('restore: undoable', (await project()).harmony?.key === 0);
  await panel.getByRole('button', { name: /Restore original/ }).click();

  // ---- While playing: queued for the next bar, no restart --------------------------------
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Play the track' }).click();
  await page.waitForFunction(() => document.querySelector('.app')?.dataset.playing === 'yes', null, T);
  await page.waitForTimeout(1200);
  await page.locator('[aria-controls="pattern-drawer"]').click();
  await editor.waitFor();
  if (!(await panel.count())) await editor.getByRole('button', { name: 'Chords', exact: true }).click();
  await page.evaluate(() => {
    window.__CHANGES__ = [];
    const el = document.querySelector('[data-testid="change-line"]');
    const record = () => {
      const t = `${el.getAttribute('data-state')}|${el.textContent}`;
      if (window.__CHANGES__.at(-1) !== t) window.__CHANGES__.push(t);
    };
    record();
    new MutationObserver(record).observe(el, { attributes: true, childList: true, characterData: true, subtree: true });
  });
  const barBefore = await page.evaluate(() => Number(/Bar (\d+)/.exec(document.querySelector('[data-testid="playing-line"]').textContent)?.[1] ?? 0));
  await card(2).click();
  await choice('C').click();
  await page.waitForFunction(() => window.__CHANGES__.at(-1)?.startsWith('audible'), null, T);
  const seen = await page.evaluate(() => window.__CHANGES__);
  check('playing: queued for a bar, then in the music', seen.some((t) => /^queued\|Queued for bar \d+$/.test(t)) && seen.at(-1).startsWith('audible'), seen.join(' → '));
  const queuedFor = Number(/Queued for bar (\d+)/.exec(seen.join(' '))?.[1]);
  check('playing: queued for the next bar, not later', queuedFor >= barBefore && queuedFor <= barBefore + 2, `bar ${barBefore} → ${queuedFor}`);
  check('playing: the transport kept playing', (await page.locator('.app').getAttribute('data-playing')) === 'yes');
  const barAfter = await page.evaluate(() => Number(/Bar (\d+)/.exec(document.querySelector('[data-testid="playing-line"]').textContent)?.[1] ?? 0));
  check('playing: no restart (the bar moved on, not back to 1)', barAfter >= barBefore || barAfter > 1, `${barBefore} → ${barAfter}`);

  // ---- Melodic variation: preview, keep, same seed, reset --------------------------------
  await editor.locator('.drawer-head').getByRole('button', { name: 'Bass', exact: true }).click();
  await editor.getByRole('button', { name: 'Vary', exact: true }).click();
  const mp = editor.locator('.melody-panel');
  await mp.waitFor();
  await editor.locator('.bar-button').nth(5).click();
  await mp.getByLabel('Seed').fill('42');
  const before = await project();
  await mp.getByRole('button', { name: /Generate variation/ }).click();
  await editor.locator('.preview-bar').waitFor();
  check('melody: previews with its seed', /Previewing: Melody bass · seed 42/.test(await editor.locator('.preview-title').textContent()));
  check('melody: the working lanes are untouched while previewing', isDeepStrictEqual((await project()).patterns, before.patterns));
  await editor.locator('.preview-actions').getByRole('button', { name: 'Keep', exact: true }).click();
  const kept = await project();
  check('melody: Keep commits a melody revision', kept.patterns.bass?.origin?.kind === 'melody' && kept.patterns.bass.origin.seed === 42);
  check('melody: in the song\'s chords and scale', kept.patterns.bass.origin.scaleLock === true && kept.patterns.bass.origin.chordAware === true);
  await undo.click();
  const back = await project();
  check('melody: undo returns the lane', isDeepStrictEqual(back.patterns.bass, before.patterns.bass));
  await mp.getByRole('button', { name: /Generate variation/ }).click();
  await editor.locator('.preview-actions').getByRole('button', { name: 'Keep', exact: true }).click();
  check('melody: the same seed gives the same notes', isDeepStrictEqual((await project()).patterns.bass.events, kept.patterns.bass.events));
  await mp.getByRole('button', { name: 'Reset lane' }).click();
  const reset = await project();
  const factoryNow = lib.factoryInHarmony(track, 'bass', {}, reset.harmony);
  check('melody: Reset lane is the track\'s bass in the song\'s chords', isDeepStrictEqual(reset.patterns.bass?.events, factoryNow?.events));
  await page.getByRole('button', { name: 'Stop', exact: true }).click().catch(() => page.keyboard.press('Space'));

  check('desktop: no console errors', errors.length === 0, errors.join(' | '));
  await page.close();

  // ---- Phone ---------------------------------------------------------------------------------
  {
    const { page: phone, errors: phoneErrors } = await open(390, 844, { hasTouch: true, isMobile: true });
    await phone.getByRole('button', { name: 'Edit', exact: true }).click();
    const ed = phone.locator('#pattern-drawer');
    await ed.waitFor();
    await ed.locator('.drawer-head').getByRole('button', { name: 'Bass', exact: true }).click();
    await ed.getByRole('button', { name: 'Chords', exact: true }).click();
    const cp = ed.locator('.chord-panel');
    await cp.waitFor();
    await cp.scrollIntoViewIfNeeded();
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    check('phone: no sideways scroll with the chord panel open', wide);
    const small = await phone.evaluate(() =>
      [...document.querySelectorAll('.chord-panel button, .chord-panel select')]
        .filter((e) => e.getBoundingClientRect().height < 43.5)
        .map((e) => e.textContent?.trim() || e.tagName));
    check('phone: chord controls are 44 px touch targets', small.length === 0, small.join(', '));
    await cp.locator('.chord-card').nth(3).tap();
    await cp.locator('.chord-choice').nth(3).tap();
    check('phone: a tap picks a chord', isDeepStrictEqual((await phone.evaluate(() => window.__BCKGRND_PROJECT__().harmony))?.chords, [1, 1, 6, 4]));
    await ed.getByRole('button', { name: 'Vary', exact: true }).click();
    const mp2 = ed.locator('.melody-panel');
    await mp2.waitFor();
    const wide2 = await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    check('phone: no sideways scroll with the melody panel open', wide2);
    check('phone: no console errors', phoneErrors.length === 0, phoneErrors.join(' | '));
    await phone.close();
  }
} catch (e) {
  check('ran to the end', false, e.stack ?? String(e));
} finally {
  await browser.close();
}

console.log(`${failures.length ? 'FAILED' : 'ok'}: ${passed} passed${failures.length ? `, ${failures.length} failed: ${failures.join('; ')}` : ''}`);
process.exit(failures.length ? 1 : 0);
