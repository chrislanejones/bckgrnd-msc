/**
 * Night 24 (1.1): the kick sidechain, rendered offline on the built wasm engine.
 * docs/NIGHT24_SPEC.md, ADR-038.
 *
 * 1. Off is byte-identical to Night 23, and with the compressor on, to Night 29 (whose
 *    engine starts the compressor settled, which changed those renders). The fixed set
 *    (tools/render-set.mjs) must hash as `tests/fixtures/sidechain/night23-renders.json`
 *    records, for projects that hold a sidechain setting that is switched off. That file
 *    was written from a checkout of Night 23 (`4b66b77`), with its own renderer and
 *    engine; `night29-renders.json` from Night 29, for projects with no sidechain at all, so
 *    it also says that a sidechain set but off is the same as none. Projects with no `sidechain` at all are check-dynamics-render.mjs's set.
 * 2. On: every preset and target renders the same bytes twice, changes the render, and is
 *    never louder; a cut kick, silence and zero amount duck nothing; the arrangement
 *    render carries it at both rates, scene pattern lanes included, at exactly the plain
 *    length; a cancelled render stops; a malformed setting and an engine without the
 *    stage are refused.
 *
 * Usage:
 *   node tools/check-sidechain-render.mjs                              # check
 *   node tools/check-sidechain-render.mjs --write <file> --tree <dir>  # record from a Night 23 checkout
 *   node tools/check-sidechain-render.mjs --write-glue <file>          # record the compressor half from this tree
 * Build the engine first (pnpm run build:engine).
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRenderSet } from './render-set.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const writeTo = option('--write');
const { R, wasm, engineHash, index, warehouse, snapshotFor, arrangementInput, shaOf, arrangementSha, renderSet, CLIP } =
  await loadRenderSet(resolve(option('--tree') ?? root));

const withGlue = (p) => ({ ...p, dynamics: R.withPreset('gentle-glue') });

if (writeTo) {
  if (R.withSidechainPreset) throw new Error('The baseline must come from a tree without the sidechain (--tree).');
  const record = { plain: await renderSet(), 'gentle-glue': await renderSet(withGlue) };
  writeFileSync(writeTo, `${JSON.stringify({
    $comment: 'SHA-256 of WAV renders on Night 23 (compressor, no sidechain), without and with the Gentle Glue compressor. Written by tools/check-sidechain-render.mjs --write from a checkout of that commit, with its own renderer and engine. A project whose sidechain is off must reproduce every hash.',
    recordedWith: { appCommit: '4b66b773b90b6c1ee50b304cce22aff6476c9d81', engine: engineHash },
    renders: record,
  }, null, 2)}\n`);
  console.log(`wrote ${Object.keys(record.plain).length} + ${Object.keys(record['gentle-glue']).length} hashes (engine ${engineHash})`);
  process.exit(0);
}

const glueTo = option('--write-glue');
if (glueTo) {
  const renders = { 'gentle-glue': await renderSet(withGlue) };
  writeFileSync(glueTo, `${JSON.stringify({
    $comment: 'SHA-256 of WAV renders on Night 29 with the Gentle Glue compressor and no sidechain. They differ from Night 23 because the compressor no longer fades in under the first 10 ms (docs/NIGHT29_OPEN_ITEMS.md). Written by tools/check-sidechain-render.mjs --write-glue. A project whose sidechain is off must reproduce every hash.',
    recordedWith: { engine: engineHash },
    renders,
  }, null, 2)}\n`);
  console.log(`wrote ${Object.keys(renders['gentle-glue']).length} hashes (engine ${engineHash})`);
  process.exit(0);
}

const failures = [];
const check = (name, ok, detail) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
};
const db = (ratio) => 20 * Math.log10(ratio);

// ---- 1. Off changes nothing ----------------------------------------------------------
const recordOf = (night) => JSON.parse(readFileSync(join(root, `tests/fixtures/sidechain/night${night}-renders.json`), 'utf8'));
const setButOff = {
  enabled: false, target: 'bass', amountDb: 24, attackMs: 0.1, releaseMs: 900, mix: 0.4,
  thresholdDb: -60, ratio: 20, kneeDb: 0, keyHpfHz: 200,
};
for (const [name, night, withProject] of [['plain', 23, (p) => p], ['gentle-glue', 29, withGlue]]) {
  const record = recordOf(night);
  const got = await renderSet((p) => ({ ...withProject(p), sidechain: setButOff }));
  const want = record.renders[name];
  const differ = Object.keys(want).filter((k) => got[k] !== want[k]);
  check(`set but off, ${name}: all ${Object.keys(want).length} renders byte-identical to Night ${night} (engine ${record.recordedWith.engine.slice(0, 8)}…, now ${engineHash.slice(0, 8)}…)`,
    differ.length === 0 && Object.keys(got).length === Object.keys(want).length, differ.join(', '));
}

// ---- 2. The engine's own refusals and readings ----------------------------------------
{
  const engine = new wasm.Engine(48000);
  const base = Array.from(R.sidechainVector(R.withSidechainPreset('kick-space')));
  const at = (i, v) => new Float32Array(base.map((x, j) => (j === i ? v : x)));
  const bad = [new Float32Array(base.slice(1)), at(0, 0.5), at(1, 2), at(2, 24.5), at(3, 0), at(5, Number.NaN), at(6, Infinity), at(9, 19)];
  check('engine: refuses a short, non-boolean, unknown-target, out-of-range or non-finite setting', bad.every((v) => engine.set_sidechain(v) === false));
  check('engine: accepts the default and every preset', engine.set_sidechain(R.sidechainVector(R.SIDECHAIN_DEFAULT))
    && R.SIDECHAIN_PRESETS.every((p) => engine.set_sidechain(R.sidechainVector(R.withSidechainPreset(p.id)))));
  engine.free();
  const quiet = new wasm.Engine(48000);
  const l = new Float32Array(128), r = new Float32Array(128);
  quiet.process(l, r);
  check('engine: no reading while bypassed (NaN, not 0 dB)', Number.isNaN(quiet.take_sidechain_reduction()) && Number.isNaN(quiet.take_sidechain_key()));
  quiet.free();
}

// ---- 3. The mix render ----------------------------------------------------------------
const project = R.projectFromTrack(index.tracks.find((t) => t.id === 'warehouse'));
const render = (p) => R.renderProject(wasm.Engine, snapshotFor(p), warehouse.track, CLIP);
const plain = await render(project);
for (const preset of R.SIDECHAIN_PRESETS) {
  const p = { ...project, sidechain: R.withSidechainPreset(preset.id) };
  const a = await render(p), b = await render(p);
  check(`${preset.name}: same bytes twice, changed, never louder overall`,
    shaOf(a.wav) === shaOf(b.wav) && shaOf(a.wav) !== shaOf(plain.wav) && a.peak <= 1 && a.rms > 0 && a.rms <= plain.rms,
    `${db(a.rms / plain.rms).toFixed(2)} dB rms, peak ${plain.peak.toFixed(3)} → ${a.peak.toFixed(3)}`);
}
{
  const both = withGlue({ ...project, sidechain: R.withSidechainPreset('kick-space') });
  const a = await render(both), b = await render(both), glue = await render(withGlue(project)), duck = await render({ ...project, sidechain: R.withSidechainPreset('kick-space') });
  check('Kick Space into Gentle Glue: same bytes twice, unlike either alone', shaOf(a.wav) === shaOf(b.wav) && shaOf(a.wav) !== shaOf(glue.wav) && shaOf(a.wav) !== shaOf(duck.wav));

  // The kick cut: nothing to key from, so the only difference is arithmetic by unity gain.
  const cut = structuredClone(project);
  cut.stems.kick = { ...cut.stems.kick, muted: true };
  const cutPlain = await render(cut);
  const cutDuck = await render({ ...cut, sidechain: { ...R.withSidechainPreset('deep-pump') } });
  check('kick cut: Deep Pump leaves the mix as it is', shaOf(cutPlain.wav) === shaOf(cutDuck.wav) && shaOf(cutPlain.wav) !== shaOf(plain.wav));
  for (const [name, values] of [['Amount 0', { amountDb: 0 }], ['Mix 0', { mix: 0 }]]) {
    const r = await render({ ...project, sidechain: { ...R.withSidechainPreset('deep-pump'), ...values } });
    check(`${name}: the mix is unchanged`, shaOf(r.wav) === shaOf(plain.wav));
  }
  const worst = await render({ ...project, sidechain: { enabled: true, target: 'music', amountDb: 24, attackMs: 0.1, releaseMs: 20, mix: 1, thresholdDb: -60, ratio: 20, kneeDb: 0, keyHpfHz: 20 } });
  check('24 dB at the fastest times: finite, audible, no higher than -0.3 dBFS', worst.rms > 0 && worst.peak <= 10 ** (-0.3 / 20) + 1 / 32767, `peak ${worst.peak.toFixed(3)}`);
}

// ---- 4. The arrangement render ----------------------------------------------------------
const bare = R.projectFromTrack(warehouse.track);
const duck = { ...bare, sidechain: R.withSidechainPreset('kick-space') };
for (const sampleRate of [44100, 48000]) {
  const go = (p) => R.renderArrangement(wasm.Engine, arrangementInput(p), { sampleRate, tail: true });
  const a = await go(duck), b = await go(duck);
  const c = await go(bare);
  check(`arrangement @${sampleRate}: same bytes twice, not the plain one, exactly its length`,
    arrangementSha(a) === arrangementSha(b) && arrangementSha(c) === recordOf(23).renders.plain[`arrangement:warehouse@${sampleRate}`]
    && arrangementSha(a) !== arrangementSha(c) && a.frames === c.frames && a.musicFrames === c.musicFrames, `${a.frames} frames`);
}
{
  // Scene pattern lanes: the release fixture's Full and Drop slots, whose kick lane is
  // empty (nothing to duck to), and the same slots with a kick on every beat of their own.
  const raw = JSON.parse(readFileSync(join(root, 'tests/fixtures/release/edited.bckgrnd.json'), 'utf8'));
  const edited = R.migrateProject(raw.project, (id) => index.tracks.find((t) => t.id === id));
  const kicked = structuredClone(edited);
  for (const slot of kicked.scenes.slots.filter((x) => x.slot === 'full' || x.slot === 'drop')) {
    slot.patterns.kick = {
      id: 'scene-kick', revision: 1, lane: 'kick', length: 256,
      events: Array.from({ length: 64 }, (_, i) => ({ id: `k${i}`, step: i * 4, vel: 0.9 })),
    };
  }
  const input = (p) => {
    const base = arrangementInput(p);
    return { ...base, arrangement: { ...base.arrangement, events: [
      { id: 's1', kind: 'scene', at: 16, slot: 'full', crash: false }, { id: 's2', kind: 'scene', at: 64, slot: 'drop', crash: false },
    ] } };
  };
  const go = (p) => R.renderArrangement(wasm.Engine, input(R.migrateProject(p, (id) => index.tracks.find((t) => t.id === id))), { sampleRate: 48000, tail: false });
  const on = (p) => go({ ...p, sidechain: R.withSidechainPreset('deep-pump') });
  const [bareEdit, duckedEdit, bareKick, duckedKick] = [await go(edited), await on(edited), await go(kicked), await on(kicked)];
  check('scenes with an empty kick lane: nothing to key from, the same bytes', arrangementSha(bareEdit) === arrangementSha(duckedEdit));
  check('scenes with a kick lane of their own: ducked by it, the same length', arrangementSha(bareKick) !== arrangementSha(bareEdit)
    && arrangementSha(bareKick) !== arrangementSha(duckedKick) && bareKick.frames === duckedKick.frames,
    `${duckedKick.frames} frames, ${db(duckedKick.rms / bareKick.rms).toFixed(2)} dB rms`);

  const stop = new AbortController();
  let done = 0;
  const cancelled = await R.renderArrangement(wasm.Engine, arrangementInput(duck), { sampleRate: 48000, tail: true }, {
    signal: stop.signal,
    progress: (p) => { done = p; if (p >= 20) stop.abort(); },
  }).then(() => false, (e) => e.name === 'AbortError');
  check('a cancelled arrangement render stops part way', cancelled && done < 60, `at ${done}%`);
}

// An engine without the stage (Night 23's, or a 1.0 one) is refused, not rendered without it.
class OldEngine extends wasm.Engine {}
Object.defineProperty(OldEngine.prototype, 'set_sidechain', { value: undefined });
const refused = await R.renderProject(OldEngine, snapshotFor(duck), warehouse.track, CLIP).then(() => '', (e) => e.message);
check('an engine without the sidechain is refused for a project that has one', /no kick sidechain/.test(refused), refused);
check('and still renders a project without one', (await R.renderProject(OldEngine, snapshotFor(bare), warehouse.track, CLIP)).rms > 0);

console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll sidechain render checks passed.');
process.exit(failures.length ? 1 : 0);
