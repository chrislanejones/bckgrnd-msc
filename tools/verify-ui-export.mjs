/**
 * Night 14: exporting the working arrangement from the Projects dialog
 * (docs/NIGHT14_SPEC.md, Phase C), in the browser with the real export worker.
 *
 * At 1440: the Export group defaults to Current mix with its Export WAV as before.
 * Arrangement shows the arrangement's bars, tempo, sample rate, the effect tail, the
 * estimated duration and size, and updates them when the rate or tail changes. Render
 * arrangement runs the worker, shows progress, and downloads a WAV whose header and
 * size match the estimate within a sample per step. Cancel mid-render says so and
 * downloads nothing. With no arrangement or a conflict, Render is off with the reason.
 * At 375 the group fits the dialog: no horizontal scroll, 44px touch targets aside.
 *
 * Run by tools/verify-ui.mjs (exportChecks), or on its own:
 *   node tools/verify-ui-export.mjs [baseUrl]
 */

import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const RT = { timeout: 60000 };

/** 8 bars: Sparse at 4, a fill into Drop at bar 2, a 1/8 repeat, a 2-bar Rise + Fill. */
function demo(base) {
  return {
    ...base,
    lengthBars: 8,
    events: [
      { id: 'x1', kind: 'scene', at: 4, slot: 'sparse', crash: false },
      { id: 'x2', kind: 'fill', at: 16, style: 'classic', length: 'bar', into: 'drop', crash: true },
      { id: 'x3', kind: 'repeat', at: 36, division: 8, length: 8 },
      { id: 'x4', kind: 'rise', at: 64, slot: 'build', bars: 2, withFill: true, crash: false },
    ],
  };
}

