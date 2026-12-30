# Night 26: arrangement automation (1.1)

Date: 12-22-2026. Stacked on Night 25: app `8f0f69b` (PR #43), MCP `5571906` (PR #16).
Version 1.1 development only: nothing tagged, published, deployed or merged, and the 1.0 lane
is untouched. Decision record:
[ADR-040](adr/040-arrangement-sweeps-and-document-version-2.md) (draft). Rules:
[ARRANGEMENT.md](ARRANGEMENT.md), [ARRANGEMENT_PLAYBACK.md](ARRANGEMENT_PLAYBACK.md). Guide:
[Sweeps](GUIDE.md#sweeps-in-an-arrangement-version-11).

Night 24's brief named the night and nothing more, so the scope below is this session's proposal.

## What was built

An arrangement could change scenes, fill, rise and repeat. It couldn't move one control over time.
A **sweep** does: one control, in a straight line, to a value, over a length.

| Part | Where |
|---|---|
| `sweep` event, 27 controls | `contracts/arrangement.json`, `frontend/lib/sweeps.ts` |
| Player: cue kind 5, one value a sixteenth, no allocation | `engine-core/src/arrange.rs` |
| Editor, conflicts, compiler | `frontend/lib/arrangement.ts`, `arrangement-playback.ts` |
| Knobs and faders follow | `frontend/worklets/engine-processor.ts`, `frontend/lib/instrument.ts` |
| Sweeps lane, fields, + Sweep | `frontend/ui/ArrangementDrawer.tsx` |
| MCP: `insert` and `update` of `sweep` | MCP `src/arrangements.ts` |

| Question | Answer |
|---|---|
| Which controls? | Each stem's level and echo send, and the 11 continuous effects |
| Which not? | On/off and stepped settings (scenes own those), the master level, compressor and sidechain |
| Where does it start? | From `from`, or from wherever the control is |
| Where does it end? | Exactly on `to`, and the control stays there |
| A scene lands on the way? | The scene lands, and the sweep carries on. On the sweep's last step the scene wins |
| You move the control by hand? | That sweep lets go; the others carry on |
| Refused | Two sweeps on one control at once, one under a Rise, one past the end |
| Format | Arrangement version 2, only while it holds a sweep. Projects stay at version 7 |
| Loop and stems | Unchanged. An arrangement still plays once |

## Fixed on the way

- **A mix could start from the wrong place.** Scenes and Rises an arrangement landed didn't reach
  the idle deck or the copies an auto mix starts from. They do now, and so do sweeps.
- **On a phone held sideways, the drawer's lanes couldn't be reached.** The whole sheet scrolls.

## Results

App `b9c6dce` (the commit built and synced: `73445b98`, clean tree) and `713cc20` (one more check).
Engine `e22319ad0b3af9591f0bc1b23b3189956a12674c3ccbe05c978dd37e9229ef77` (Night 25
`374c8b2d…`). MCP `d6e0645`.

| Gate | Result |
|---|---|
| Rust release tests | 459 passed, 1 ignored (Night 25: 449); clippy and fmt clean |
| Without sweeps | Byte-identical to Night 25: 40 stock renders and 8 arrangement renders. Night 23's and rc.4's pinned bytes still match |
| Arrangement rules | All pass; 40 of 40 mutants caught |
| Sweeps offline | Start, middle and end values, twice the same bytes, both rates |
| The real worklet, in Node | Scenes and sweeps reach the idle deck and the mix's copies. The scene check fails without the fix |
| Drawer | Seven sizes, 844×390 included; knobs follow in real time; a hand takes over |
| Web steps | 20/20 |
| Desktop steps | 22/22 |
| Phone PHP, WebView (emulation) | 49/49, 55/55 |
| MCP | vitest 120/120, parity 70/70, packed stdio test passed |

**NOT RUN:** listening, a real phone, an installed desktop app.

The suites' steps were run one by one, side by side, and not through `verify:web` and
`verify:desktop`. The first desktop UI run started before its server was up and failed; it passed
when run again.

## Open

- Does it sound right? A fast sweep of a resonant filter moves in sixteenths, smoothed by the
  engine, and needs ears.
- Owner: ADR-040.
