import { chromium } from 'playwright';
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const bundle = await build({ entryPoints: ['frontend/lib/snapshot.ts'], bundle: true, format: 'esm', write: false });
const { readSnapshot } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const library = JSON.parse(readFileSync('public/library/index.json', 'utf8'));
const source = async (id) => JSON.parse(readFileSync(`public/library/${id}.json`, 'utf8')).track;
// Set PLAYWRIGHT_CHROMIUM to a Chromium binary if Playwright's own is not installed.
const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM && existsSync(process.env.PLAYWRIGHT_CHROMIUM)
    ? process.env.PLAYWRIGHT_CHROMIUM
    : undefined;
const browser = await chromium.launch({ headless: true, executablePath });
const context = await browser.newContext({ acceptDownloads: true });
const page = await context.newPage();
page.on('dialog', (d) => void d.accept());
const base = process.argv[2] ?? 'http://127.0.0.1:8080';
const temp = mkdtempSync(join(tmpdir(), 'bckgrnd projects é '));
const project = () => page.evaluate(() => window.__BCKGRND_PROJECT__());
const menu = () => page.getByRole('button', { name: /^Projects ·/ }).click();
const close = () => page.getByRole('button', { name: 'Close projects', exact: true }).click();
const save = async () => {
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.startsWith('Saved '));
};
const file = async () => {
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download project file', exact: true }).click();
  const d = await downloaded; const path = join(temp, d.suggestedFilename()); await d.saveAs(path);
  return JSON.parse(readFileSync(path, 'utf8'));
};

/**
 * A rollback after an upgrade: a newer app left revisions this build can't open in the
 * same browser store. Saving from an older copy (Previous, or an import) must not move a
 * newer saved revision aside, and neither Save nor autosave may retire a newer recovery
 * copy. Seeded straight into IndexedDB, the way the newer app would have left it.
 */
async function rollback() {
  const records = () => page.evaluate(() => new Promise((resolve, reject) => {
    const r = indexedDB.open('bckgrnd-projects', 1);
    r.onerror = () => reject(r.error);
    r.onsuccess = () => { const q = r.result.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => { resolve(q.result); r.result.close(); }; };
  }));
  const put = (id, record) => page.evaluate(([id, record]) => new Promise((resolve, reject) => {
    const r = indexedDB.open('bckgrnd-projects', 1);
    r.onerror = () => reject(r.error);
    r.onsuccess = () => { const tx = r.result.transaction('projects', 'readwrite'); tx.objectStore('projects').put(record, id); tx.oncomplete = () => { r.result.close(); resolve(); }; tx.onerror = () => reject(tx.error); };
  }), [id, record]);
  const said = (text) => page.waitForFunction((t) => document.querySelector('[data-testid="project-status"]')?.textContent?.includes(t), text);
  const newer = (s, revision) => ({ ...s, revision, savedAt: new Date().toISOString(), project: { ...s.project, version: s.project.version + 1, compressor: { on: true } } });
  const row = (name) => page.locator('li', { hasText: name });

  // The Projects dialog is still open from the step before.
  if (!(await page.locator('dialog.project-dialog[open]').count())) await menu();
  await page.getByLabel('Project name', { exact: true }).fill('Rollback saved'); await save();
  const saved = await file();
  // The newer app saved over it: this build's revision is Previous, the newer one current.
  const theirs = newer(saved, saved.revision + 1);
  await put(saved.id, { previous: saved, current: theirs });
  await page.reload(); await page.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.()); await menu();
  await row('Rollback saved').getByRole('button', { name: `Previous r${saved.revision}`, exact: true }).click();
  await said('Opened Rollback saved');
  await page.getByLabel('Project name', { exact: true }).fill('Rollback edited');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await said('Save failed: A newer version of the app saved this project');
  { const r = (await records()).find((x) => x.current?.id === saved.id);
    assert.deepEqual(r.current, theirs, 'the newer saved revision is still current');
    assert.deepEqual(r.previous, saved, 'and this build\'s revision is still Previous'); }
  // Save As still keeps the work, as its own project.
  await page.getByRole('button', { name: 'Save As', exact: true }).click();
  await said('Saved Rollback edited');
  assert.ok((await records()).some((x) => x.current?.project.name === 'Rollback edited' && x.current.id !== saved.id), 'Save As wrote a new project');

  // The newer app left unsaved work beside this build's saved copy.
  const mine = { ...saved, id: 'rollback-recovery', project: { ...saved.project, name: 'Rollback recovery' } };
  const unsaved = newer(mine, mine.revision + 1);
  await put(mine.id, { current: mine, recovery: unsaved });
  await page.reload(); await page.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.()); await menu();
  let warned = 0; const count = () => { warned++; }; page.on('dialog', count);
  await row('Rollback recovery').getByRole('button', { name: 'Open', exact: true }).click();
  await said('Opened Rollback recovery');
  page.off('dialog', count);
  assert.equal(warned, 0, 'opening the saved copy says nothing: the newer unsaved work is kept, not replaced');
  await page.getByLabel('Project name', { exact: true }).fill('Rollback recovery 2');
  await said("Couldn't write the recovery copy (A newer version of the app left unsaved work");
  await save(); await page.getByLabel('Project name', { exact: true }).fill('Rollback recovery 3'); await save();
  { const r = (await records()).find((x) => x.current?.id === mine.id);
    assert.equal(r.current.project.name, 'Rollback recovery 3');
    assert.deepEqual(r.recovery, unsaved, 'two saves past its revision leave the newer recovery copy as it was'); }

  // And back again: the newer app, now this build, finds the older app's saves past its
  // unsaved work. Opening the saved copy asks first, and Recover saves that work above it.
  const back = { ...saved, id: 'rollback-return', revision: saved.revision + 4, project: { ...saved.project, name: 'Return saved' } };
  const left = { ...back, revision: saved.revision + 2, project: { ...saved.project, name: 'Return unsaved' } };
  await put(back.id, { current: back, recovery: left });
  await page.reload(); await page.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.()); await menu();
  // The page's own handler accepts the question, so Open goes ahead; this one only reads it.
  let asked = ''; const answer = (d) => { asked = d.message(); }; page.on('dialog', answer);
  await row('Return saved').getByRole('button', { name: 'Open', exact: true }).click();
  await said('Opened Return saved');
  page.off('dialog', answer);
  assert.match(asked, new RegExp(`unsaved work at r${left.revision} that the saved r${back.revision} doesn't include`), asked);
  assert.match(asked, /Choose Cancel, then Recover, to keep it/);
  await row('Return saved').getByRole('button', { name: `Recover r${left.revision}`, exact: true }).click();
  await said('Opened Return unsaved'); await save();
  { const r = (await records()).find((x) => x.current?.id === back.id);
    assert.equal(r.current.project.name, 'Return unsaved', 'the recovered work is saved');
    assert.ok(r.current.revision > back.revision, `above the older app's saves (r${r.current.revision})`);
    assert.deepEqual(r.previous, back, 'and the older app\'s save is Previous'); }
  // The Projects dialog stays open, as the steps after this one expect.
}

