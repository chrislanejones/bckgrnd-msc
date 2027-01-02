/**
 * Installed Linux upgrade and rollback: 1.0 -> 1.1 -> 1.0 -> 1.1 on one profile (Night 30).
 * Run one phase per installed version, as a normal user, on X11 or Xvfb:
 *   A on 1.0: save twice. B on 1.1: open, use the matrix, save. C on 1.0: the 1.1 save is
 *   refused, kept, and rc.5's own edit becomes the recovery copy. D on 1.1: all still there.
 * Usage: UPGRADE_DIR=<scratch folder> node tools/verify-upgrade.mjs A|B|C|D
 * It uses this user's own ~/.config/bckgrnd-msc: run it with a test account.
 */
import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process'; import { mkdirSync, openSync, writeFileSync, readFileSync, readdirSync } from 'node:fs'; import { createHash } from 'node:crypto'; import { isDeepStrictEqual as eq } from 'node:util';
const phase = process.argv[2], T = process.env.UPGRADE_DIR ?? process.cwd(), port = 9333; let bad = 0;
const check = (n, ok, d = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${phase}: ${n}${d ? ' — ' + d : ''}`); if (!ok) bad++; };
const put = (n, v) => writeFileSync(`${T}/${n}.json`, JSON.stringify(v)); const get = (n) => JSON.parse(readFileSync(`${T}/${n}.json`));
const poll = async (f, ms = 25000) => { const u = Date.now() + ms; while (Date.now() < u) { try { const r = await f(); if (r) return r; } catch {} await new Promise(r => setTimeout(r, 100)); } throw Error('timed out ' + f); };
const store = process.env.HOME + '/.config/bckgrnd-msc/storage/app/projects';
const files = () => Object.fromEntries(readdirSync(store, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => { const p = `${e.parentPath}/${e.name}`; return [p.slice(store.length + 1), createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 12)]; }));
mkdirSync(`${T}/shots`, { recursive: true }); execFileSync('cc', [new URL('native-close.c', import.meta.url).pathname, '-o', `${T}/close`, '-lX11']);
const before = (() => { try { return files(); } catch { return {}; } })();
const log = openSync(`${T}/app-${phase}.log`, 'a');
const child = spawn(process.env.NATIVE_BINARY ?? '/opt/bckgrnd-msc/bckgrnd-msc', ['--remote-debugging-address=127.0.0.1', `--remote-debugging-port=${port}`], { cwd: T, stdio: ['ignore', log, log] });
const errors = [];
try {
  await poll(() => fetch(`http://127.0.0.1:${port}/json/version`).then(r => r.ok));
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); const page = await poll(() => browser.contexts()[0]?.pages()[0]);
  if (phase === 'D') page.once('dialog', d => { console.log('     asked:', d.message()); void d.accept(); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.(), {}, { timeout: 20000 });
  const proj = () => page.evaluate(() => window.__BCKGRND_PROJECT__());
  const menu = () => page.getByRole('button', { name: /^Projects ·/ }).click(); const shut = () => page.getByRole('button', { name: 'Close projects', exact: true }).click();
  const status = () => page.locator('[data-testid="project-status"]').textContent(); const until = (t) => page.waitForFunction(x => document.querySelector('[data-testid="project-status"]')?.textContent?.includes(x), t, { timeout: 15000 });
  const save = async () => { await page.getByRole('button', { name: 'Save project', exact: true }).click(); };
  const cell = async (step) => { await page.getByRole('button', { name: 'Edit patterns', exact: true }).click(); await page.locator(`[data-drum-cell][data-lane="clap"][data-step="${step}"]`).click(); await page.keyboard.press('Escape'); };
  const row = (n) => page.locator('li', { hasText: n }); const shot = (n) => page.screenshot({ path: `${T}/shots/${phase}-${n}.png` });
  const quit = async () => { page.on('dialog', d => { console.log('     dialog:', d.message()); void d.accept(); }); const ids = execFileSync('xdotool', ['search', '--name', '^bckgrnd-msc$'], { encoding: 'utf8' }).trim().split('\n'); const id = ids.find(i => Number(/WIDTH=(\d+)/.exec(execFileSync('xdotool', ['getwindowgeometry', '--shell', i], { encoding: 'utf8' }))?.[1]) > 300); execFileSync(`${T}/close`, [id]); await poll(() => child.exitCode !== null, 20000); };
  check('starts stopped', await page.locator('.app').getAttribute('data-playing') === 'no');
  const version = (await proj()).version ?? (await proj()).schemaVersion; console.log('     project version in memory:', version, '| status:', await page.getByRole('button', { name: /^Projects ·/ }).getAttribute('aria-label'));
  if (phase === 'A') {
    await cell(2); await menu(); await page.getByLabel('Project name', { exact: true }).fill('Upgrade'); await save(); await until('Saved '); put('A1', await proj());
    await shut(); await cell(6); await menu(); await save(); await until('Saved '); put('A2', await proj()); check('saved twice, edits differ', !eq(get('A1'), get('A2')));
    check('the project is on disk', Object.keys(files()).length > 0, JSON.stringify(files()));
  }
  if (phase === 'B' || phase === 'D') {
    const want = get(phase === 'B' ? 'A2' : 'B');
    await page.waitForTimeout(1500); check('launching changes no saved file', eq(files(), before), JSON.stringify([before, files()]));
    await menu(); await shot('projects'); await row(phase === 'B' ? 'Upgrade' : 'Upgrade').first().getByRole('button', { name: 'Open', exact: true }).click(); await until('Opened ');
    const now = await proj(); const { version: v1, ...a } = want, { version: v2, ...b } = now; const diff = Object.keys({ ...a, ...b }).filter(k => !eq(a[k], b[k]));
    check('opens with the same music and settings', diff.length === 0, `version ${v1} -> ${v2} ${diff}`); check('opened stopped', await page.locator('.app').getAttribute('data-playing') === 'no');
    if (phase === 'B') {
      await shut(); await page.locator('.inspector-head').getByRole('button', { name: 'Sidechain', exact: true }).click();
      await page.getByRole('switch', { name: /sidechain/i }).first().click(); await page.getByRole('radio', { name: 'Matrix', exact: true }).first().click(); await page.locator('[role=gridcell]').nth(13).click(); await page.waitForTimeout(300); await shot('matrix');
      const p = await proj(); check('a matrix pick is in the project', p.sidechain?.amountDb === 12 && p.sidechain?.releaseMs === 120, JSON.stringify(p.sidechain));
      await menu(); await save(); await until('Saved '); put('B', await proj()); put('Bfiles', files()); put('Brec', JSON.parse(readFileSync(`${store}/${Object.keys(files()).find(k => k.endsWith('.json'))}`)));
    } else check('the 1.1 settings survived the round trip', eq(now.sidechain, want.sidechain), JSON.stringify(now.sidechain));
  }
  if (phase === 'C') {
    await page.waitForTimeout(1500); check('launching rc.5 over 1.1 work changes nothing on disk', eq(files(), before));
    await menu(); await shot('projects'); console.log('     list:', (await page.locator('.project-dialog li').allTextContents()).join(' | '));
    const r = row('Upgrade').first(); const open = r.getByRole('button', { name: 'Open', exact: true });
    if (await open.count()) { await open.click().catch(() => {}); await page.waitForTimeout(800); } console.log('     Open ->', await status()); await shot('open');
    check('rc.5 does not load the 1.1 project', !(await proj()).sidechain && !/^Opened/.test(await status()), await status());
    const prev = r.getByRole('button', { name: /^Previous/ }); check('the rc.5 save is still offered as Previous', await prev.count() === 1); await prev.click(); await until('Opened '); 
    const { ...x } = await proj(); check('Previous is the rc.5 work', eq(x, get('A2')));
    await shut(); await cell(10); await page.waitForTimeout(2500); await menu(); await save(); await page.waitForTimeout(1500); const st = await status(); await shot('save'); check('Save refuses to replace the newer work, and says why', /newer version/i.test(st), st);
    const rec = JSON.parse(readFileSync(`${store}/${Object.keys(files()).find(k => k.endsWith('.json'))}`)), was = get('Brec');
    check('the 1.1 save and the rc.5 save below it are unchanged on disk', eq(rec.current, was.current) && eq(rec.previous, was.previous)); check("rc.5's own edit is kept as the recovery copy", !!rec.recovery && rec.recovery.project !== undefined);
  }
  check('no page errors', errors.length === 0, errors.join('; ')); await quit().catch(e => check('quits', false, String(e))); await browser.close().catch(() => {});
} catch (e) { check('ran to the end', false, e.stack.slice(0, 900)); } finally { if (child.exitCode === null) child.kill('SIGKILL'); }
process.exit(bad ? 1 : 0);
