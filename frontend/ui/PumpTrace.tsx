/**
 * The sidechain's dip over one bar, as the engine reports it (Night 44): deeper is further
 * down, and the line is where the music is now. Beside it, how far the target is still down
 * when the next kick lands, which a meter can't show. Drawn from telemetry without a React
 * render; bypassed or stopped it is empty, never a made-up curve.
 */

import { useEffect, useRef } from 'react';
import { engine } from '../lib/engine';
import { PUMP_CELLS, PumpTrace as Trace } from '../lib/pump';
import type { Sidechain } from '../lib/sidechain';

/** Cells left blank ahead of the line, so the newest end of the curve can be told from the oldest. */
const GAP = 4;

function draw(canvas: HTMLCanvasElement, trace: Trace, scaleDb: number, on: boolean): void {
  const ratio = window.devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * ratio);
  const h = Math.round(canvas.clientHeight * ratio);
  const g = canvas.getContext('2d');
  if (!g || !w || !h) return;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  g.clearRect(0, 0, w, h);
  const ink = getComputedStyle(canvas);
  g.fillStyle = ink.borderTopColor;
  for (let beat = 1; beat < 4; beat += 1) g.fillRect(Math.round((beat * w) / 4), 0, Math.max(1, Math.round(ratio)), h);
  if (!on) return;
  const head = Math.floor(trace.head * PUMP_CELLS);
  g.fillStyle = ink.color;
  for (let c = 0; c < PUMP_CELLS; c += 1) {
    const db = trace.cells[c]!;
    const ahead = (c - head + PUMP_CELLS) % PUMP_CELLS;
    if (!Number.isFinite(db) || (ahead > 0 && ahead <= GAP)) continue;
    const x = Math.round((c * w) / PUMP_CELLS);
    g.fillRect(x, 0, Math.round(((c + 1) * w) / PUMP_CELLS) - x, Math.min(1, -db / scaleDb) * h);
  }
  g.fillStyle = ink.outlineColor;
  g.fillRect(Math.round(trace.head * w), 0, Math.max(1, Math.round(ratio)), h);
}

export function PumpTrace({ setting, bpm }: { setting: Sidechain; bpm: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const trace = useRef<Trace | null>(null);
  const now = useRef({ bpm, scaleDb: 12, playing: false });
  const { enabled } = setting;

  useEffect(() => {
    now.current.bpm = bpm;
  }, [bpm]);

  // The kicks heard under the old values say nothing about the new ones.
  useEffect(() => {
    now.current.scaleDb = setting.amountDb > 12 ? 24 : 12;
    trace.current?.forget();
  }, [setting]);

  useEffect(() => {
    const t = (trace.current = new Trace());
    let shown = '';
    let spoke = 0;
    let live = false;
    const paint = (on: boolean) => {
      if (canvas.current) draw(canvas.current, t, now.current.scaleDb, on);
      const down = on ? t.stillDown : null;
      const value = down === null ? '—' : `${down > -0.05 ? '0.0' : `−${(-down).toFixed(1)}`} dB`;
      if (value === shown || !text.current) return;
      shown = value;
      text.current.textContent = value;
    };
    const say = (words: string) => root.current?.setAttribute('aria-label', `Dip over one bar: ${words}`);
    const empty = () => {
      live = false;
      t.clear();
      paint(false);
      say('no reading');
    };
    empty();
    const stop = engine.subscribe((f) => {
      if (!enabled || !f.playing || f.sidechainDips === null) {
        if (live) empty();
        return;
      }
      live = true;
      t.push(f.sidechainDips.db, f.sidechainDips.seconds, f.step, 240 / now.current.bpm);
      paint(true);
      const at = performance.now();
      if (at - spoke < 250) return;
      spoke = at;
      const down = t.stillDown;
      say(down === null ? 'no dips yet' : `still ${Math.max(0, -down).toFixed(1)} dB down when the next kick lands`);
    });
    // A new width leaves the canvas blank or stretched until the next reading, and there is none while stopped.
    const resized = new ResizeObserver(() => paint(live));
    if (canvas.current) resized.observe(canvas.current);
    return () => {
      stop();
      resized.disconnect();
      trace.current = null;
    };
  }, [enabled]);

  return (
    <div ref={root} className="pump" role="img" aria-label="Dip over one bar: no reading" data-enabled={enabled ? 'true' : 'false'}
      title="How far the kick turns the music down over one bar. Still down: what is left of the dip when the next kick lands.">
      <span className="comp-meter-label">Dip</span>
      <canvas ref={canvas} className="pump-trace" />
      <span className="pump-value">
        <span className="pump-caption">Still down</span>
        <span ref={text} className="comp-meter-value">—</span>
      </span>
    </div>
  );
}
