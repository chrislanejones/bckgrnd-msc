/**
 * Night 13: playing the working arrangement (docs/NIGHT13_SPEC.md) in the browser.
 *
 * At 1440: an arrangement with a scene, a Fill into, a Rise + Fill and a Beat Repeat,
 * loaded into the editor, played from the drawer's Play. The engine's position moves
 * the playhead and the position readout and only goes forward; each event is marked
 * as it sounds; the performance area and the inspector are inert and the edit tools
 * step aside (Delete on a marker says why); Shift+2 launches nothing; a take recording
 * ends at Play. It plays to its end by itself and says so, the transport stops, and
 * the live instrument works again (a pad launches). Restart goes back to bar 1;
 * Stop, Panic and the transport's own Stop each end it with their own words; Loop
 * plays a second pass. On a 375 touch phone the transport buttons are 44px.
 *
 * Run by tools/verify-ui.mjs (playbackChecks), or on its own:
 *   node tools/verify-ui-playback.mjs [baseUrl]
 */

import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const RT = { timeout: 30000 };

/** 6 bars: Sparse at 4, Fill into Drop at bar 2 (lands bar 3), a 1/8 repeat at 36, a 2-bar Rise + Fill to Build at bar 4. */
function demo(base) {
  return {
    ...base,
    lengthBars: 6,
    events: [
      { id: 'p1', kind: 'scene', at: 4, slot: 'sparse', crash: false },
      { id: 'p2', kind: 'fill', at: 16, style: 'classic', length: 'bar', into: 'drop', crash: true },
      { id: 'p3', kind: 'repeat', at: 36, division: 8, length: 8 },
      { id: 'p4', kind: 'rise', at: 48, slot: 'build', bars: 2, withFill: true, crash: false },
    ],
  };
}

