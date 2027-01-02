# Using bckgrnd-msc

The player's guide: what is on the screen and what every control does. Building,
testing and deploying are in [DEVELOPMENT.md](DEVELOPMENT.md); the project overview is
the [README](../README.md).

- [The screen](#the-screen)
- [The library](#the-library)
- [Stems](#stems)
- [Scenes](#scenes)
- [Editing patterns](#editing-patterns)
- [Projects and desktop](#projects-and-desktop)
- [The decks](#the-decks)
- [Controls](#controls)
- [Mixing](#mixing)
- [Sound](#sound)

## The screen

| Area | What's there |
|---|---|
| Transport (top, always visible) | Play/stop, Panic, the track, the song part and bar, the tempo, the master meter with a clip light, and whether the mix differs from the track as written. Projects shows the saved revision or unsaved changes and opens saving, recovery and export. |
| Library (left) | Tracks by section and style, with a star to keep favorites (stored in this browser only). On narrower screens it opens from the button in the transport. |
| Performance area (middle) | The two decks, the scene strip, the stems, the jog wheel and pads, loop, Release FX, and mixing to the next track. |
| Inspector (right) | **Master**: the effects rack, all knobs except the echo's note divisions. Select a stem's name to see that stem instead: its fader, its echo send, Solo and Cut. |
| Pattern editor (bottom) | Opened with **Edit patterns** beside the sound controls. Edit the drums, bass and lead one bar at a time while the track plays; see [Editing patterns](#editing-patterns). Escape closes it. |

On a phone the same panels show one view at a time: **Perform**, **Mix** and
**Edit**, from the tabs at the bottom. The transport stays at the top.

## The library

Four sections, each split into styles. Every track badge shows its bpm.

| Section | Style | Tracks | Tempo |
|---|---|---|---|
| EDM | House | Warehouse, Basement, Tunnel | 122–128 bpm |
| EDM | Deep | Night Drive, Glass | 110–116 bpm |
| EDM | Acid | Acid Line | 134 bpm |
| Hip-hop | Boom Bap | Cipher | 100 bpm |
| Hip-hop | West Coast | Boulevard | 105 bpm |
| Lofi | Chillhop | Rain, Study, Porch | 76–92 bpm |
| Lofi | Dusty | Tape, Nightbus | 80–88 bpm |
| Lofi | Jazz | Kettle | 78 bpm |
| Breaks | Garage | Southside, Pirate | 132–134 bpm |
| Breaks | Breakbeat | Bricks, Rave Tape | 130–136 bpm |
| Breaks | Liquid DnB | Lowtide, Slipstream | 172–174 bpm |

Every track is a 16-bar form in four 4-bar parts: Intro, Groove, Break, Drop. The intro is
deliberately sparse — bar 2 is kick and hats, and the stab, lead and arp don't arrive
until bar 5. There's nothing to build if it starts full.

Clicking a track plays it. Nothing starts on page load.

## Stems

Eight per track. Keys 1–8 cut them in this order.

| Key | Stem | Notes |
|---|---|---|
| 1 | Kick | Its sub is tuned to the track's root. It ducks the stems under it, which is the pump. |
| 2 | Clap | |
| 3 | Hats | 808-style metal. Shaker, rimshot and congas ride this stem on the garage, breakbeat and lofi tracks. |
| 4 | Bass | Acid Line and Rave Tape run it through a four-pole ladder filter. |
| 5 | Stab | |
| 6 | Lead | Ladder filter on the acid tracks too. |
| 7 | Pad | |
| 8 | Arp | |

The Stems panel explains how the eight sounds build the track. Each channel names
its role (such as **Short chords** for Stab or **Repeating notes** for Arp), shows
its keyboard shortcut and state, and has a vertical volume fader beside a live
audio meter. **Solo** lets you hear a sound on its own (or with other soloed
sounds); **Cut** takes it out and becomes **Bring in**. Only an explicit cut lights
that button. **Reset** restores the track's original volume for that sound.
Selecting the name opens its detailed controls, including its echo send, in the
inspector. The channels wrap into rows on smaller screens so all eight sounds are
available without sideways scrolling.

The state says why a stem is or isn't sounding:

| State | Meaning |
|---|---|
| Ready | Stopped. |
| Playing | Has notes in this bar. |
| Rests this bar | In the mix, but the song leaves it out of this bar (the stab, lead and arp wait for bar 5). |
| Cut | You cut it. |
| Solo | You soloed it. |
| Off: solo on Bass | Silent because another stem is soloed. |

Three quick selections sit above the stems: **All sounds**, **Drums only**, and
**Music only**. They change which sounds are cut and clear any solos immediately;
they leave your volume settings alone. Level, Solo, and Cut each have a short
explanation above the mixer. **Edit patterns** opens the pattern drawer.

Cut every stem and the echo and room tails fade out with them, in about 30 ms. Cut
just one and its tail rings out as usual. Solo a stem and the echo and room are
cleared first, so you hear that stem alone and not the tail of the one before it.

## Scenes

The **Scenes & comparison** panel sits below the stems: four pads, each holding a
whole mix of the track that's playing, followed by A/B comparison. Press a scene
and the mix changes at the chosen launch timing.

Each button has a short cue for its sound and a miniature eight-stem mixer, in
the same order as the Stems panel. The bars show the stored levels, with cut
sounds and sounds excluded by Solo left empty. Capturing or copying a mix updates
the preview; the original factory description is only used when it matches the
stored mix. Active, modified, and queued states stay visible on the button.

| Scene | What it does |
|---|---|
| Full | The track as written. Every stem at its own level, the effects at their defaults. |
| Sparse | The breakdown. Kick, clap, stab, lead and arp cut; hats, bass and pad carry it, with a little more room. |
| Build | The bass under half, the kick and top parts eased back, the filter closed to about 3.5 kHz with some resonance, the lows trimmed, the echo repeating longer. |
| Drop | The return. Kick and bass back at the track's level, the filter open, the pad and arp tucked under, the echo and room drier. |

The factory scenes are written relative to each track's own mix, so Drop never
pushes a stem past the track's level and never touches **Master**.

A scene holds every stem's level, echo send, Cut and Solo, and twelve knobs: Cutoff,
Resonance, Low, Mid, High, Echo time, Feedback, Return, Room mix, Decay, Width and
Balance. Tempo, swing, Master, the loop and the playhead stay out of it, so a launch
never moves the beat or the volume.

**Switch on** picks when a pad lands: **Now**, **Next beat**, or **Next bar**,
which is the default. The engine keeps the time on its own sample clock, not the
browser's, so a launch lands on the step, before that step's notes, at any tempo and
through a loop. The levels and effects glide in, the same as when you move them by
hand.

| What the pad says | Meaning |
|---|---|
| Sending… | The request is on its way to the engine. |
| Queued · Bar 5 | It lands at the start of bar 5. Press the same pad again to cancel it. Press another pad and that one launches instead, on the same bar. |
| Active | The engine applied it. A pad never reads Active before the sound has changed. |
| Active · Modified | A knob or fader has moved since. Press the pad to go back to the scene. |
| Available after mix | Scenes wait while Auto mix is running. |

While stopped, a scene applies at once and playback stays stopped.

**Rise** is the fourth Switch on choice. Pick 2, 4 or 8 bars beside it, then press a
pad: instead of switching on one step, the mix climbs into that scene over that many
bars, starting on the next bar line and ending exactly on a bar line. Every level and
knob moves in a straight line, one step at a time, and you can watch the knobs turn.
Sounds the scene brings in fade up from silent; sounds it cuts fade out and switch off
at the end. Pattern lanes the scene changes land on the bar where the rise ends.

| What the pad says | Meaning |
|---|---|
| Rise · Bar 5 | It starts climbing at bar 5. Press the pad again to cancel. |
| Rising · 2 of 4 | Bar 2 of 4. The line along the bottom of the pad fills bar by bar. |
| Active | It got there. |

Press a rising pad again and the mix glides back to where it started. A knob or fader
you move during a rise is yours from then on: the rise stops driving it, a cancel
leaves it alone, and the scene reads Active · Modified when it lands. A rise needs
playback, and Stop, a seek, a scratch, a brake, a track change or Panic cancel it.
Press another pad and that one takes over from wherever the mix got to.

**Cancel** clears the active scene and any queued launch, then immediately restores
the mix from before you started choosing scenes. It also restores any pattern lanes
those scenes changed. Switching between scenes keeps the same return point;
choosing a scene after Cancel starts a new one. Playback continues as it was.

**Shift+1–4** launch Full, Sparse, Build and Drop, on the Switch on timing. They do
nothing while you're typing in a field or have a knob focused.

A pad press only ever launches, so a click in the middle of a set can't overwrite a
scene. Everything else is in each pad's `…` menu:

| Menu item | What it does |
|---|---|
| (the description) | What the stored mix does, or a custom-mix note after it is captured or changed. |
| Capture current mix | Stores the current mix in that slot. A held Echo or Filter isn't part of it, only the mix under it. |
| Rename… | Up to 40 characters. A blank name is refused. |
| Duplicate to | Copies this scene into one of the other three slots. |
| Reset to factory | Puts the factory version back. |

Scenes stay with the track while it's loaded. Nothing saves them yet, and loading
another track starts it on its own factory scenes.

### Fill

**Drum fill** plays the track's one-bar drum fill, starting on the next bar, then drops
back into the groove as it is by then. Each track's fill is its own phrase-ending
bar with a change on the last beat, so it sounds like that track and not a stock drum
break. It only replaces the kick, clap and hats patterns, and it never brings back a
stem you cut.

The button reads **Fill · Bar 5** while it waits. Press it again to cancel. It's
disabled while the fill plays, while Auto mix runs, and while stopped, because a fill
needs playback.

### Compare A/B

Below the scene controls, with separate capture and listening buttons. It has
nothing to do with Deck A and Deck B: it's two mixes of the same track, on the same
deck and the same playhead, for this session only.

Capture **A**, change something, capture **B**, then flip between them. Each switch
lands on the Switch on timing, same as a scene. Move something while listening to B
and it reads **B · Modified**; **Update B** stores the change. A works the same way.
**Keep current** keeps what you're hearing and closes the comparison. **Exit
comparison** goes back to the mix from before the first capture. No scene is
overwritten either way, and loading another track closes the comparison.

## Editing patterns

The pattern editor changes the track itself, not just the mix. Edits land in the
music at the next bar while it plays, and at once while stopped. The playhead never
jumps to what you're editing.

The header says three things: what you're **Editing** (lane, bar, part), what's
**Playing**, and the **Change**: *Queued for bar 6*, then *In the music*.
**Follow playback** keeps the editor on the playing bar until you pick a bar or
start an edit. **Hear bar** jumps there and loops it.

| Lane | How |
|---|---|
| Drums (kick, clap, closed and open hat) | Press an empty step to add a hit, a hit to remove it; drag along a row to paint. The velocity row under the grid: drag a bar, or select several (Shift-click, **Select bar**) and **Set together** or **Adjust together**, or type a value. Making a hit quiet never removes it. |
| Bass, Lead | Click to add a note, drag to move, drag its right edge to change its length; arrow keys nudge, Alt+arrows resize. A note can't land on another one. Chords stay chords. |
| Stab, Pad, Arp | Shown with their chords, not editable yet. |

**Copy**, **Paste**, **Duplicate to** and **Clear** say what they act on, for one
lane or all four drums. **Undo** and **Redo** (Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z) step
back through every edit, one gesture at a time, even while the track plays.

**Humanize** moves velocities a little: seeded, with an amount, and it keeps the
accents if you ask. **Vary** asks the PHP side for a new take on the four-bar part
on screen: Subtle, Moderate or Adventurous, by seed. The same seed gives the same
take. Bass and lead vary only in rhythm, because no track records its harmony yet.
Either way you hear a **preview** first: **Keep** makes it one undoable edit,
**Revert** puts the original back, and the mix you set while listening stays.
**Lock lane** (and Lock on a hit or note) keeps it out of Humanize and Vary. The
static build can only vary the tracks as written, and says so for a phrase you've
changed.

A scene captured after editing remembers those lanes and brings them back when it
launches. Save the project to retain them. The waveforms and stem activity follow
the accepted revision actually sounding; queued edits stay identified in the editor.

## Projects and desktop

Click the revision-aware save status to open Projects. Save, Save As, reopen a
saved/recovery/previous revision, import or download a `.bckgrnd.json` file, and
export WAV. Open always starts stopped. Recovery never reruns an export. A failed
save keeps the working composition and prior committed copy. Browser storage is
local to its origin; explicitly import a downloaded project into the desktop.

Projects own their patterns and scenes. A track change starts a new identity.
Open/New/Import wait for an active crossfade; asynchronous writes and exports
capture their project and revision before starting. A/B is session-only: Keep
current or capture a scene to preserve it. Held gestures and unaccepted previews
are excluded. Full → Drop → Cancel restores the original mix and replaced lanes,
preserves playback, and saving records that restored composition.

The musical contract is v3, wrapped in snapshot v1 with renderer and source hashes.
Unknown newer versions are refused. Old imports leave the input file untouched.
Exports use a fresh isolated engine and an immutable revision, independently of
live playback. Project-wide Undo includes mix, scene and pattern changes.

Linux development: `composer native:install`, then `composer dev:desktop`
(`php artisan native:run --installer=pnpm`). Build with `php artisan native:build linux x64`.
Install the generated tar archive using `sh scripts/install-linux.sh /path/to/archive.tar.xz`,
or install the `.deb` with the system package manager. Launch **bckgrnd-msc** from
the desktop menu. Manual installs retain previous versions and project data.
Automatic updates are disabled. See [the native inventory](NIGHT6_INVENTORY.md)
for storage paths, security settings and candidate limitations.

## The decks

Two decks, A and B, each with a waveform drawn from the arrangement. One is live; the
other holds whatever is in Next. Cutting a stem thins the live waveform.

| On the waveform | What it does |
|---|---|
| Drag | Scratches. The playhead holds where you grabbed it and the drag sets the speed: back plays the recent past in reverse, holding still is silence. Let go and the song drops in at the step under the head. |
| Tap | Jumps to that point. |
| `[ ]` brackets | The four song parts, named along the bottom. The live part lights up. |

You can only scratch the live deck, and not while a mix is running.

### Jog wheel

| Gesture | What it does |
|---|---|
| Touch | Drags the tempo down, like a hand on a spinning record. Resting still keeps dragging. |
| Turn forward / back | Bends the tempo up / down. |
| Wind back 80°, or flick back fast | Backspin. |
| Let go | The tempo snaps back. The disc coasts to a stop (the coast is visual only). |
| Arrow keys / Space | Bend / backspin, when the wheel has focus. |

The label turns at 33⅓ rpm while the deck plays, except under reduced motion.

### Deck pads

| Pad | What it does |
|---|---|
| Cue | Jumps the playhead back to the start. |
| Brake | Slows the transport to a stop on a curve. |
| Echo | The echo throw, while held: feeds the whole mix into the delay and opens the feedback up. Let go and the repeats ring out. |
| Filter | While held, closes the filter to about 880 Hz with a resonant edge, 1.5 dB quieter so it isn't louder than open. The inspector's heading reads **Filter · held**, and the knob keeps showing the mix under it. |
| Bend + / Bend − | Pushes the tempo while held, then returns it. |
| Backspin | Reverses the last 1.35 s of output and spins it back. |

Echo and Filter sit on top of the mix instead of changing it. Let go and you hear the
mix as it is now: hold Filter, launch Drop, let go, and it's Drop's open filter that
comes back. They also let go on their own when the window loses focus or the tab is
hidden, and they're off while Auto mix runs.

Three ways out, kept apart on purpose:

| Button | What it does |
|---|---|
| Cancel (scene strip) | Clears the scene selection and queued launch, restoring the mix from before scene choices. |
| Release FX (under the pads) | Lets go of a held Echo or Filter. The mix stays exactly as it is. |
| Panic (in the transport; in the bottom dock on phones) | Stops both decks, cancels the queued scene and fill, lets go of every held effect, clears the echo and room tails, and abandons a running Auto mix. |

## Controls

The continuous controls in the inspector are knobs. Each one:

| Gesture | What it does |
|---|---|
| Drag up / down | Turns it. A full sweep is 180 px. Hold **Shift** for ten times finer. |
| Drag round | Turns it with the hand instead, when **Knobs turn by dragging** is set to **Round** (at the bottom of the inspector, remembered in this browser). |
| Double-click / double-tap | Back to its default. So does the **Reset** badge, which appears once it has moved. |
| Click the value | Type one: `1.2k`, `-6 dB`, `35%`, `kill`, `open`. Enter sets it, Escape leaves it. |
| Keyboard | Arrows step 1% (Shift 0.1%), Page Up/Down 10%, Home/End the ends, Delete resets, Enter types a value. A knob that holds fixed steps (the compressor's 0.5 dB) moves at least one of them per press. |

| Control | What it does |
|---|---|
| Loop | 1, 2, 4, 8 or 16 bars, snapped to a bar boundary. Click the lit one to turn it off. |
| Tempo | Retimes the grid, the duck recovery and the delay together. Whole BPM, 60–180. |
| Swing | Pushes every other sixteenth late. |
| Cutoff | One tape-style lowpass sweep, 240 Hz to 18 kHz, exponential under the hand. Reads **Open** at the top. |
| Resonance | The filter's Q as it closes, 0.5 to 6. It fades out over the last tenth of the cutoff's travel, so an open filter stays transparent. |
| Low / Mid / High | Isolators: low shelf 180 Hz, mid bell 1 kHz, high shelf 3.2 kHz. Unity at twelve o'clock, **Kill** at the bottom, +2.9 dB at the top. |
| Echo time | 1/16, 1/8T, 1/8, 1/8. (default), 1/4, 1/4. — the stem echo's delay. Click the lit one to turn the echo off; what's already in it rings out. |
| Feedback | How long the echo keeps repeating, 0–90%. |
| Return | How loud the echo comes back. The echo throw holds feedback and return open while you hold it and gives them back after. With the echo off, both are disabled: they have nothing to act on. |
| Room mix / Decay | The room under the mix: 0–50%, and 0.2 to 2.5 s. |
| Width | 0% is mono, 100% as mixed, up to 150%. |
| Balance | Turn it left and the right speaker fades out; turn it right and the left one does. Both play at full in the middle. Reads **R 10 %** on screen between the ends. |
| Master | Output level, in dB. |
| Stem fader | The stem's level. Double-click it, or press Delete on it, to go back to the track's own level. |
| Echo send (per stem) | How much of the stem feeds the echo. Each stem starts at its own amount and goes back there with a new track. |
| Master meter | Left and right peak of what leaves the engine, in the transport. Turns amber near the limiter. The **Clip** light holds for two seconds after any sample goes past full scale, which can only happen while a crossfade adds two decks together. |
| Space | Play / stop. |
| Shift+1–4 | Launch Full, Sparse, Build or Drop, on the Switch on timing (or rise into it, with Rise on). Not while typing or with a knob focused. |

Nothing moves the sound in a step. Every fader, cut, solo, send and knob glides
over 12–30 ms in the engine, so cutting a stem mid-note, slamming a fader or
hammering Cut doesn't click (`engine-core/tests/smoothing.rs`). A whole drag, a held
arrow key or a typed value is one edit, which is what undo will step through.

## Compressor (version 1.1)

The inspector's **Comp** tab is a compressor on the whole mix, after the effects and
before Width, Balance, Master and the limiter. It starts bypassed, and a project that
never turns it on plays exactly as it did in 1.0.

| Control | What it does |
|---|---|
| On / Bypassed | Turns it on or off, with a 10 ms fade, so it never clicks. Bypassed keeps your values, and the knobs are disabled while it is off. |
| Preset | Gentle Glue, Punch, Parallel or Podcast Bed. Picking one turns the compressor on and sets every value at once, as one undo step. The menu says **Custom** once you move a knob away from it. |
| Reset | Back to the default: bypassed, the Gentle Glue values. |
| GR | Gain reduction, as the engine reports it: how many dB the compressor is taking off right now. It shows **—** while the compressor is bypassed, never a made-up zero. |
| Threshold | −60 to 0 dB. Louder than this gets turned down. |
| Ratio | 1:1 (no compression) to 20:1. |
| Attack / Release | How fast it clamps down (0.1–100 ms) and lets go (20–1000 ms). |
| Knobs / Matrix | Set Threshold and Ratio with knobs, or together from a [grid](#knobs-or-matrix-version-11). |
| Advanced: Knee | 0 dB is a hard knee; up to 12 dB eases in around the threshold. |
| Advanced: Makeup | 0 to +12 dB back on after compression. The limiter still holds −0.3 dBFS. |
| Advanced: Mix | How much of the compressed mix is blended with the dry one (Parallel uses 35%). |

| Preset | Threshold | Ratio | Attack | Release | Mix | For |
|---|---|---|---|---|---|---|
| Gentle Glue | −18 dB | 2:1 | 12 ms | 140 ms | 100% | A light hold on the whole mix |
| Punch | −20 dB | 4:1 | 25 ms | 100 ms | 100% | Firmer, with the attacks let through |
| Parallel | −24 dB | 4:1 | 8 ms | 120 ms | 35% | A squashed copy under the dry mix |
| Podcast Bed | −20 dB | 2.5:1 | 15 ms | 200 ms | 100% | A steadier music level under a voice you add elsewhere |

Every preset has makeup at 0 dB, so turning one on makes the mix a few dB quieter
(Gentle Glue about 4 dB on Warehouse). Turn Makeup or Master up to match by ear.
**Podcast Bed does not duck to a voice**: it listens only to the music. Ducking under a
voice is the MCP companion's job. Ducking under the kick is the
[Kick sidechain](#kick-sidechain-version-11).

The setting is saved with the project, comes back with undo and redo, and stays when you
change tracks, like Master. Scenes, fills, takes and arrangements don't change it.
A 1.0 app refuses 1.1 projects by name rather than opening them without the compressor.

## Kick sidechain (version 1.1)

The inspector's **Side** tab turns the bass, or all the music, down each time the kick
hits, then lets it back up. It starts bypassed, and a project that never turns it on plays
exactly as before. The drums are never turned down.

| Control | What it does |
|---|---|
| On / Bypassed | Turns it on or off, with a 10 ms fade. Bypassed keeps your values. |
| Preset | Picking one turns the sidechain on and sets every value, as one undo step. **Custom** means you have moved a value since. |
| Reset | Back to the default: bypassed, the Kick Space values. |
| Trigger | The kick, as you hear it: after its fader, Cut and Solo. Cut the kick and nothing ducks. |
| Ducks | **Bass** alone, or **Music**: bass, stab, lead, pad and arp. |
| Kick meter | How loud the kick reaches the detector. "quiet" when there is none. |
| GR meter | How far the music is turned down right now. Both show **—** while bypassed. |
| Dip | The same over one bar, as it happens: deeper is further down. **Still down** is how much of the dip is left when the next kick lands. Near 0 means the music gets all the way back up. Empty while bypassed or stopped. |
| Amount | The most it may turn down, 0 to 24 dB. |
| Attack / Release | How fast it dips (0.1–100 ms) and comes back (20–1000 ms). A long release under a fast kick never quite comes back. |
| Mix | Blends the ducked signal with the original. |
| Knobs / Matrix | Set Amount and Release with knobs, or together from a [grid](#knobs-or-matrix-version-11). |
| Advanced: Threshold, Ratio, Knee | How loud the kick must be, and how much of the Amount it earns. |
| Advanced: Key filter | Takes the lowest notes out of what the detector hears (20–500 Hz). You never hear this filter. |

| Preset | Ducks | Amount | Attack | Release | For |
|---|---|---|---|---|---|
| Subtle Space | Music | 3 dB | 5 ms | 100 ms | A small dip under each kick |
| Kick Space | Music | 6 dB | 2 ms | 180 ms | Clear room for the kick |
| Deep Pump | Music | 12 dB | 2 ms | 250 ms | Music that breathes with the kick |
| Tight Bass | Bass | 6 dB | 2 ms | 80 ms | Only the bass, back quickly |

- **The tracks already pump a little.** Each has a fixed dip built into its sound. The
  sidechain adds to it, so a House track with Deep Pump moves a lot.
- **Echo and room tails ring through.** What a ducked sound sends to the echo is ducked too,
  but the tails are shared with the drums and are left alone.
- During a **Beat Repeat** you hear the ducking that was captured in the loop, while the
  meters follow the music running silently underneath.
- In a deck mix, each track ducks only to its own kick.
- The MCP's ducking under a narration is separate and comes after: use both and the music
  dips for the kick and for the voice.

Like the compressor, it is saved with the project, undoes, stays when you change tracks,
and is not changed by scenes, fills, takes or arrangements.

## Knobs or Matrix (version 1.1)

**Comp** and **Side** each have a **Knobs / Matrix** switch. The matrix is a grid of sixteen
starting points for the two controls that shape the sound most:

| Tab | Down the side | Across the top |
|---|---|---|
| Side | Amount: 2, 4, 6, 12 dB | Release: 60, 120, 180, 250 ms |
| Comp | Threshold: −6, −12, −18, −24 dB | Ratio: 1.5, 2, 4, 8 to 1 |

- Picking a cell sets both values at once, as one undo step. Everything else stays as it was,
  and the other controls are still knobs beside it.
- It is the same setting the knobs show. Turn a knob, pick a preset or undo, and the lit cell
  follows. When a value isn't one of the cells, the corner says **Custom** and the exact
  values are written beside the switch. Opening the matrix never changes them.
- While the stage is bypassed the cells are disabled, as the knobs are. Turn it on first.
- With a keyboard, the arrows, Home and End move between cells without changing the sound, and
  **Enter** picks. Space is still play and stop.
- Which view you use is remembered in this browser, for both tabs. It isn't part of a project.

## Loudness (version 1.1)

The master meter shows peaks. **Loudness** shows how loud the music sounds, in LUFS, the
scale streaming services and broadcasters use. It sits under the compressor in the **Comp**
tab, so you can compare a setting on and off at the same loudness.

| Reading | What it is |
|---|---|
| M | Momentary: the last 400 ms |
| S | Short-term: the last 3 seconds |
| I | Integrated: the whole listen, with quiet stretches left out |
| TP | True peak: the highest level so far, between the samples too, in dBTP |

**I** and **TP** start again when you press Play or Cue, start an arrangement, load a track, finish an
auto mix, or press Reset. Stop keeps them. **—** means there is nothing to read yet, or silence.

### Exporting at a loudness

In **Projects → Export**, choose **Loudness**. It works for the current mix and the arrangement.

| Choice | Target | For |
|---|---|---|
| As mixed | none | The file as you hear it. The default |
| Streaming | −14 LUFS | Music services |
| Podcast | −16 LUFS | Spoken word and beds |
| Broadcast | −23 LUFS | Television and radio (EBU R128) |

- The whole file is turned up or down by **one amount**. It is never limited or compressed, so
  the mix sounds the same, only louder or quieter.
- It stops before the true peak passes −1 dBTP. Many tracks stop a little short of −14 for that
  reason, and the message after the export says so.
- Every export says what the file measures. Normalizing takes twice as long, because the music
  is measured first.
- The choice is for this window's exports. It isn't saved in the project.

## Exporting stems (version 1.1)

Stems are the separate parts of the music (kick, clap, hats, bass, stab, lead, pad, arp), one
file each, to take into another music program. In **Projects → Export**, choose the current mix
or the arrangement, set **Files** to **Stems**, and press **Export stems**.

You get one ZIP of WAV files, numbered like the mixer: `1 Kick.wav`, `4 Bass.wav`. Put them all
at the start of the timeline. They are the same length, so they line up, and together they
sound like the mix.

- **`9 Transitions.wav`** holds the rises and crashes, which belong to no stem.
- **A stem that is silent the whole way**, because you cut it or it has nothing to play, is left
  out. The message after the export names it.
- **Your echo, room and master settings are in the stems.** So is the ducking from the
  compressor and sidechain, even with the kick's file turned off.
- **Loudness** works as it does for one file: the mix is measured, and every stem gets the same
  change.
- If a stem would be too loud for a file on its own, all of them are turned down together, and
  the message says by how much.
- **The desktop app checks for disk space first**, on its own disk and where you save. A long set
  needs the space twice while it saves: up to about 3.2 GB for ten minutes at 48 kHz.
- **In a browser, the set waits on your disk**, in storage only this page can see, until the
  download has it. That copy goes half an hour later, or the next time you open the app or export
  after that. In a private window, or with little storage left, it waits in memory instead: up to about 2 GB.
- Files are 24-bit stereo. The limit is ten minutes of music. Stems are large, about 17 MB a
  minute each, and a phone can save up to 768 MB at once, about five minutes.

## Sweeps in an arrangement (version 1.1)

A sweep moves one control over time: close the filter over eight bars, fade the bass out, open
the echo into a drop. Open the **Arrangement** drawer, make or open an arrangement, and press
**+ Sweep**.

| Field | What it does |
|---|---|
| Control | What moves: an effect, a stem's level or a stem's echo send |
| From | **Where it is** starts from wherever the control is then. **Set a value** jumps there first |
| To | Where it ends |
| Length | From one beat to 16 bars |

- Sweeps on different controls can run together: the Sweeps lane adds a row for each.
- One control does one sweep at a time, and a sweep can't sit under a Rise, which moves every
  control itself.
- For a shape, put sweeps end to end.
- As it plays, the knobs and faders move. Move one yourself and it's yours until its next sweep.
  Low, Mid and High go together.
- What the sweeps moved over a whole play is one step for Undo: undo once and the controls are
  back where they were.
- A scene that lands during a sweep changes everything else. On the sweep's last step, the scene
  wins.
- After the end the control stays where the sweep left it, as after a scene.
- Exports play the same sweeps.
- An arrangement with a sweep needs version 1.1. Without one, 1.0 still opens it.

## Mixing

| Control | What it does |
|---|---|
| Next | The track Auto mix will bring in. The idle deck always shows it. |
| Auto mix | Crossfades to Next. The new track starts on a phrase boundary of the old one (or the next bar, if the phrase is too far off), at the old tempo, then eases to its own tempo over about twelve seconds. |
| Continuous mix — stem swap | At bar 12 it hands over to Next, and each handover steps the groups on: full mix, no drums, no music. Runs until you turn it off. |
| Continuous mix — song after song | The same handover, with the groups left alone. |

## Sound

Besides the stems, the engine adds a few things of its own.

| What | Where it's heard |
|---|---|
| Transitions | A noise riser into the Drop, a crash on its downbeat, a downsweep into the Break. Darker and quieter on lofi. They sit outside the stems, so no cut or solo stops them, and they only fire when playback actually crosses the seam — not on a jump, and not when a loop wraps back to one. None plays while a stem is soloed, and launching a scene never makes one. |
| Master chain | Stereo-linked glue compressor (fixed), saturator, the isolators and filter, the [Compressor](#compressor-version-11) when it's on, then a safety limiter with a −0.3 dBFS ceiling. |
| Echo | A stereo ping-pong: repeats alternate left and right. |
