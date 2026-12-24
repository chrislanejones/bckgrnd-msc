/**
 * Night 28: what a stem export really holds while it is made, in Chromium on Linux: every
 * browser process's memory and the disk its Blobs use, sampled from /proc.
 *
 *   node tools/measure-export-memory.mjs <url> <seconds of music> [--rate 48000] [--profile <dir>]
 *
 * A profile on a small file system shows what a full disk does.
 */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const [url, seconds] = [args[0], Number(args[1])];
const profile = option('--profile') ?? mkdtempSync(join(tmpdir(), 'bckgrnd-memory-'));
const executablePath = process.env.PLAYWRIGHT_CHROMIUM && existsSync(process.env.PLAYWRIGHT_CHROMIUM) ? process.env.PLAYWRIGHT_CHROMIUM : undefined;
const context = await chromium.launchPersistentContext(profile, { executablePath, args: ['--no-sandbox'], acceptDownloads: true });
const page = context.pages()[0] ?? await context.newPage();
await page.addInitScript(() => localStorage.setItem('bckgrnd-msc:arrangement-open', 'open'));
await page.goto(url, { waitUntil: 'networkidle' });
await page.locator('.arrangement').getByRole('button', { name: 'Start an empty arrangement', exact: true }).click();
const bars = await page.evaluate((s) => {
  const ed = window.__BCKGRND_ARRANGEMENT__();
  const lengthBars = Math.floor((s * ed.working.bpm) / 240);
  ed.load({ ...ed.working, lengthBars }, []);
  return lengthBars;
}, seconds);

const procs = () => readdirSync('/proc').filter((p) => /^\d+$/.test(p)).flatMap((pid) => {
  try {
    const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    if (!cmd.includes(profile) && !/--type=/.test(cmd)) return [];
    if (!/chrom/.test(cmd)) return [];
    const type = /--type=([\w-]+)/.exec(cmd)?.[1] ?? 'browser';
    return [[type, Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))[1]) / 1024]];
  } catch { return []; }
});
const sample = () => { const s = {}; for (const [t, mb] of procs()) s[t] = (s[t] ?? 0) + mb; s.total = Object.values(s).reduce((a, b) => a + b, 0); return s; };
const disk = () => Number(execFileSync('du', ['-sm', profile]).toString().split('\t')[0]);
const before = sample(), disk0 = disk(), peak = { ...before };
let peakDisk = 0;
const timer = setInterval(() => {
  const s = sample();
  for (const [k, v] of Object.entries(s)) peak[k] = Math.max(peak[k] ?? 0, v);
  try { peakDisk = Math.max(peakDisk, disk() - disk0); } catch { /* a file went while du looked */ }
}, 500);
// Whether the page still answers: the longest a timer was held up.
await page.evaluate(() => { let last = performance.now(); window.__held = 0; setInterval(() => { const now = performance.now(); window.__held = Math.max(window.__held, now - last - 50); last = now; }, 50); });

await page.getByRole('button', { name: /^Projects ·/ }).first().click();
const group = page.locator('dialog.project-dialog').getByRole('group', { name: 'Export' });
await group.getByRole('radio', { name: 'Arrangement' }).click();
await group.getByRole('radio', { name: 'Stems' }).click();
await group.getByRole('radio', { name: `${Number(option('--rate', '48000')) / 1000} kHz` }).click();
const t0 = performance.now();
const download = page.waitForEvent('download', { timeout: 1_500_000 }).catch(() => null);
await group.getByRole('button', { name: 'Export stems' }).click();
await page.waitForFunction(() => /Exported|failed|Nothing/.test(document.querySelector('[data-testid="project-status"]')?.textContent ?? ''), null, { timeout: 1_500_000, polling: 250 });
const said = await page.getByTestId('project-status').textContent();
let bytes = null, broken = null;
if (/Exported/.test(said)) { const d = await download; broken = await d.failure(); if (!broken) bytes = statSync(await d.path()).size; }
clearInterval(timer);
const laggard = await page.evaluate(() => Math.round(window.__held));
const mb = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]));
console.log(JSON.stringify({ seconds, bars, rate: option('--rate', '48000'), took: Math.round((performance.now() - t0) / 1000), zipMB: bytes && Math.round(bytes / 1048576), beforeMB: mb(before), peakMB: mb(peak), blobDiskMB: peakDisk, longestHoldMs: laggard, broken, said }));
await context.close();
if (!option('--profile')) rmSync(profile, { recursive: true, force: true });
