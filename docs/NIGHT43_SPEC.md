# Night 43: choosing the sidechain's sound by ear (1.1)

Nobody has listened to the sidechain's presets. Tonight makes that quick. **The app, the
engine and the presets are unchanged**; there is no new test build.

## The kit

`node tools/make-sidechain-listening.mjs <new folder>` (needs ffmpeg, about a minute) writes
`sidechain-listening.html`, one page that holds its own sound and works offline, and the same
24 clips as WAVs in `wav/`.

- Warehouse, Acid Line and Kettle, 12 to 16 seconds each, looping, with the kick in every bar.
- Off, the four presets, and three candidates, all equally loud (within 0.02 LUFS).
- Versions switch in place while the music plays. **Hide names** shuffles them for a blind pass.
- Good, Too much or Too little for each, notes, and a button that copies it all as text.

## The candidates

Deep Pump is 12 dB with a 250 ms release, and on fast tracks the music never gets back up
between kicks. How far down it still is at the top of each pump (median, 8 seconds from bar 1):

| | Warehouse, 126 | Tunnel, 128 | Acid Line, 134 | Ravetape, 136 | Kettle, 78 |
|---|---|---|---|---|---|
| Deep Pump now: 12 dB, 250 ms | -2.9 | -2.9 | -3.3 | -3.4 | -0.2 |
| Shorter: 12 dB, 160 ms | -1.3 | -1.3 | -1.6 | -1.7 | 0.0 |
| Shortest: 12 dB, 120 ms | -0.6 | -0.7 | -0.8 | -0.9 | 0.0 |
| Lighter: 9 dB, 160 ms | -1.1 | -1.1 | -1.3 | -1.4 | 0.0 |

These are numbers, not a verdict. A pump that stays down a little may be the better sound.

## Checked

The page in Chromium: 24 clips decode to whole bars, no clipping, quiet loop ends, switching
keeps the place with one voice heard, picks are per track and survive a reload, the blind pass
shows no names or curves, 360px wide fits with 44px buttons, no network requests.

**Not done:** listening. Firefox was not tried. The app's own suites were not rerun, as
nothing they cover changed.

## Next

Chris's picks. If one changes a preset, it changes in `contracts/sidechain.json` for 1.1
before release; projects store their values, so saved ones keep their sound. Then the MCP is
resynced and a new test build made.
