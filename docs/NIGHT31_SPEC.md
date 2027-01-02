# Night 31: known small bugs

Date: 12-30-2026. No new features. Nothing tagged, published, deployed or merged. App `4aee400`,
on PR #47. The engine, contracts and file formats are unchanged, so the MCP needs no resync.

## Fixed

**The top bar ran off the right edge** between 1180 and 1439 px, cutting into Panic.

| State | Over, at 1280 px wide |
|---|---|
| Touch screen (the parked bug) | 32 px |
| With a mouse, once a take is recorded. **Not known before** | 36 px |
| Touch screen, with a take | 80 px |

The sizes are what the bar needed beyond its own margin. Room now comes from the gaps. With a take, the
save status shows as its icon, as it already did below 1280. On touch with a take, the tempo moves under
the track name. Nothing changes with a mouse until there is a take.

**`build:static` accepted any PHP.** PHP 8.3 rounds one Basement value differently and quietly rewrote
`basement.json`. It now stops before changing anything unless `php` is 8.4 or newer.

**The interface check took about 12 minutes.** Its eight parts now run side by side in up to three lanes
in `verify:desktop`, and take under 5. No check was removed. `node tools/verify-ui.mjs <url> --only rise,fills`
runs some of them; without `--only` it runs everything, as before. `VERIFY_LANES=1` uses one lane.

**The test suite left PHP servers running.** `artisan serve` starts a second process that outlived it and
kept the port, so a later run could test an older build. The suite now stops both, and refuses to start on a
port that already answers.

## Checks

| Check | Result |
|---|---|
| `verify:desktop` | 33 of 33, in 19 minutes |
| `verify:web` | 24 of 24 |
| Phone PHPUnit | 51 |
| Phone WebView, **emulated** | 56 of 56 |
| MCP PR #20 against this build | Every vendored file identical |

Both suites ran as the single commands, not step by step. Rust was not rerun: `engine-core` is unchanged.

The new top-bar checks cover four states with mouse and touch, from 1024 to 1600 px. On Night 30's build,
the six affected states fail and the other two pass.

**Not run:** listening, a real touch screen or desktop, a new package, Pixel 5, Windows, macOS, iOS.

## Left

- At 900 px on a touch screen with a take, the track name is cut short. Nothing leaves the screen.
- The Night 30 test package doesn't have these fixes. None of them affects its listening list.