/**
 * Work the store won't keep is never lost quietly (Night 34): a second window's changes, and
 * edits to an older copy opened over newer unsaved work. An unsaved arrangement is asked
 * about before Open replaces it, before a reload and before quitting.
 */
async function unkept() {
  const ctx = await browser.newContext();
  const open = async (init) => {
    const tab = await ctx.newPage(); tab.setDefaultTimeout(10000); tab.asked = []; tab.accept = true;
    tab.on('dialog', (d) => { tab.asked.push(d.type() === 'beforeunload' ? 'beforeunload' : d.message()); void (tab.accept ? d.accept() : d.dismiss()); });
    if (init) await tab.addInitScript(init);
    await tab.goto(base); await tab.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.());
    return tab;
  };
  const projects = (tab) => tab.getByRole('button', { name: /^Projects ·/ }).click();
  const rename = (tab, name) => tab.getByLabel('Project name', { exact: true }).fill(name);
  const press = (tab, name) => tab.getByRole('button', { name, exact: true }).click();
  const said = (tab, text) => tab.waitForFunction((t) => document.querySelector('[data-testid="project-status"]')?.textContent?.includes(t), text);
  const row = (tab, name, button) => tab.locator('dialog li', { hasText: name }).getByRole('button', { name: button }).click();
  const record = (tab, name) => tab.evaluate((n) => new Promise((resolve) => {
    const r = indexedDB.open('bckgrnd-projects', 1);
    r.onsuccess = () => { const q = r.result.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => { r.result.close(); resolve(q.result.find((x) => x.current?.project.name === n)); }; };
  }), name);
  const kept = async (tab, name, work) => {
    for (let i = 0; i < 40; i++) { const r = await record(tab, name); if (r?.recovery?.project.name === work) return r; await tab.waitForTimeout(100); }
    assert.fail(`no recovery copy of ${work}`);
  };

  const mine = await open(); await projects(mine);
  await rename(mine, 'Elsewhere'); await press(mine, 'Save project'); await said(mine, 'Saved Elsewhere');
  await press(mine, 'Save As'); await rename(mine, 'Shared'); await press(mine, 'Save project'); await said(mine, 'Saved Shared');
  const theirs = await open(); await projects(theirs); await row(theirs, 'Shared', 'Open'); await said(theirs, 'Opened Shared');
  await rename(theirs, 'Theirs'); await press(theirs, 'Save project'); await said(theirs, 'Saved Theirs'); await theirs.close();
  await mine.bringToFront(); await rename(mine, 'Mine'); await said(mine, 'These changes have no recovery copy');
  mine.accept = false; await row(mine, 'Elsewhere', 'Open');
  await mine.waitForTimeout(500);
  assert.match(mine.asked.at(-1), /^Mine: These changes have no recovery copy.*Open Elsewhere anyway and lose them/s);
  assert.equal(await mine.getByLabel('Project name', { exact: true }).inputValue(), 'Mine', 'Cancel keeps the work open');
  await press(mine, 'Save As'); await said(mine, 'Saved Mine'); mine.accept = true;

  // Unsaved work well above the saved copy, then the saved copy opened and edited instead.
  await rename(mine, 'Song'); await press(mine, 'Save project'); await said(mine, 'Saved Song');
  for (let i = 1; i <= 5; i++) await rename(mine, `Old work ${i}`);
  const before = await kept(mine, 'Song', 'Old work 5');
  assert.ok(before.recovery.revision >= before.current.revision + 5);
  await mine.reload(); await mine.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.()); await projects(mine);
  await row(mine, 'Song', 'Open'); await said(mine, 'Opened Song');
  assert.match(mine.asked.at(-1), /unsaved work at r\d+\. Open the older saved r\d+ anyway/);
  assert.equal(await mine.locator('.save-status').textContent(), 'Saved', 'opening is not an edit');
  await rename(mine, 'New work'); assert.ok((await kept(mine, 'Song', 'New work')).recovery.revision > before.recovery.revision);
  await press(mine, 'Save project'); await said(mine, 'Saved New work');
  assert.equal((await record(mine, 'New work')).recovery, undefined, 'the save covers it');
  // Previous over unsaved work asks as well, and is kept from the start.
  await rename(mine, 'Later'); await rename(mine, 'Later still'); await kept(mine, 'New work', 'Later still');
  await press(mine, 'Close projects'); await projects(mine);
  await row(mine, 'New work', /^Previous r/); await said(mine, 'Opened Song');
  assert.match(mine.asked.at(-1), /New work has unsaved work/);
  await kept(mine, 'New work', 'Song');

  // Unsaved work that came back to what Previous holds: opening Previous is that work, kept.
  await rename(mine, 'First'); await press(mine, 'Save project'); await said(mine, 'Saved First');
  await rename(mine, 'Second'); await press(mine, 'Save project'); await said(mine, 'Saved Second');
  await rename(mine, 'Third'); await rename(mine, 'Fourth'); await rename(mine, 'First');
  const back = (await kept(mine, 'Second', 'First')).recovery.revision;
  await mine.reload(); await mine.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.()); await projects(mine);
  await row(mine, 'Second', /^Previous r/); await said(mine, 'Opened First');
  await mine.waitForTimeout(900); // past the recovery delay
  assert.doesNotMatch(await mine.getByTestId('project-status').textContent(), /no recovery copy/);
  assert.match(await mine.getByRole('button', { name: /^Projects ·/, includeHidden: true }).first().getAttribute('aria-label'), new RegExp(`r${back}\\b`));
  // A name cut at 80 never ends in half an emoji, which PHP can't read.
  await rename(mine, `${'n'.repeat(79)}🎛`);
  await kept(mine, 'Second', 'n'.repeat(79));
  await ctx.close();

  // The arrangement lives beside the project: its own file, its own warning.
  const arrange = await browser.newContext(); const tab = await arrange.newPage(); let asked = [], accept = false;
  tab.on('dialog', (d) => { asked.push(d.type() === 'beforeunload' ? 'beforeunload' : d.message()); void (accept ? d.accept() : d.dismiss()); });
  await tab.addInitScript(() => { window.BckgrndDesktop = { onClose(fn) { window.__bckgrndClose = fn; return () => {}; }, confirmClose() { window.__bckgrndClosed = true; }, onMenu() { return () => {}; } }; });
  await tab.goto(base); await tab.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.() && !!window.__bckgrndClose);
  const events = tab.getByRole('button', { name: 'Take events', exact: true });
  if ((await events.getAttribute('aria-expanded')) !== 'true') await events.click();
  await tab.getByRole('button', { name: 'Timeline', exact: true }).click();
  const drawer = tab.locator('.arrangement');
  await drawer.getByRole('button', { name: 'Start an empty arrangement' }).click();
  await drawer.getByRole('button', { name: 'Scene', exact: true }).click();
  const count = () => tab.evaluate(() => window.__BCKGRND_ARRANGEMENT__().working.events.length);
  await tab.waitForFunction(() => window.__BCKGRND_ARRANGEMENT__().dirty);
  await tab.evaluate(() => window.__bckgrndClose()); await tab.waitForTimeout(400);
  assert.match(asked.at(-1) ?? '', /^Your arrangement has changes that aren't saved as a file/);
  assert.equal(await tab.evaluate(() => !!window.__bckgrndClosed), false, 'Cancel keeps the app open');
  const empty = await tab.evaluate(() => JSON.stringify({ ...window.__BCKGRND_ARRANGEMENT__().working, events: [] }));
  const openFile = () => tab.getByLabel('Open an arrangement file').setInputFiles({ name: 'empty.json', mimeType: 'application/json', buffer: Buffer.from(empty) });
  await openFile(); await tab.waitForTimeout(400);
  assert.match(asked.at(-1), /Open empty\.json anyway and lose them/); assert.equal(await count(), 1, 'Cancel keeps the arrangement');
  accept = true; asked = []; await openFile(); await tab.waitForFunction(() => window.__BCKGRND_ARRANGEMENT__().working.events.length === 0);
  // Nothing to lose now: quitting and opening again ask nothing.
  asked = []; await openFile(); await tab.evaluate(() => window.__bckgrndClose()); await tab.waitForFunction(() => window.__bckgrndClosed);
  assert.deepEqual(asked, []);
  await drawer.getByRole('button', { name: 'Scene', exact: true }).click(); await tab.waitForFunction(() => window.__BCKGRND_ARRANGEMENT__().dirty);
  await tab.evaluate(() => { window.__bckgrndClosed = false; });
  await arrange.close();

  // A reload asks too. (The page above already agreed to close, which turns that off.)
  const web = await browser.newContext(); const page2 = await web.newPage(); const types = [];
  page2.on('dialog', (d) => { types.push(d.type()); void d.accept(); });
  await page2.goto(base); await page2.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.());
  const ev = page2.getByRole('button', { name: 'Take events', exact: true });
  if ((await ev.getAttribute('aria-expanded')) !== 'true') await ev.click();
  await page2.getByRole('button', { name: 'Timeline', exact: true }).click();
  await page2.locator('.arrangement').getByRole('button', { name: 'Start an empty arrangement' }).click();
  await page2.locator('.arrangement').getByRole('button', { name: 'Scene', exact: true }).click();
  await page2.waitForFunction(() => window.__BCKGRND_ARRANGEMENT__().dirty);
  await page2.reload(); assert.deepEqual(types, ['beforeunload']);
  await web.close();
}

