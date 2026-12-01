# Bfxr Plus

Personal fork of Bfxr2 (browser sound-effect synths, plain JS, no framework). One user.
Docs are agent notes only: don't add READMEs, plans or user-facing docs unless asked.
The exception is the public `README.md` (screenshots in `docs/screenshots/`); keep its feature list in step with the app.
`tools/` (offline Python/C++ research tooling) has its own `tools/CLAUDE.md`.

## Commands

- Test: `npm test` (`node --test tests/*.test.js`, ~45 s).
- Serve: `node tools/serve.js` (or preview config `bfxr-plus`, port 8095). Runs unbuilt from `index.html` + `js/`.
- Build site: `node compile.js` -> wipes and rewrites `bin/` (committed).
- Build library: `npm run build:lib` -> `lib/bfxrlib{,.min}.js`; needed after changing `js/globals.js`, `js/audio/`, `js/synths/` or `js/library/`.
- Compile also runs `insert_templates.js`. If `js/synths/templates.js` then shows only line-ending changes, `git checkout` it.

`standalone/Bfxr-Plus.html` (committed, single file) has no build script. After `compile.js`, make it from `bin/index.html`:
remove the `favicon.ico` `<link>`; replace every `img/*.svg` and `favicon.svg` reference with a
`data:image/svg+xml;base64,` URI of that file in `bin/`, with CRLF converted to LF first.

Files may be CRLF in the working tree; scripted edits must preserve it.

## Live demo and untracked folders

- Every merge to `main` and every push to `main` must also refresh the live demo: run `node compile.js`, rebuild `standalone/Bfxr-Plus.html`, and commit `bin/` with the change. A push touching `bin/` triggers the GitHub Pages deploy (`.github/workflows/pages.yml`).
- Never track `saved_profiles/` or `saved_sounds/` (they are in `.gitignore`).

## Testing in the built-in browser

Keep the page silent: the pane has no tab-mute tool. After every load or reload, before any playback, run via `javascript_tool`:
`const o=AudioNode.prototype.connect; AudioNode.prototype.connect=function(d,...a){ if(d instanceof AudioDestinationNode) return d; return o.call(this,d,...a); }; try{Polish.monitor&&Polish.monitor.disconnect()}catch(e){}`
The AudioContext clock keeps running, so the playhead still animates.

## Layout

- `index.html`: script order between `SCRIPT_INCLUDES` markers is read by `compile.js`, `build-library.js` and tests.
- `js/audio/*_DSP.js`: pure renderers, 44.1 kHz mono `Float32Array`, no DOM.
- `js/synths/*.js`: parameter definitions and recipes. `SynthBase` <- `Bfxr`, `Footsteppr`, `Transfxr`; `PresetSynth` <- the rest.
- `js/Tab.js` UI per synth; `js/index.js` tab registration; `js/SaveLoad.js` persistence, files, share links.
- `js/Polish.js` after-effects DSP; `js/PolishPanel.js` panel + shared Polish state (extends `Tab.prototype`); `js/Board.js` Sound Board.
- `js/globals.js` display names (UI names differ from engine names, e.g. Bouncr = "Bonks"). Saved data uses engine names.
- `tests/helpers/synth-context.js`: `createContext(synthNames)` loads sources into a Node vm.

## Data formats and compatibility

- Tab sound entry: `[name, paramsJSON, originalParamsJSON, polishObject]`. Stored in localStorage `save_data` and `.bcol`.
- `.bfxrp` (what Save writes) and Copy: `{synth_type, version, file_name, params, polish}`. Plain `.bfxr` (no `polish`) must keep loading.
- `.bfxpolish`: `{type:"bfxr_polish", version:1, polish}`.
- Shared Polish: localStorage `polish_shared` = `{settings, locked}`. `settings` seeds new sounds in every tab; `locked` overrides
  per-sound Polish without overwriting it. Read through `tab.current_polish()` / `tab.polish_for(file)`.
- New Polish fields need a default that leaves old saves sounding the same (e.g. `pitchMode:"speed"`).
- Changing anything that affects cached audio must reset `synth.sound_params`.
- Share links (`?sfx=`) omit Polish. `Bfxr`/`Footsteppr` links are positional over sorted parameter names; other synths use
  named `@2` links. Adding or removing a parameter needs a migration in `SaveLoad.shallow_dict_deserialize` (`additions` map)
  so older links still read correctly.
- Retired synths (Chattr, Weathr, Stackr, etc.) have no tabs; their collection records are preserved untouched. See `legacy_tabs`/aliases in `SaveLoad`.

## Synth conventions

- `param_info` entries: `[label, tooltip, name, default, min, max]`, or objects with `type` `TEXT`, `BUTTONSELECT`, `KNOB_TRANSITION` (`{start,end,curve}`).
- Rendering is deterministic for stored params (seeded `SoundDSP.rng`), finite, bounded, edge-faded, silent at volume 0, duration capped (5 s).
- `PresetSynth` recipes vary several controls (not only `seed`) and respect parameter locks.
- Adding a synth: DSP + synth file, script tags in `index.html`, `add_tab` in `js/index.js`, display name in `globals.js`,
  `img/logo_*.svg`, `Mixr.sources()`, panel sizing in `css/index.css`, rebuild library (tests assert the synth count).
- Bfxr templates: edit `templates/<Synth>/<name>.bcol`, then `node insert_templates.js`. Sound names are `variety_suffix`; one variety's
  sounds define parameter ranges; a numeric prefix weights it. A file template overrides the same-named `generate_*` method.
- Numeric tests don't prove a sound is good; the user judges by ear. Don't claim a listening check.

## Library (`js/library/`)

Single global `bfxr`; no dependencies, DOM or setup. API: `synths()`, `presets(synth)`, `preset(synth,id,seed?)`,
`play(sound,{volume,pitch,loop})`, `playMutated(sound,amount,count,options)`, `cache`, `cacheMutations`, `clearCache`, `stopAll`,
`render(sound)`, `sampleRate`. It ignores Polish. Must not touch the host's globals or `Math`. Keep the embedded license notices
(`LICENSE`, `js/library/APACHE-2.0.txt`).

`tools/render/*_examples.js` and `tools/preset_survey/` regenerate `examples/` (their `README.md` output is not kept).
