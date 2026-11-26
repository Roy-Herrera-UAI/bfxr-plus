# Offline tools

Not shipped with the web app. `js/` is loaded read-only by the headless renderers.

## Setup and tests (from `tools/`)

```sh
make -C bfxr_native                  # C++17 renderer; never add -ffast-math (breaks JS parity)
uv sync --extra report --group dev   # Python 3.12, torch
uv run pytest                        # fast suite
uv run pytest -m slow                # round-trip search
```

- `BFXR_RENDER_NATIVE=0` forces the Node renderer (`render/`), the parity oracle. Both share one CLI and worker protocol
  (NDJSON in, float32 frames out), seeded with mulberry32. Wave type 6 may differ slightly across libm.
- After editing `js/audio/AKWF.js`: `python3 bfxr_native/scripts/extract_akwf.py`. Changing `Bfxr_DSP.js` requires porting to C++.

## wav -> .bfxr matcher (`match/`)

- `python -m match.match target.wav -o out/ --html-report`; `match.batch <dir>`; `match.refine` (local descent from a seed);
  `match.metric_bakeoff`. Flags: `--budget` (default 5000), `--seed-model`, `--one-shot`, `--avg-seeds`, `--wavetypes`.
- Objective: contour distances (envelope, pitch, slope, timbre) + low-weight mel; orderings pinned by `tests/test_metric_rankings.py`.
  Search is black-box CMA-ES. Reads/writes plain `.bfxr`.
- Inverse model (`invert/`): `make help`. Training data, targets and checkpoints are gitignored and may be absent.

## Research state (as of 2026-07-29; don't redo closed work without new evidence)

- Best baseline checkpoint `v7_real_ft`, far from product quality. Aim: seed + short search; one-shot is a bonus.
- Headroom probe: 100x budget improved the objective 47% on synth-reachable controls but 3% on real targets, with no audible gain.
  Verdict: **synth reachability ceiling**. Next chosen project: synth capability / pairs of sounds (needs design first).
- Failed listening gates, left off by default: `structure_pitch` objective (`--structure-objective`), test-time surrogate refine
  (`--surrogate-refine-steps`; distinct from `--refine-steps`). Multi-hypothesis seeding and sharper surrogate deprioritized.
- Known risks: `avg_seeds=1` overfits white-noise render seeds; extra search can drop tonality to game the objective;
  PCM-16 round trips can flip the pitch detector. A tonal-feasibility constraint was designed for this but no code for it is in `match/`.
- Claims need blind human listening; metric gains alone are not evidence.
- Full historical specs and logs are in git history under `docs/superpowers/` (present at commit `5e97feb`, since removed).

## Sound library catalogue (`catalogue/`)

Inventories external SFX libraries into `<root>/_catalogue/` (`BFXR_SFX_ROOT`). Python 3.12, ffmpeg/ffprobe.

- `python -m catalogue taxonomy|scan|dedupe`, then `adapters/{described,games,structured,additions}.py --root --ucs --output`,
  then `python -m catalogue import|build|serve --port 8766`. `enrichment` rebuilds proposals. Run writing stages sequentially.
- Never modify, move or delete source recordings. Server stays loopback-only; no audio uploads.
- `overrides.jsonl` (manual reviews, append-only) beats all automated labels; never discard it.
- Automated/model labels stay separate, `training_eligible=false`, `review_needed=true`; confidence is not probability.
- Tests: `python -m unittest catalogue.test_core catalogue.test_enrichment catalogue.test_server -v`; `node --test catalogue/test_browser.cjs`.