export async function exportChecks({ open, check }) {
  const { page, errors } = await open(1440, 900, { acceptDownloads: true });
  const dialog = page.locator('dialog.project-dialog');
  const group = dialog.getByRole('group', { name: 'Export' });
  const openMenu = async () => {
    if (!(await dialog.evaluate((d) => d.open))) await page.getByRole('button', { name: /^Projects ·/ }).click();
    await dialog.waitFor({ state: 'visible' });
  };
  try {
    await openMenu();
    const source = group.getByRole('radiogroup', { name: 'Export source' });
    check('export: Current mix is the default source, with Export WAV',
      (await source.getByRole('radio', { name: 'Current mix' }).getAttribute('aria-checked')) === 'true'
      && (await group.getByRole('button', { name: 'Export WAV', exact: true }).count()) === 1);
    await source.getByRole('radio', { name: 'Arrangement' }).click();
    check('export: with no arrangement, Render is off with the reason',
      await group.getByRole('button', { name: 'Render arrangement' }).isDisabled()
      && /No arrangement is open/.test(await group.getByTestId('export-refusal').textContent()));
    await dialog.getByRole('button', { name: 'Close projects' }).click();

    // An arrangement, made the way the drawer makes one, then the demo loaded into it.
    const events = page.getByRole('button', { name: 'Take events', exact: true });
    if ((await events.getAttribute('aria-expanded')) !== 'true') await events.click();
    await page.getByRole('button', { name: 'Timeline', exact: true }).click();
    await page.waitForSelector('.arrangement:not([hidden])');
    await page.locator('.arrangement').getByRole('button', { name: 'Start an empty arrangement' }).click();
    const bpm = await page.evaluate((build) => {
      const ed = window.__BCKGRND_ARRANGEMENT__();
      ed.load(new Function('base', `return (${build})(base)`)(ed.working), []);
      return ed.working.initial?.bpm ?? ed.working.bpm;
    }, demo.toString());
    await page.locator('.arrangement-marker[data-key="x4"]').waitFor(RT);

    await openMenu();
    const meta = await group.getByTestId('export-meta').textContent();
    check('export: the arrangement\'s length and tempo are shown', meta.includes('8 bars') && meta.includes(`${Math.round(bpm)} BPM`), meta);
    const music = (8 * 16 * 15) / bpm;
    const fmt = (s) => { const r = Math.round(s); return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`; };
    const duration = () => group.getByTestId('export-duration').textContent();
    const size = () => group.getByTestId('export-size').textContent();
    check('export: 48 kHz and the tail are the defaults',
      (await group.getByRole('radio', { name: '48 kHz' }).getAttribute('aria-checked')) === 'true'
      && await group.getByRole('checkbox', { name: /Include effect tail/ }).isChecked());
    check('export: the duration includes the 2 s tail', (await duration()) === fmt(music + 2), `${await duration()} for ${music.toFixed(2)} s`);
    const at48 = await size();
    await group.getByRole('radio', { name: '44.1 kHz' }).click();
    await group.getByRole('checkbox', { name: /Include effect tail/ }).uncheck();
    check('export: the readout follows the rate and the tail', (await duration()) === fmt(music) && (await size()) !== at48, `${await duration()} · ${await size()}`);
    const sizeText = await size();

    // The real render, in the worker, to a download.
    const download = page.waitForEvent('download', RT);
    await group.getByRole('button', { name: 'Render arrangement' }).click();
    const file = await download;
    const path = await file.path();
    const wav = readFileSync(path);
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const frames = view.getUint32(40, true) / 4;
    const nominal = music * 44100;
    check('export: a WAV downloads, named for the arrangement', /-arrangement-r\d+\.wav$/.test(file.suggestedFilename()) && wav.toString('ascii', 0, 4) === 'RIFF', file.suggestedFilename());
    check('export: 44.1 kHz, 16-bit stereo, its data size the file\'s',
      view.getUint32(24, true) === 44100 && view.getUint16(22, true) === 2 && view.getUint16(34, true) === 16 && wav.length === 44 + frames * 4);
    check('export: no tail, so the music\'s length within a sample per step', Math.abs(frames - nominal) <= 128, `${frames} vs ${nominal.toFixed(0)}`);
    check('export: the estimated size was right to the shown precision', sizeText === `${(wav.length / 1e6).toFixed(1)} MB`, `${sizeText} vs ${wav.length}`);
    let peak = 0;
    for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(view.getInt16(i, true)));
    check('export: it is not silence', peak > 1000, `peak ${peak}`);
    await page.waitForFunction(() => /Exported arrangement/.test(document.querySelector('[data-testid="project-status"]')?.textContent ?? ''), null, RT);
    check('export: the notice says what was exported', /8 bars .* 44\.1 kHz/.test(await dialog.getByTestId('project-status').textContent()));

    // Cancel: a long render, cancelled once progress shows.
    await page.evaluate(() => { const ed = window.__BCKGRND_ARRANGEMENT__(); ed.load({ ...ed.working, lengthBars: 256 }, []); });
    await group.getByRole('checkbox', { name: /Include effect tail/ }).check();
    let downloads = 0;
    page.on('download', () => downloads++);
    await group.getByRole('button', { name: 'Render arrangement' }).click();
    const bar = group.getByRole('progressbar', { name: 'Rendering' });
    await bar.waitFor(RT);
    await page.waitForFunction(() => Number(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')) > 0, null, RT);
    check('export: progress shows while it renders', await bar.isVisible());
    await group.getByRole('button', { name: /^Cancel export/ }).click();
    await page.waitForFunction(() => /Export cancelled/.test(document.querySelector('[data-testid="project-status"]')?.textContent ?? ''), null, RT);
    await page.waitForTimeout(500);
    check('export: Cancel stops it, says so, and downloads nothing', downloads === 0 && (await bar.count()) === 0);

    // A conflict refuses it.
    await page.evaluate(() => {
      const ed = window.__BCKGRND_ARRANGEMENT__();
      ed.load({ ...ed.working, lengthBars: 8, events: [...ed.working.events, { id: 'x9', kind: 'scene', at: 4, slot: 'drop', crash: false }] }, []);
    });
    await page.waitForFunction(() => document.querySelector('[data-testid="export-refusal"]'), null, RT);
    check('export: an arrangement with a conflict is refused with the reason',
      await group.getByRole('button', { name: 'Render arrangement' }).isDisabled() && /conflict/.test(await group.getByTestId('export-refusal').textContent()));
    const box = await group.boundingBox();
    check('export: the group stays compact (under 300 px)', box && box.height < 300, `${Math.round(box?.height ?? 0)} px`);
  } catch (e) {
    check('export: the walk-through ran to the end', false, String(e.message).split('\n')[0]);
  }
  check('export: no page errors', errors.length === 0, errors.join('; '));
  await page.close();

  // Phone: the group fits the dialog without sideways scrolling.
  {
    const { page, errors } = await open(375, 812, { hasTouch: true, isMobile: true });
    try {
      await page.getByRole('button', { name: /^Projects ·/ }).click();
      const dialog = page.locator('dialog.project-dialog');
      await dialog.getByRole('radio', { name: 'Arrangement' }).click();
      const fits = await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1);
      check('phone: the Export group fits the dialog\'s width', fits);
    } catch (e) {
      check('phone: the export walk-through ran', false, String(e.message).split('\n')[0]);
    }
    check('phone: no page errors', errors.length === 0, errors.join('; '));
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
    await exportChecks({ open, check });
  } finally {
    await browser.close();
  }
  if (failures.length) {
    console.error(`\n${failures.length} export check(s) failed: ${failures.join(', ')}`);
    process.exit(1);
  }
  console.log('\nAll export checks passed.');
}
