/**
 * Night 28: everything 1.1 adds, at once, on the built engine. Each stage has its own checks;
 * these are about what they do to each other.
 *
 * 1. The compressor, Deep Pump, a hot echo and room, sweeps over a scene, a fill, a Rise and
 *    a Beat Repeat, at both rates: same bytes twice, finite, under the limiter's ceiling, and
 *    the stems still add up to it.
 * 2. Panic and Stop in the middle, then Play: silence arrives, stays exact silence at the
 *    end, nothing jumps, and the music comes back.
 *
 *   node tools/check-combined.mjs
 */
import { resolve } from 'node:path';
import { loadRenderSet } from './render-set.mjs';

process.on('uncaughtException', (e) => { console.error(`FAIL  ${e.message}`); process.exit(1); });
const { R, wasm, index, snapshotFor, arrangementInput, arrangementSha, libraryOf, CLIP } = await loadRenderSet(resolve(import.meta.dirname, '..'));
const failures = [];
const check = (name, ok, detail) => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); if (!ok) failures.push(name); };

function loaded(id) {
  const p = R.projectFromTrack(index.tracks.find((t) => t.id === id));
  p.dynamics = { ...R.withPreset('punch'), makeupDb: 12 };
  p.sidechain = R.withSidechainPreset('deep-pump');
  Object.assign(p.params, { 'fx.echoReturn': 1, 'fx.echoFeedback': 0.8, 'fx.reverbMix': 0.5, 'fx.echoTime': 0.5, 'fx.filterQ': 6 });
  for (const s of Object.values(p.stems)) Object.assign(s, { volume: 1, send: 1 });
  return p;
}
const CEILING = 10 ** (-0.3 / 20) + 1 / 32767;

for (const sampleRate of [44100, 48000]) {
  const input = arrangementInput(loaded('warehouse'));
  input.arrangement.version = 2;
  input.arrangement.events.push(
    { id: 's1', kind: 'sweep', at: 0, target: 'fx.filter', length: 2, from: 1, to: 0.1 },
    { id: 's2', kind: 'sweep', at: 2, target: 'fx.filter', length: 60, to: 1 },
    { id: 's3', kind: 'sweep', at: 0, target: 'fx.echoFeedback', length: 64, from: 0, to: 0.8 },
    { id: 's4', kind: 'sweep', at: 40, target: 'kick.volume', length: 24, from: 1, to: 0 },
  );
  input.arrangement.events.sort((a, b) => a.at - b.at);
  const settings = { sampleRate, tail: true };
  const a = await R.renderArrangement(wasm.Engine, input, settings), b = await R.renderArrangement(wasm.Engine, input, settings);
  const pcm = Buffer.concat(a.chunks);
  let peak = 0;
  for (let i = 0; i < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)) / 32767);
  check(`${sampleRate}: all of it at once renders the same twice, under the limiter's ceiling`, arrangementSha(a) === arrangementSha(b) && peak > 0.5 && peak <= CEILING, `peak ${peak.toFixed(4)}, ${a.loudness.integratedLufs.toFixed(1)} LUFS`);

  let parts = R.STEM_LANES.map(() => []);
  const set = await R.renderStems(wasm.Engine, { source: 'arrangement', input, settings }, { chunk: (lane, x) => parts[lane].push(x), restart: () => { parts = R.STEM_LANES.map(() => []); } });
  const lanes = parts.map((p) => Buffer.concat(p));
  const down = 10 ** (set.trimDb / 20);
  let worst = 0;
  for (let i = 0, o = 0; i < pcm.length; i += 2, o += 3) {
    let sum = 0;
    for (const l of lanes) sum += l.readIntLE(o, 3) / 0x7fffff;
    worst = Math.max(worst, Math.abs(sum / down - pcm.readInt16LE(i) / 32767));
  }
  check(`${sampleRate}: and its stems still add up to it`, worst < 6.2e-4 / down, `off by ${worst.toExponential(1)}, set turned down ${-set.trimDb} dB`);
}

for (const how of ['panic', 'stop']) for (const sampleRate of [44100, 48000]) {
  // The mix renderer drives it; this only presses the button and listens.
  const at = Math.round((3 * sampleRate) / 128), again = Math.round((9 * sampleRate) / 128);
  const blocks = [];
  let n = 0, finite = true, last = [0, 0], jumpBefore = 0, jumpAfter = 0;
  class Pressed extends wasm.Engine {
    process(l, r) {
      if (n === at) this[how]();
      if (n === again) this.play();
      super.process(l, r);
      let top = 0;
      for (let i = 0; i < l.length; i++) {
        if (!Number.isFinite(l[i]) || !Number.isFinite(r[i])) finite = false;
        top = Math.max(top, Math.abs(l[i]), Math.abs(r[i]));
        const j = Math.max(Math.abs(l[i] - last[0]), Math.abs(r[i] - last[1]));
        if (n < at && n > sampleRate / 256) jumpBefore = Math.max(jumpBefore, j);
        if (n >= at && n < again) jumpAfter = Math.max(jumpAfter, j);
        last = [l[i], r[i]];
      }
      blocks.push(top); n++;
    }
  }
  const p = loaded('acid');
  p.params['fx.echoFeedback'] = 0.3; p.params['fx.reverbDecay'] = Math.min(p.params['fx.reverbDecay'], 1);
  await R.renderProject(Pressed, snapshotFor(p), libraryOf('acid').track, { ...CLIP, startSeconds: 0, seconds: 12, sampleRate });
  const quiet = Math.max(...blocks.slice(again - 40, again)), back = Math.max(...blocks.slice(again + 40));
  check(`${sampleRate}: ${how} mid-music, then Play: goes quiet without a jump and comes back`, finite && quiet < 0.001 && jumpAfter <= jumpBefore && back > 0.3,
    `6 s on ${quiet.toExponential(1)}; largest step ${jumpBefore.toFixed(3)} playing, ${jumpAfter.toFixed(3)} after; back at ${back.toFixed(2)}`);
}
console.log(failures.length ? `\n${failures.length} failed: ${failures.join('; ')}` : '\nAll combined checks passed.');
process.exit(failures.length ? 1 : 0);