export async function playbackChecks({ open, check }) {
  const { page, errors } = await open(1440, 900);
  const drawer = page.locator('.arrangement');
  const position = () => page.evaluate(() => Number(document.querySelector('.arrangement-position [data-position]')?.getAttribute('data-position') ?? -2));
  const status = () => drawer.locator('.arrangement-status').textContent();
  const playingAttr = () => page.locator('.app').getAttribute('data-playing');
  const waitStatus = (re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('.arrangement .arrangement-status')?.textContent ?? ''), re.source, RT);
  // `data-playing` follows telemetry (~30 Hz); the status line follows the engine's
  // events, which can arrive a frame earlier. Wait for the telemetry to agree, and say
  // what it read if it never does (a frame stuck on "playing" is a real failure).
  const stoppedWithin = async (ms = 5000) => {
    try {
      await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-playing') === 'no', null, { timeout: ms });
      return { ok: true };
    } catch {
      return { ok: false, detail: `data-playing ${await playingAttr()} ${ms} ms after "${await status()}", position ${await position()}` };
    }
  };
  const playButton = drawer.locator('[data-play="play"]');
  const stopButton = drawer.locator('[data-play="stop"]');
  try {
    // An empty arrangement for this track, then the demo loaded into the editor.
    const events = page.getByRole('button', { name: 'Take events', exact: true });
    if ((await events.getAttribute('aria-expanded')) !== 'true') await events.click();
    await page.getByRole('button', { name: 'Timeline', exact: true }).click();
    await page.waitForSelector('.arrangement:not([hidden])');
    await drawer.getByRole('button', { name: 'Start an empty arrangement' }).click();
    await page.evaluate((build) => {
      const ed = window.__BCKGRND_ARRANGEMENT__();
      ed.load(new Function('base', `return (${build})(base)`)(ed.working), []);
    }, demo.toString());
    await drawer.locator('.arrangement-marker[data-key="p4"]').waitFor(RT);
    check('playback: Play, Restart, Loop and the position sit in the drawer', (await playButton.count()) === 1
      && (await drawer.getByRole('button', { name: 'Restart' }).count()) === 1
      && (await drawer.getByRole('button', { name: 'Loop' }).count()) === 1
      && (await position()) === -1);

    // A take recording ends when the arrangement starts.
    await page.locator('.record-toggle').click();
    await page.waitForFunction(() => window.__BCKGRND_RECORDING__.state() === 'recording', null, RT);

    await playButton.click();
    await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-playing') === 'yes', null, RT);
    await page.waitForFunction(() => Number(document.querySelector('.arrangement-position [data-position]')?.getAttribute('data-position')) >= 0, null, RT);
    check('playback: Play starts the transport and the position', (await playingAttr()) === 'yes');
    check('playback: a take recording ended at Play', (await page.evaluate(() => window.__BCKGRND_RECORDING__.state())) === 'stopped');
    check('playback: the performance area and inspector are inert',
      await page.evaluate(() => document.querySelector('.perform-area')?.inert === true && document.querySelector('#inspector')?.inert === true));
    check('playback: the edit tools step aside', (await drawer.getByRole('button', { name: /Scene$/ }).count()) === 0 && (await stopButton.count()) === 1);
    await drawer.locator('.arrangement-marker[data-key="p1"]').focus();
    await page.keyboard.press('Delete');
    await waitStatus(/Stop the arrangement to edit it/);
    check('playback: an edit is refused with the reason', /Stop the arrangement to edit it/.test(await status()));
    check('playback: the document is untouched', (await page.evaluate(() => window.__BCKGRND_ARRANGEMENT__().working.events.length)) === 4);
    await page.keyboard.press('Shift+Digit2');

    // The playhead follows the engine and only goes forward; events light as they sound.
    const seen = [];
    let sounding = new Set();
    let left = -1;
    for (let i = 0; i < 200; i++) {
      const p = await position();
      if (p >= 0) seen.push(p);
      const key = await page.evaluate(() => document.querySelector('.arrangement-marker[data-sounding]')?.getAttribute('data-key') ?? null);
      if (key) sounding.add(key);
      const head = await page.evaluate(() => document.querySelector('.arrangement-playhead')?.getBoundingClientRect().left ?? -1);
      if (head >= 0) left = Math.max(left, head);
      if ((await playingAttr()) === 'no') break;
      await page.waitForTimeout(100);
    }
    const forward = seen.every((p, i) => i === 0 || p >= seen[i - 1]);
    check('playback: the position only goes forward to the end', forward && seen.length > 10 && Math.max(...seen) >= 88, `${seen.length} readings, last ${seen.at(-1)}`);
    check('playback: the playhead moved across the lanes', left > 0);
    check('playback: each event lit as it sounded', ['p1', 'p2', 'p3', 'p4'].every((k) => sounding.has(k)), [...sounding].join(','));
    await waitStatus(/played to the end/);
    { const r = await stoppedWithin(); check('playback: it ends by itself and says so', r.ok && /played to the end/.test(await status()), r.detail); }
    check('playback: the live instrument comes back', await page.evaluate(() => !document.querySelector('.perform-area')?.inert));
    check('playback: Shift+2 launched nothing while it played', (await page.locator('.scene-slot').nth(1).locator('.scene-pad').getAttribute('aria-pressed')) !== 'true');

    // Restart goes back to bar 1.
    await playButton.click();
    await page.waitForFunction(() => Number(document.querySelector('.arrangement-position [data-position]')?.getAttribute('data-position')) >= 24, null, RT);
    await drawer.getByRole('button', { name: 'Restart' }).click();
    await page.waitForFunction(() => {
      const p = Number(document.querySelector('.arrangement-position [data-position]')?.getAttribute('data-position'));
      return p >= 0 && p < 16;
    }, null, RT);
    check('playback: Restart goes back to bar 1', (await position()) < 16 && (await playingAttr()) === 'yes');
    await stopButton.click();
    await waitStatus(/^Arrangement stopped$/);
    { const r = await stoppedWithin(); check('playback: Stop ends it', r.ok, r.detail); }

    // Panic, and the transport's own Stop.
    await playButton.click();
    await page.waitForFunction(() => Number(document.querySelector('.arrangement-position [data-position]')?.getAttribute('data-position')) >= 2, null, RT);
    await page.getByRole('button', { name: 'Panic', exact: true }).first().click();
    await waitStatus(/stopped by Panic/);
    { const r = await stoppedWithin(); check('playback: Panic ends it', r.ok, r.detail); }
    await playButton.click();
    await page.waitForFunction(() => Number(document.querySelector('.arrangement-position [data-position]')?.getAttribute('data-position')) >= 2, null, RT);
    await page.getByRole('button', { name: 'Stop the track', exact: true }).click();
    await waitStatus(/^Arrangement stopped$/);
    { const r = await stoppedWithin(); check('playback: the transport Stop ends it', r.ok, r.detail); }

    // Loop: a second pass.
    await drawer.getByRole('button', { name: 'Loop' }).click();
    check('playback: Loop is a toggle', (await drawer.getByRole('button', { name: 'Loop' }).getAttribute('aria-pressed')) === 'true');
    await playButton.click();
    await page.waitForFunction(() => /pass 2/.test(document.querySelector('.arrangement-position')?.textContent ?? ''), null, { timeout: 40000 });
    check('playback: Loop plays a second pass', true);
    await stopButton.click();
    await drawer.getByRole('button', { name: 'Loop' }).click();
    await waitStatus(/^Arrangement stopped$/);

    // Live performance after it: a pad launches.
    await page.getByRole('button', { name: 'Play the track', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-playing') === 'yes', null, RT);
    await page.locator('.scene-slot').nth(1).locator('.scene-pad').click();
    await page.waitForFunction(() => document.querySelectorAll('.scene-slot')[1]?.querySelector('.scene-pad')?.getAttribute('aria-pressed') === 'true', null, RT);
    check('playback: afterwards a pad launches as ever', true);
    await page.getByRole('button', { name: 'Stop the track', exact: true }).click();
  } catch (e) {
    check('playback: the walk-through ran to the end', false, String(e.message).split('\n')[0]);
  }
  check('playback: no page errors', errors.length === 0, errors.join('; '));
  await page.close();

  // The phone, touch: the transport buttons are 44px.
  {
    const { page, errors } = await open(375, 812, { hasTouch: true, isMobile: true });
    try {
      const events = page.getByRole('button', { name: 'Take events', exact: true });
      if ((await events.getAttribute('aria-expanded')) !== 'true') await events.click();
      await page.getByRole('button', { name: 'Timeline', exact: true }).click();
      await page.waitForSelector('.arrangement:not([hidden])');
      await page.locator('.arrangement').getByRole('button', { name: 'Start an empty arrangement' }).click();
      const sizes = await page.evaluate(() => [...document.querySelectorAll('.arrangement-transport button')].map((b) => {
        const r = b.getBoundingClientRect();
        return Math.min(r.width, r.height);
      }));
      check('phone: the transport buttons are 44px', sizes.length === 3 && sizes.every((s) => s >= 43.5), sizes.join(', '));
      check('phone: no sideways page scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    } catch (e) {
      check('phone: the walk-through ran to the end', false, String(e.message).split('\n')[0]);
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
    await playbackChecks({ open, check });
  } finally {
    await browser.close();
  }
  if (failures.length) {
    console.error(`\n${failures.length} playback check(s) failed: ${failures.join(', ')}`);
    process.exit(1);
  }
  console.log('\nAll playback checks passed.');
}