/** Replacing the open track keeps its unsaved work, whenever it was made; a take not in a file is asked about. */
async function leaving() {
  const page2 = async (init) => {
    const ctx = await browser.newContext(); const tab = await ctx.newPage(); tab.setDefaultTimeout(60000); tab.asked = [];
    tab.accept = false; tab.on('dialog', (d) => { tab.asked.push(d.type() === 'beforeunload' ? 'beforeunload' : d.message()); void (tab.accept ? d.accept() : d.dismiss()); });
    if (init) await tab.addInitScript(init);
    await tab.goto(base); await tab.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.()); return tab;
  };
  const button = (tab, name) => tab.getByRole('button', { name }).first();
  const row = (tab, name) => button(tab, new RegExp(`^${name}, .* bpm$`));
  const bass = (tab) => tab.evaluate(() => window.__BCKGRND_PROJECT__().stems.bass.volume);
  const turnDown = async (tab) => { await tab.getByRole('slider', { name: 'Bass volume', exact: true }).first().press('ArrowDown'); return bass(tab); };
  const moved = (tab) => tab.waitForFunction(() => window.__BCKGRND_PROJECT__().trackId !== 'warehouse');
  const copies = (tab) => tab.evaluate(() => new Promise((resolve) => {
    const r = indexedDB.open('bckgrnd-projects', 1);
    r.onsuccess = () => { const q = r.result.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => { r.result.close(); resolve(q.result.flatMap((x) => (x.recovery ? [`${x.recovery.project.trackId} ${x.recovery.project.stems.bass.volume}`] : []))); }; };
  }));
  const keeps = async (tab, what, volume) => {
    let got; for (let i = 0; i < 30; i++) { got = await copies(tab); if (got.includes(`warehouse ${volume}`)) break; await tab.waitForTimeout(100); }
    await tab.waitForTimeout(700); assert.deepEqual(await copies(tab), [`warehouse ${volume}`], what);
    assert.equal(await tab.locator('.save-status').textContent(), 'As written', `${what}: the new track is untouched`); await tab.context().close();
  };
  const taken = async () => { // A tab with a stopped take of one fill, and the desktop's close question.
    const tab = await page2(() => { window.BckgrndDesktop = { onClose(fn) { window.__bckgrndClose = fn; return () => {}; }, confirmClose() { window.__bckgrndClosed = true; }, onMenu() { return () => {}; } }; });
    await tab.waitForFunction(() => !!window.__bckgrndClose);
    const count = (n) => tab.waitForFunction((x) => (window.__BCKGRND_RECORDING__.recording()?.events.length ?? 0) >= x, n);
    const quit = async () => { tab.asked = []; await tab.evaluate(() => { window.__bckgrndClosed = false; window.__bckgrndClose(); }); await tab.waitForTimeout(1000); return [tab.asked.join('|'), await tab.evaluate(() => window.__bckgrndClosed)]; };
    await button(tab, /^Play the track$/).click(); await tab.evaluate(() => window.__BCKGRND_RECORDING__.start());
    await tab.locator('.fill-button').click(); await count(1); await tab.evaluate(() => window.__BCKGRND_RECORDING__.stop());
    return { tab, quit, count };
  };
  const arrange = async (tab) => {
    await tab.getByRole('button', { name: 'Take events', exact: true }).click(); await tab.getByRole('button', { name: 'Timeline', exact: true }).click();
    await tab.locator('.arrangement').getByRole('button', { name: 'Arrange this take', exact: true }).click(); await tab.waitForSelector('.arrangement[data-source="working"] .arrangement-marker');
    assert.deepEqual(await tab.evaluate(() => window.__BCKGRND_ARRANGEMENT__().notes), [], 'the whole take was kept');
  };
  const playingArrangement = async (tab) => (await tab.locator('.arrangement-playhead').count()) > 0;
  await Promise.all([
    (async () => { // Another track, before the recovery copy is due.
      const tab = await page2(); const next = await row(tab, 'Acid Line').elementHandle(); const v = await turnDown(tab);
      await next.evaluate((b) => b.click()); await moved(tab); await keeps(tab, 'an edit just before switching tracks', v);
    })(),
    (async () => { // The same track again resets it: the work is not overwritten by the reset.
      const tab = await page2(); await turnDown(tab); const v = await turnDown(tab); await tab.waitForTimeout(800);
      await row(tab, 'Warehouse').click(); await tab.waitForFunction((x) => window.__BCKGRND_PROJECT__().stems.bass.volume !== x, v); await keeps(tab, 'loading the same track again', v);
    })(),
    (async () => { // Nothing autosaves during a mix, and the handover replaces the track.
      const tab = await page2(); await button(tab, /^Play the track$/).click(); await tab.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-playing') === 'yes');
      await button(tab, /^Auto mix/).click(); await button(tab, /^Mixing/).waitFor(); const v = await turnDown(tab);
      await moved(tab); await keeps(tab, 'an edit during a mix', v);
    })(),
    (async () => { // A take: asked about until it is in a file.
      const { tab, quit, count } = await taken();
      const [asked, closed] = await quit(); assert.match(asked, /^Your recorded take isn't saved as a file/); assert.equal(closed, false, 'Cancel keeps the take');
      tab.asked = []; await tab.locator('.record-toggle').click(); assert.match(tab.asked.join('|'), /^Your last take \(1 event\) isn't saved as a file/, 'a new take asks before it replaces the last');
      assert.deepEqual(await tab.evaluate(() => [window.__BCKGRND_RECORDING__.state(), window.__BCKGRND_RECORDING__.recording().events.length]), ['stopped', 1], 'Cancel keeps the last take');
      const file = tab.waitForEvent('download'); await tab.evaluate(() => window.__BCKGRND_RECORDING__.download()); await file;
      assert.deepEqual(await quit(), ['', true], 'an exported take is not asked about');
      tab.asked = []; await tab.locator('.record-toggle').click(); assert.equal(await tab.evaluate(() => window.__BCKGRND_RECORDING__.state()), 'recording'); assert.deepEqual(tab.asked, [], 'nor before a new take');
      await tab.locator('.fill-button').click(); await count(1); await tab.locator('.record-toggle').click();
      tab.accept = true; await tab.locator('.record-toggle').click(); assert.equal(tab.asked.length, 1, 'the new take is asked about too');
      assert.equal(await tab.evaluate(() => window.__BCKGRND_RECORDING__.state()), 'recording', 'OK records over it'); await tab.context().close();
    })(),
    (async () => { // A take made into an arrangement: one question, about the arrangement, until that is a file.
      const { tab, quit } = await taken(); await arrange(tab);
      const [asked, closed] = await quit(); assert.match(asked, /^Your arrangement has changes that aren't saved/); assert.ok(!asked.includes('|'), `asked once: ${asked}`); assert.equal(closed, false);
      const file = tab.waitForEvent('download'); await tab.locator('.arrangement').getByRole('button', { name: 'Save', exact: true }).click(); await file;
      assert.deepEqual(await quit(), ['', true], 'an arranged and saved take is not asked about');
      tab.asked = []; await tab.locator('.record-toggle').click(); assert.equal(await tab.evaluate(() => window.__BCKGRND_RECORDING__.state()), 'recording'); assert.deepEqual(tab.asked, [], 'nor before a new take'); await tab.context().close();
    })(),
    (async () => { // The take cleared: the unchanged arrangement is the only copy of it.
      const { tab, quit } = await taken(); await arrange(tab); await tab.evaluate(() => window.__BCKGRND_RECORDING__.clear());
      const [asked, closed] = await quit(); assert.match(asked, /^Your arrangement has changes that aren't saved/); assert.equal(closed, false); await tab.context().close();
    })(),
    (async () => { // A new take while an arrangement is open can take its place, with the usual question.
      const { tab, quit, count } = await taken(); await arrange(tab); const arr = tab.locator('.arrangement');
      const working = () => tab.evaluate(() => { const a = window.__BCKGRND_ARRANGEMENT__(); return a.working && [a.working.events.length, a.dirty]; });
      tab.asked = []; await tab.locator('.record-toggle').click(); assert.deepEqual(tab.asked, [], 'the arrangement has the first take');
      for (const n of [1, 2]) { await tab.waitForFunction(() => document.querySelector('.fill-button')?.getAttribute('aria-pressed') !== 'true'); await tab.locator('.fill-button').click(); await count(n); await tab.waitForTimeout(2500); }
      await tab.locator('.record-toggle').click();
      await arr.locator('[data-view="take"]').click(); const again = arr.getByRole('button', { name: 'Arrange this take', exact: true });
      await again.click(); assert.match(tab.asked.join('|'), /^This arrangement has changes that aren't saved as a file\. Arrange this take anyway/); assert.deepEqual(await working(), [1, true], 'Cancel keeps the arrangement');
      tab.accept = true; await again.click(); await tab.waitForSelector('.arrangement[data-source="working"] .arrangement-marker'); assert.deepEqual(await working(), [2, true], 'OK arranges the new take');
      assert.equal(await tab.evaluate(() => document.activeElement?.textContent), 'Arrangement', 'focus stays in the drawer');
      tab.accept = false; const [asked] = await quit(); assert.match(asked, /^Your arrangement has/); assert.ok(!asked.includes('|'), `one question for the new take: ${asked}`);
      const file = tab.waitForEvent('download'); await arr.getByRole('button', { name: 'Save', exact: true }).click(); await file;
      tab.asked = []; await arr.locator('[data-view="take"]').click(); await again.click(); assert.deepEqual(tab.asked, [], 'a saved arrangement is replaced without a question'); await tab.context().close();
    })(),
    (async () => { // Close: asks, ends the music it drives, and hands the question back to the take.
      const { tab, quit } = await taken(); await arrange(tab); const arr = tab.locator('.arrangement'); const shut = arr.getByRole('button', { name: 'Close this arrangement', exact: true });
      const playing = (is) => tab.waitForFunction((x) => document.querySelector('.app')?.getAttribute('data-playing') === x, is ? 'yes' : 'no');
      await shut.click(); assert.equal(await playingArrangement(tab), false);
      assert.match(tab.asked.join('|'), /^This arrangement has changes that aren't saved as a file\. Close it anyway/); assert.ok(await tab.evaluate(() => window.__BCKGRND_ARRANGEMENT__().working), 'Cancel keeps it open'); await playing(true);
      await arr.getByRole('button', { name: 'Play the arrangement', exact: true }).click(); await tab.waitForSelector('.arrangement-playhead');
      tab.accept = true; await shut.click(); await tab.waitForFunction(() => window.__BCKGRND_ARRANGEMENT__().working === null); await playing(false);
      assert.equal(await playingArrangement(tab), false, 'no playhead is left'); assert.equal(await tab.evaluate(() => document.activeElement?.textContent), 'Arrangement', 'focus stays in the drawer');
      tab.accept = false; const [asked, closed] = await quit(); assert.match(asked, /^Your recorded take isn't saved as a file/, 'the take is the only copy again'); assert.equal(closed, false);
      await arr.getByRole('button', { name: 'Arrange this take', exact: true }).click(); await tab.waitForSelector('.arrangement[data-source="working"] .arrangement-marker');
      const file = tab.waitForEvent('download'); await arr.getByRole('button', { name: 'Save', exact: true }).click(); await file;
      tab.asked = []; await shut.click(); assert.deepEqual(tab.asked, [], 'a saved one closes without a question'); assert.equal(await tab.evaluate(() => window.__BCKGRND_ARRANGEMENT__().working), null); await tab.context().close();
    })(),
  ]);
}

/**
 * Crash on launch (project version 4, ADR-022): the toggle in a pad's options, the
 * pad's mark, one undo step, save → reopen, and the launch carrying the accent to the
 * engine, read back from event 53 in the status line ("with a crash"), by a pad, by a
 * Rise's landing, and quiet under a solo.
 */
async function crashOnLaunch() {
  const slot = (i) => page.locator('.scene-slot').nth(i);
  const status = () => page.locator('.scene-status').textContent();
  const crashes = async () => (await project()).scenes.slots.map((x) => x.crash);
  const toggle = async (i, on) => {
    await slot(i).locator('.scene-menu-button').click();
    const box = page.getByRole('checkbox', { name: 'Crash on launch', exact: true });
    assert.equal(await box.isChecked(), !on);
    if (on) await box.check(); else await box.uncheck();
    await page.keyboard.press('Escape');
  };
  const said = (text) => page.waitForFunction((t) => document.querySelector('.scene-status')?.textContent === t, text, { timeout: 30000 });
  const names = (await project()).scenes.slots.map((x) => x.name);

  assert.deepEqual(await crashes(), [false, false, false, false], 'off by default');
  assert.equal(await page.locator('.scene-crash-mark').count(), 0, 'no mark until asked for');
  await toggle(3, true);
  assert.deepEqual(await crashes(), [false, false, false, true]);
  assert.equal(await slot(3).locator('.scene-crash-mark').textContent(), 'Crash on launch', 'the mark is words and an icon, not color');
  assert.equal(await slot(3).locator('.scene-crash-mark svg').count(), 1);
  assert.equal(await status(), `${names[3]} crashes on launch`);
  // One undo step takes it back, and redo returns it.
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.__BCKGRND_PROJECT__().scenes.slots[3].crash === false);
  assert.equal(await slot(3).locator('.scene-crash-mark').count(), 0);
  await page.keyboard.press('Control+Shift+z');
  await page.waitForFunction(() => window.__BCKGRND_PROJECT__().scenes.slots[3].crash === true);

  // Save → reopen: the file is the current version (v7) and carries it; a reload and Open bring it back.
  await menu(); await page.getByLabel('Project name', { exact: true }).fill('Crash café'); await save();
  const saved = await file();
  assert.equal(saved.project.version, 7);
  assert.deepEqual(saved.project.scenes.slots.map((x) => x.crash), [false, false, false, true]);
  assert.deepEqual((await readSnapshot(saved, library.tracks, source)).project.scenes.slots.map((x) => x.crash), [false, false, false, true]);
  await close();
  await page.reload(); await page.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.());
  await menu(); await page.locator('li', { hasText: 'Crash café' }).getByRole('button', { name: 'Open', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.startsWith('Opened '));
  await close();
  assert.deepEqual(await crashes(), [false, false, false, true]);
  assert.equal(await slot(3).locator('.scene-crash-mark').count(), 1);
  assert.equal(await page.locator('.save-status').textContent(), 'Saved', 'reopening is not an edit');

  // A pad launch during playback carries the accent: event 53 comes back as heard.
  await page.getByRole('button', { name: 'Play the track', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.app')?.dataset.playing === 'yes');
  await page.getByRole('button', { name: `Launch ${names[0]}`, exact: true }).click();
  await said(`${names[0]} active`);
  await page.getByRole('button', { name: `Launch ${names[3]}`, exact: true }).click();
  await said(`${names[3]} active, with a crash`);
  // A Rise's landing carries it too.
  await page.getByRole('button', { name: `Launch ${names[0]}`, exact: true }).click();
  await said(`${names[0]} active`);
  await page.getByRole('radio', { name: 'Rise into the scene over several bars', exact: true }).click();
  await page.getByRole('radio', { name: 'Rise over 2 bars', exact: true }).click();
  await page.getByRole('button', { name: `Rise into ${names[3]} over 2 bars`, exact: true }).click();
  await said(`${names[3]} active, with a crash`);
  await page.getByRole('radio', { name: 'Launch on the next bar', exact: true }).click();
  // Under a solo (the scene's own) the crash is silent, and the line says nothing of it.
  await page.getByRole('button', { name: 'Solo Kick' }).click();
  await slot(2).locator('.scene-menu-button').click();
  await page.getByRole('button', { name: 'Capture current mix', exact: true }).click();
  await toggle(2, true);
  await page.getByRole('button', { name: `Launch ${names[2]}`, exact: true }).click();
  await said(`${names[2]} active`);
  await page.waitForTimeout(1500);
  assert.equal(await status(), `${names[2]} active`, 'a crash silent under a solo is not announced');
  await page.getByRole('button', { name: 'Solo Kick' }).click();
  await page.getByRole('button', { name: 'Stop the track', exact: true }).click();
  // Stopped, a launch applies with no sound and so says nothing of a crash.
  await page.getByRole('button', { name: `Launch ${names[3]}`, exact: true }).click();
  await said(`${names[3]} active`);
  await page.waitForTimeout(500);
  assert.equal(await status(), `${names[3]} active`);
}

try {
  await page.goto(base); await page.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.());
  // An untouched track has nothing to lose: no warning, no recovery row, no "Unsaved".
  assert.equal(await page.locator('.save-status').textContent(), 'As written');
  await page.getByRole('button', { name: 'Solo Kick' }).click();
  assert.equal(await page.locator('.save-status').textContent(), 'Unsaved');
  await page.getByRole('button', { name: 'Solo Kick' }).click();
  // The dialog owns the keyboard: nothing behind it plays or cuts, and Save still works.
  await menu();
  const playingBefore = await page.locator('.app').getAttribute('data-playing');
  const cutBefore = await page.evaluate(() => document.querySelector('article.stem')?.dataset.state);
  await page.getByRole('button', { name: 'Close projects', exact: true }).focus();
  await page.keyboard.press('1');
  await page.locator('input[aria-label="Project name"]').focus();
  assert.equal(await page.evaluate(() => document.querySelector('article.stem')?.dataset.state), cutBefore);
  assert.equal(await page.locator('.app').getAttribute('data-playing'), playingBefore);
  // Typing a name keeps its spaces; only the stored name is trimmed.
  await page.locator('input[aria-label="Project name"]').fill('');
  await page.locator('input[aria-label="Project name"]').pressSequentially('My  Song ');
  assert.equal(await page.locator('input[aria-label="Project name"]').inputValue(), 'My  Song ');
  assert.equal((await file()).project.name, 'My  Song');
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.startsWith('Saved '));
  await page.getByLabel('Project name', { exact: true }).fill('My Song');
  await save();
  // A second save with nothing new keeps the rollback copy a real older revision.
  await save();
  const rows = await page.evaluate(() => new Promise((resolve) => {
    const r = indexedDB.open('bckgrnd-projects', 1);
    r.onsuccess = () => { const q = r.result.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => { resolve(q.result); r.result.close(); }; };
  }));
  const mine = rows.find((row) => row.current?.project.name === 'My Song');
  assert.ok(mine.previous && mine.previous.revision < mine.current.revision, 'repeat save kept the older revision');
  // A "Saved" notice doesn't outlive the next edit.
  await page.getByLabel('Project name', { exact: true }).fill('My Song 2');
  assert.match(await page.locator('[data-testid="project-status"]').textContent(), /^Unsaved · r\d+$/);
  // Deleting the open project's saved copy leaves it unsaved, and it can still save.
  await page.locator('li', { hasText: 'My Song' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await page.locator('li', { hasText: 'My Song' }).waitFor({ state: 'detached' });
  assert.equal(await page.locator('.save-status').textContent(), 'Unsaved');
  await save();
  // Opening the saved copy of what is open is clean, and its edits save normally.
  await page.locator('li', { hasText: 'My Song 2' }).getByRole('button', { name: 'Open', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.startsWith('Opened '));
  assert.equal(await page.locator('.save-status').textContent(), 'Saved');
  await close();
  // Import portable accepted composition before editing and saving it.
  await menu();
  const releaseBytes = readFileSync('tests/fixtures/release/edited.bckgrnd.json', 'utf8');
  await page.locator('input[type=file][aria-label="Import project file"]').setInputFiles('tests/fixtures/release/edited.bckgrnd.json');
  await page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.startsWith('Opened '));
  // A v3 release file opens as the current version (v7) with every scene's crash off, and the file is left alone.
  assert.equal(JSON.parse(releaseBytes).project.version, 3);
  { const opened = await project(); assert.equal(opened.version, 7); assert.deepEqual(opened.scenes.slots.map((x) => x.crash), [false, false, false, false]); }
  assert.equal(readFileSync('tests/fixtures/release/edited.bckgrnd.json', 'utf8'), releaseBytes);
  await close();
  await page.getByRole('button', { name: 'Edit patterns', exact: true }).click();
  await page.locator('[data-drum-cell][data-lane="clap"][data-step="1"]').click();
  await page.getByRole('button', { name: 'Bass', exact: true }).click();
  const note = page.locator('.roll-note').first(); await note.focus(); await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  const bassFader = page.locator('article.stem[aria-labelledby="stem-bass"] input[type=range]');
  await bassFader.focus(); await page.keyboard.press('ArrowDown');
  await page.locator('.scene-slot').nth(0).locator('.scene-menu-button').click();
  await page.getByRole('button', { name: 'Capture current mix', exact: true }).click();
  const original = await project();
  await menu(); await page.getByLabel('Project name', { exact: true }).fill('Night 6 café');
  await save(); const first = await file(); assert.equal(first.project.name, 'Night 6 café');
  await close();
  // A playing Full then Drop shares the original return point. Cancel must
  // restore patterns as well as mix, keep playing, and prevent a queued landing.
  await page.getByRole('button', { name: 'Play the track', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.app')?.dataset.playing === 'yes');
  await page.getByRole('button', { name: 'Launch Full', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.scene-slot')[0]?.dataset.state === 'active');
  await page.getByRole('button', { name: 'Launch Drop', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel scene', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.scene-status')?.textContent?.includes('previous mix restored'));
  assert.equal(await page.locator('.app').getAttribute('data-playing'), 'yes');
  assert.deepEqual(await project(), original);
  await menu(); await save(); const restored = await file();
  await readSnapshot(restored, library.tracks, source);
  await page.getByRole('button', { name: 'Close projects', exact: true }).click();
  await page.getByRole('button', { name: 'Stop the track', exact: true }).click();
  await page.reload(); await page.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.());
  await menu(); await page.locator('li', { hasText: 'Night 6 café' }).getByRole('button', { name: 'Open', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.startsWith('Opened '));
  assert.equal(await page.locator('.app').getAttribute('data-playing'), 'no');
  assert.deepEqual(await project(), original);
  // Failed save cannot destroy the committed revision or the in-memory work.
  await page.getByLabel('Project name', { exact: true }).fill('Unsaved work');
  await page.evaluate(() => { window.__originalPut = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = () => { throw new Error('Injected disk full'); }; });
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.includes('Save failed:'));
  assert.equal((await file()).project.name, 'Unsaved work');
  await page.evaluate(() => { IDBObjectStore.prototype.put = window.__originalPut; });
  await save();
  // Cancellation publishes no partial WAV.
  let downloads = 0; const onDownload = () => downloads++; page.on('download', onDownload);
  await page.getByRole('button', { name: 'Export WAV', exact: true }).click();
  await page.getByRole('button', { name: /^Cancel export/ }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.includes('Export cancelled'));
  assert.equal(downloads, 0); page.off('download', onDownload);
  const exporting = page.waitForEvent('download', { timeout: 60000 });
  await page.getByRole('button', { name: 'Export WAV', exact: true }).click();
  const d = await Promise.race([exporting, page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.startsWith('Export failed:')).then(async () => { throw new Error(await page.locator('[data-testid="project-status"]').textContent()); })]); const wav = join(temp, 'export.wav'); await d.saveAs(wav);
  const bytes = readFileSync(wav); assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.readUInt32LE(40), bytes.length - 44); assert(bytes.subarray(44).some((b) => b !== 0));
  // Import migration leaves the original file unchanged and opens stopped.
  const older = readFileSync('tests/fixtures/contract/v1-sparse.input.json', 'utf8');
  await page.locator('input[type=file][aria-label="Import project file"]').setInputFiles('tests/fixtures/contract/v1-sparse.input.json');
  await page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.startsWith('Opened '));
  { const migrated = (await file()).project; assert.equal(migrated.version, 7); assert.ok(migrated.scenes.slots.every((x) => x.crash === false), 'a v1 import states every crash off'); }
  assert.equal(readFileSync('tests/fixtures/contract/v1-sparse.input.json', 'utf8'), older);
  assert.equal(await page.locator('.app').getAttribute('data-playing'), 'no');
  await close();
  await crashOnLaunch();
  // A candidate may sound, but saving still records accepted working patterns.
  await page.getByRole('button', { name: 'Edit patterns', exact: true }).click();
  await page.getByRole('button', { name: 'Closed hat', exact: true }).click();
  const accepted = await project();
  await page.getByRole('button', { name: 'Humanize', exact: true }).click();
  await page.getByRole('group', { name: 'Humanize' }).getByRole('button', { name: 'Preview', exact: true }).click();
  await page.locator('.preview-bar').waitFor();
  await menu(); await page.getByLabel('Project name', { exact: true }).fill('Preview accepted'); await save(); assert.deepEqual((await file()).project.patterns, accepted.patterns);
  // Recover a later unsaved revision explicitly after a reload, never autoplay.
  await page.getByLabel('Project name', { exact: true }).fill('Recovery café');
  // waitForFunction treats a promise as true, so this has to poll for itself.
  const recovered = () => page.evaluate(() => new Promise((resolve) => {
    const r = indexedDB.open('bckgrnd-projects', 1);
    r.onsuccess = () => { const q = r.result.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => { resolve(q.result.some((x) => x.recovery?.project.name === 'Recovery café')); r.result.close(); }; };
  }));
  for (let tries = 0; !(await recovered()); tries++) {
    assert.ok(tries < 50, 'the recovery copy was never written');
    await page.waitForTimeout(100);
  }
  await page.reload(); await page.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.()); await menu();
  // Each row says when it was last written, MM-DD-YYYY, newest first.
  const rowText = await page.locator('li', { hasText: 'Preview accepted' }).first().textContent();
  assert.match(rowText, /· r\d+ · \d{2}-\d{2}-\d{4} \d{1,2}:\d{2} (AM|PM)/, rowText);
  const stamps = await page.locator('dialog li time').evaluateAll((els) => els.map((el) => Date.parse(el.getAttribute('datetime'))));
  assert.ok(stamps.every((t, i) => i === 0 || stamps[i - 1] >= t), `rows newest first: ${stamps.join(', ')}`);
  await page.locator('li', { hasText: 'Preview accepted' }).getByRole('button', { name: /^Recover r/ }).last().click();
  await page.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.includes('Opened Recovery café'));
  assert.equal(await page.locator('.app').getAttribute('data-playing'), 'no');
  assert.deepEqual((await file()).project.patterns, accepted.patterns);
  // A library update warns and opens; a render, with no one to warn, still refuses.
  const changed = await file(); const realHash = changed.source.sha256; changed.source.sha256 = 'a'.repeat(64);
  await assert.rejects(readSnapshot(changed, library.tracks, source), /Source library mismatch/);
  await assert.rejects(readSnapshot({ ...changed, source: { trackId: 'not-this-track', sha256: realHash } }, library.tracks, source, () => {}), /different track/);
  const changedPath = join(temp, 'library-changed.bckgrnd.json'); writeFileSync(changedPath, JSON.stringify(changed));
  await page.locator('input[type=file][aria-label="Import project file"]').setInputFiles(changedPath);
  await page.locator('[data-testid="source-warning"]').waitFor();
  assert.equal(await page.locator('.save-status').textContent(), 'Unsaved');
  assert.deepEqual((await file()).project.patterns, changed.project.patterns);
  assert.equal(await page.locator('.app').getAttribute('data-playing'), 'no');
  await save();
  assert.equal(await page.locator('[data-testid="source-warning"]').count(), 0);
  assert.equal((await file()).source.sha256, realHash);
  await rollback();
  // The static (Netlify) build has no /api behind it. Even a page that carries a desktop
  // token must keep using browser storage there and never call the native bridge.
  const isStatic = (await fetch(new URL('/api/tracks', base))).status === 404;
  if (isStatic) {
    const web = await browser.newContext(); const tab = await web.newPage(); const nativeCalls = [];
    await tab.route(new URL('/', base).href, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace('<head>', '<head><meta name="bckgrnd-native-token" content="test">') });
    });
    tab.on('request', (r) => { if (r.url().includes('/api/native/')) nativeCalls.push(r.url()); });
    await tab.goto(base); await tab.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.());
    await tab.getByRole('button', { name: /^Projects ·/ }).click();
    await tab.getByLabel('Project name', { exact: true }).fill('Static stays web');
    await tab.getByRole('button', { name: 'Save project', exact: true }).click();
    await tab.waitForFunction(() => document.querySelector('[data-testid="project-status"]')?.textContent?.includes('Saved Static stays web'));
    assert.equal(await tab.getByRole('button', { name: 'Reveal Export' }).count(), 0, 'static build offers no desktop file actions');
    assert.deepEqual(nativeCalls, [], 'static build never calls the native bridge');
    await web.close();
    await unkept(); await leaving();
    console.log(`PASS (static) project save/reopen/no-autoplay, v3/v1 → v7, crash on launch (toggle, mark, undo, save/reopen, pad and Rise accent, quiet under solo), Full → Drop → Cancel → save, failed save, migration, preview exclusion, recovery, newer-app revisions kept on rollback and asked about on return, export cancellation, PCM WAV (${bytes.length} bytes), browser storage despite a desktop token. Artifacts: ${temp}`);
  } else {
  // Desktop: Save As ties the project to its file, and Save keeps that file current. The
  // bridge is mocked here; ProjectFilesTest covers the real file writes.
  const desktop = await browser.newContext(); const desk = await desktop.newPage();
  desk.on('dialog', (d) => void d.accept());
  let calls = []; let fileFails = false; const chosen = '/music/song.bckgrnd.json';
  await desk.route(new URL('/', base).href, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('<head>', '<head><meta name="bckgrnd-native-token" content="test">') });
  });
  await desk.route('**/api/native/projects/*', (route) => {
    const action = route.request().url().split('/').pop(); calls.push(action);
    if (action === 'update-file' && fileFails) return route.fulfill({ status: 422, json: { message: 'the disk is gone' } });
    return route.fulfill({ json: action === 'list' ? { records: [], unreadable: ['broken.json'] } : action === 'save-file' || action === 'update-file' ? { path: chosen } : { ok: true } });
  });
  const said = (text) => desk.waitForFunction((t) => document.querySelector('[data-testid="project-status"]')?.textContent?.includes(t), text);
  const writes = () => calls.filter((c) => c === 'save-file' || c === 'write' || c === 'update-file');
  const rename = (name) => desk.getByLabel('Project name', { exact: true }).fill(name);
  const saveProject = () => desk.getByRole('button', { name: 'Save project', exact: true }).click();
  await desk.goto(base); await desk.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.());
  await desk.getByRole('button', { name: /^Projects ·/ }).click();
  // One damaged file is named, and hides nothing else.
  assert.match(await desk.getByTestId('unreadable-projects').textContent(), /One project file couldn't be read, so it isn't listed: broken\.json\. Nothing was deleted/);
  await rename('Desk song'); await desk.getByRole('button', { name: 'Save As', exact: true }).click(); await said(chosen);
  assert.deepEqual(writes(), ['save-file', 'write']);
  calls = []; await rename('Desk song 2'); await saveProject(); await said(`Desk song 2 · r`); await said(chosen);
  assert.deepEqual(writes(), ['write', 'update-file']);
  // A file that can't be written is said out loud, and the next Save retries only the file.
  calls = []; fileFails = true; await rename('Desk song 3'); await saveProject(); await said('The project file was not updated: the disk is gone');
  assert.deepEqual(writes(), ['write', 'update-file']);
  calls = []; fileFails = false; await saveProject(); await said(`Desk song 3 · r`); await said(chosen);
  assert.deepEqual(writes(), ['update-file']);
  await desktop.close();
  await unkept(); await leaving();
  // Quitting with unsaved work: the dialog promises a recovery copy only if one was written.
  // A rollback can refuse both the Save and the recovery copy (ProjectFilesTest covers why).
  // `kept: false` is a recovery write that found another window's save of this revision.
  // 'late edit': a rename lands while the recovery write is pending, so the copy (kept) doesn't
  // cover it: no promise, no quit, and the window stays open.
  for (const recovery of ['kept', 'refused', 'not kept', 'late edit']) {
    const noCopy = recovery === 'refused' || recovery === 'not kept';
    let release, recovering; const held = new Promise((r) => { release = r; }); const started = new Promise((r) => { recovering = r; });
    const quit = await browser.newContext(); const tab = await quit.newPage(); let asked = '';
    tab.on('dialog', (d) => { asked = d.message(); void d.dismiss(); });
    await tab.addInitScript(() => {
      window.BckgrndDesktop = { onClose(fn) { window.__bckgrndClose = fn; return () => {}; }, confirmClose() { window.__bckgrndClosed = true; }, onMenu() { return () => {}; } };
    });
    await tab.route(new URL('/', base).href, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace('<head>', '<head><meta name="bckgrnd-native-token" content="test">') });
    });
    await tab.route('**/api/native/projects/*', (route) => {
      const action = route.request().url().split('/').pop();
      if (action === 'write') return route.fulfill({ status: 422, json: { message: 'A newer version of the app saved this project.' } });
      if (action === 'recover' && recovery === 'refused') return route.fulfill({ status: 422, json: { message: 'A newer version of the app left unsaved work for this project.' } });
      if (action === 'recover' && recovery === 'late edit') { recovering(); return held.then(() => route.fulfill({ json: { ok: true, kept: true } })); }
      if (action === 'recover') return route.fulfill({ json: { ok: true, kept: recovery === 'kept' } });
      return route.fulfill({ json: action === 'list' ? { records: [], unreadable: [] } : { ok: true } });
    });
    await tab.goto(base); await tab.waitForFunction(() => !!window.__BCKGRND_PROJECT__?.() && !!window.__bckgrndClose);
    await tab.getByRole('button', { name: /^Projects ·/ }).click();
    await tab.getByLabel('Project name', { exact: true }).fill(`Quit ${recovery}`);
    await tab.evaluate(() => window.__bckgrndClose());
    if (recovery === 'late edit') {
      await started; await tab.getByLabel('Project name', { exact: true }).fill('Quit late edit, renamed'); await tab.waitForTimeout(300); release();
      await tab.getByText('New changes arrived while the recovery copy was written. Close again to keep them.').waitFor({ timeout: 5000 });
      await tab.waitForTimeout(500);
      assert.equal(asked, '', `no quit dialog for a copy that misses the rename: ${asked}`);
      assert.equal(await tab.evaluate(() => !!window.__bckgrndClosed), false, 'a rename during the recovery write keeps the app open');
      await quit.close(); continue;
    }
    for (let i = 0; !asked && i < 50; i++) await tab.waitForTimeout(100);
    assert.match(asked, /Your latest changes aren't saved: A newer version of the app saved this project/);
    if (noCopy) assert.match(asked, /no recovery copy either, so quitting loses them/, asked);
    else assert.match(asked, /A recovery copy stays in Projects/, asked);
    assert.equal(await tab.evaluate(() => !!window.__bckgrndClosed), false, 'Cancel keeps the app open');
    await quit.close();
  }
  console.log(`PASS project save/reopen/no-autoplay, v3/v1 → v7, crash on launch (toggle, mark, undo, save/reopen, pad and Rise accent, quiet under solo), Full → Drop → Cancel → save, failed save, migration, preview exclusion, recovery, newer-app revisions kept on rollback and asked about on return, export cancellation, PCM WAV (${bytes.length} bytes), quit dialog promises recovery only when written and still current. Artifacts: ${temp}`);
  }
} finally { await context.close(); await browser.close(); }
