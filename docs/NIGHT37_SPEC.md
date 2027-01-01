# Night 37: the save fixes in 1.0.0

Chris's choice: put Night 36's save fixes into 1.0.0 and rebuild it. 01-01-2027, branch `claude/release-1.0`.

## The build

- App 1.0.0: `b445d9e`, build `0d8c218892b3`. Same engine (`9fa823f3`), project format and arrangement format.
- The packages from Night 32 (`05e4e88`) and Night 34 (`9c69dd4`) must not be released.
- The MCP's 1.0.0 is paired with this build. Its engine, contracts, library and runtime are byte-identical to before.

## Fixed

| What happened | Now |
|---|---|
| An edit made under 400 ms before switching tracks, or during a mix, was lost | It's kept as a recovery copy |
| Loading the same track again replaced its recovery copy | The copy stays |
| Quitting or reloading dropped a recorded take without asking | The app asks, until the take is in a file |
| A 30-minute desktop export sometimes failed after the whole render | The file is copied straight to disk |

The first three are `9d1e594`, the same change as 1.1's `2be594e`.

The last one was found tonight. Night 34 raised PHP's limits so a long export would fit, and its one check passed. Reading
the file whole needs up to twice its size when PHP has to move it, so it depended on luck: 2 of 6 reads of a 346 MB body
failed with the packaged PHP. 1.1 sends exports in pieces and isn't affected.

## Checks on `b445d9e`

| Check | Result |
|---|---|
| `verify:web` | 14 of 14 |
| `verify:desktop` | 16 of 16, in two runs: the five browser parts first hit a server left over from an earlier run, and were rerun on fresh ones |
| PHPUnit, root / phone | 358 (1 skipped) / 49 |
| Rust | 392 passed, 1 ignored |
| WebView, emulated phone | 55 of 55 |
| MCP | 105 tests, 58 of 58 renders byte-identical, packed install |
| rc.5 → 1.0.0 → reinstall → rc.5, installed `.deb` | Projects unchanged |
| 1.1 → 1.0.0 → 1.1, installed `.deb` | The 1.1 save is refused, kept, and opens again in 1.1 |
| `verify-native`, installed `.deb` and tar | Pass |
| The save cases above, installed `.deb` | Pass, and all the work is there after a relaunch |
| A 30-minute arrangement, installed `.deb` | 346 MB, header correct, twice. PHP peaks at 372 MB (635–792 MB before) |

The installed checks ran on a virtual display.

**Not run:** listening, a real desktop, Pixel 5, Windows, macOS, iOS, the Docker image.

## Left

- Recording a new take replaces the last one without asking.
- A take that was arranged and saved is still asked about until it's exported.
- An unchanged arrangement made from a take isn't asked about.
