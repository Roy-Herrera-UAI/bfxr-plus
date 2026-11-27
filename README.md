# Bfxr Plus

A fork of [Bfxr2](https://github.com/increpare/bfxr2), the browser sound-effect generator for games by
[increpare](https://github.com/increpare), with tools for the part that comes *after* generating a sound:
shaping it, checking it, comparing it with the rest of a game's sounds, and exporting it ready to use.

**[▶ Open the live demo](https://roy-herrera-uai.github.io/bfxr-plus/)**

![Bfxr Plus with the Polish panel on the right](docs/screenshots/app.png)

Plain JavaScript and Web Audio, no framework and no runtime dependencies. Everything runs locally in the browser.

## Try it

- **In the browser:** [roy-herrera-uai.github.io/bfxr-plus](https://roy-herrera-uai.github.io/bfxr-plus/)
- **Single file:** download [`standalone/Bfxr-Plus.html`](standalone/Bfxr-Plus.html) and open it in a browser. It works offline.
- **From source:**

  ```sh
  node tools/serve.js      # http://localhost:8095
  ```

## What's new compared with Bfxr2

### Polish: after-effects on every synth

Every one of the 23 synths gets the same post-processing chain, saved per sound:

- **Peak / normalize** to a target level, with every export capped at -1 dBFS.
- **Low-pass, high-pass** and **Tame 2–5k**, a peaking cut in the range where retro sounds get fatiguing.
- **Compress**, **Max length** and **Trim silence**.
- **Pitch** in semitones, either *Speed* (changes length, like a sampler) or *Keep length* (time-stretched).
- **De-pop:** *Soften hits* ramps sudden level jumps; *Fade in* and *Fade out* remove clicks at the edges.

Settings can carry across generators, be locked to the same values for all sounds, or be saved and loaded as `.bfxpolish` presets.

<img src="docs/screenshots/polish.png" alt="Polish panel" width="240">

### Level and harshness readout

A live meter plus **peak**, **average (RMS)**, **length** and **share of energy above 2 kHz**, labeled
*soft*, *bright* or *harsh*. This makes it possible to spot the one sound that is louder or more piercing than the rest
before a player does.

### Repeat test

Plays the current sound N times at a set interval with random pitch and volume variation, the way it would sound when
triggered repeatedly in a game (footsteps, gunfire, coin pickups).

### Sound Board

Keep sounds from any synth on one board, with their Polish applied. Compare their loudness and harshness side by side, then:

- **Game session test:** 30 seconds of the board played at random, weighted by each sound's *How often* setting and with slight pitch and volume variation, to hear the mix as a player would.
- **Export WAVs (.zip)** of the whole board, or save and load the board as a file.
- **Edit** sends a sound back to its synth tab.

![Sound Board](docs/screenshots/board.png)

### Mixfxr: four layers

The mixer grew from two sources to four (A–D). Each layer can be a random preset from any synth or one of your own
saved sounds, with its own delay, pitch, level, reverse, mute and solo preview. Mixes that would clip are scaled
down instead of hard-clipped.

![Mixfxr with four layers](docs/screenshots/mixfxr.png)

### Smaller additions

- **Typed values:** a number box next to every slider for exact values. Polish and Repeat test boxes also accept values past the slider's range.
- **Preview volume:** a listening-only level shared by all tabs and the Sound Board; it doesn't change exports or the meter.
- **`.bfxrp` files** store a sound together with its Polish. Copy and Paste carry Polish too.
- **Backward compatible:** plain `.bfxr` files, `.bcol` collections, older saves and share links still load. A save
  without Polish data plays exactly as it did before.

## Engineering notes

- **Architecture:** synth DSP (`js/audio/*_DSP.js`) is pure functions from parameters to a 44.1 kHz `Float32Array`,
  with no DOM access. Polish (`js/Polish.js`) is a separate post-processing stage on that buffer, so it works the same
  for every synth and for the Sound Board.
- **Deterministic rendering:** sounds are rendered from a seeded RNG, so a saved parameter set always produces the same
  audio. Output is finite, bounded, edge-faded and length-capped.
- **Tests:** `npm test` runs 326 tests in 43 files with Node's built-in test runner, loading the browser sources into a Node
  `vm` context. Most come from Bfxr2 and check synth output (finite, bounded, deterministic) and old share links;
  this fork adds suites for Polish pitch modes, de-pop and the `.bfxrp`/`.bfxpolish` round trips, and updates the
  Mixfxr ones for four layers.
- **Embeddable library:** `lib/bfxrlib.min.js` packages every synth and preset behind a small `bfxr.play()` / `bfxr.preset()`
  API for use in games, with no dependencies (see [`lib/example.html`](lib/example.html)).

```sh
npm ci
npm test               # test suite (about 45 s)
node compile.js        # build the minified site into bin/
npm run build:lib      # rebuild lib/bfxrlib.js and lib/bfxrlib.min.js
```

`tools/` holds the offline research tooling inherited from Bfxr2 (Python and C++), which isn't needed to run the app.

Built with AI pair-programming (Claude Code); the project notes in [`CLAUDE.md`](CLAUDE.md) are the conventions it follows.

## Credits and license

Bfxr2 and every synth engine are by [increpare (Stephen Lavelle)](https://github.com/increpare/bfxr2); Footsteppr is
ported from Obiwannabe's Pure Data footstep generator. Bfxr Plus adds the features listed above.

MIT licensed. See [LICENSE](LICENSE).
