"use strict";

/*
 * Per-tab glue for Polish, the level meter, the repeat test and typed values.
 * These extend Tab so every synth gets them with no per-synth code.
 */

const POLISH_SHARED_KEY = "polish_shared";
const POLISH_UI_KEY = "polish_ui";

function polish_load_json(key, fallback) {
    try {
        const v = JSON.parse(localStorage.getItem(key));
        return v && typeof v === "object" ? v : fallback;
    } catch (e) { return fallback; }
}
function polish_save_json(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
}

/*
 * Polish carried between generators. `settings` are the last ones used in any
 * tab, and new sounds start with them. While `locked`, every sound plays and
 * exports with them; each sound's own Polish is kept for when it is unlocked.
 */
const PolishShared = {
    _state: null,
    state() {
        if (!this._state) {
            const saved = polish_load_json(POLISH_SHARED_KEY, {});
            this._state = {settings: Polish.normalize_settings(saved.settings), locked: !!saved.locked};
        }
        return this._state;
    },
    locked() { return this.state().locked; },
    copy() { return Object.assign({}, this.state().settings); },
    set(settings) { this.state().settings = Polish.normalize_settings(settings); this.save(); },
    set_locked(on) { this.state().locked = !!on; this.save(); },
    save() { polish_save_json(POLISH_SHARED_KEY, this.state()); }
};

// Decimal places that suit a range: 0–1 → 3, 0–10 → 2, 0–100 → 1 ...
function value_decimals(min, max) {
    const range = Math.abs(max - min) || 1;
    return Math.max(0, Math.min(4, 3 - Math.floor(Math.log10(range))));
}
function format_value(v, min, max) {
    if (!Number.isFinite(v)) return "";
    return (+v.toFixed(value_decimals(min, max))).toString();
}

/*
 * Make a number box that edits a value directly. on_commit(value) runs on Enter/blur.
 * `limits` ([lo, hi]) lets typed values go past the min–max range of a slider.
 */
function make_value_box(min, max, value, on_commit, tooltip, limits = [min, max]) {
    const [lo, hi] = limits;
    const show = v => format_value(v, min, max);
    const box = document.createElement("input");
    box.type = "number";
    box.className = "value_box";
    box.min = lo;
    box.max = hi;
    box.step = "any";
    box.value = format_value(value, min, max);
    box.title = (tooltip ? tooltip + "\n" : "") + "Type a value (" + show(lo) + " to " + show(hi) + ") and press Enter. Arrow keys nudge it." +
        (lo < min || hi > max ? " The slider only covers " + show(min) + " to " + show(max) + "." : "");
    box.dataset.min = min;
    box.dataset.max = max;
    const commit = () => {
        const raw = box.value.trim().replace(",", ".");
        const v = parseFloat(raw);
        if (!Number.isFinite(v)) return;
        const clamped = Math.clamp(v, lo, hi);
        box.value = format_value(clamped, min, max);
        on_commit(clamped);
    };
    box.addEventListener("change", commit);
    box.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") { e.preventDefault(); commit(); box.select(); }
        else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const big = e.shiftKey ? 10 : 1;
            const stepv = (max - min) / 100 * big;
            const cur = parseFloat(box.value);
            const base = Number.isFinite(cur) ? cur : min;
            box.value = format_value(Math.clamp(base + (e.key === "ArrowUp" ? stepv : -stepv), lo, hi), min, max);
            commit();
        }
    });
    box.addEventListener("focus", () => box.select());
    return box;
}

Object.assign(Tab.prototype, {

    /* ---------- polish state ---------- */

    init_polish() {
        const ui = polish_load_json(POLISH_UI_KEY, {});
        this.repeat_settings = Object.assign({count: 10, interval: 300, pitch: 6, volume: 2}, ui.repeat || {});
        this._polish_override = null;

        // Every synth renders through generate_sound(); add Polish after it.
        const tab = this;
        const synth = this.synth;
        const original = synth.generate_sound;
        synth.generate_sound = function () {
            original.call(this);
            if (!this.sound) return;
            const raw = this.sound.getBuffer();
            const settings = tab._polish_override || tab.current_polish();
            this.sound = RealizedSound.from_buffer(Polish.process(raw, settings));
            tab.polish_dirty_stats = true;
            if (!tab._polish_override) tab.refresh_polish_stats();
        };
    },

    current_polish() {
        const file = this.files[this.selected_file_index];
        if (file && (!file[3] || typeof file[3] !== "object")) file[3] = PolishShared.copy();
        if (!file || PolishShared.locked()) return PolishShared.copy();
        return file[3];
    },

    // The Polish a given sound in this tab plays and exports with.
    polish_for(file) {
        if (PolishShared.locked()) return PolishShared.copy();
        return Polish.normalize_settings(file[3] || PolishShared.copy());
    },

    // Cached audio in these tabs is stale; it is re-rendered when next needed.
    invalidate_polish() {
        const stale = PolishShared.locked() && typeof tabs !== "undefined" ? tabs : [this];
        for (const tab of stale) tab.synth.sound_params = null;
    },

    set_polish(changes, replay = true) {
        const next = Polish.normalize_settings(Object.assign({}, this.current_polish(), changes));
        const file = this.files[this.selected_file_index];
        PolishShared.set(next);
        if (file && !PolishShared.locked()) file[3] = next;
        this.invalidate_polish();
        this.update_polish_ui();
        if (this.selected_file_index >= 0 && replay) {
            if (this.play_on_change) this.play_sound();
            else { this.synth.generate_sound(); this.redraw_waveform(); }
        }
        SaveLoad.save_all_collections();
    },

    apply_polish_to_all() {
        const s = Object.assign({}, this.current_polish());
        for (const f of this.files) f[3] = Object.assign({}, s);
        this.invalidate_polish();
        SaveLoad.save_all_collections();
        this.flash_note("Applied to all " + this.files.length + " sounds in this tab.");
    },

    set_polish_lock(on) {
        // Locking takes over what is on screen now.
        if (on) PolishShared.set(this.current_polish());
        PolishShared.set_locked(on);
        const all = typeof tabs !== "undefined" ? tabs : [this];
        for (const tab of all) tab.synth.sound_params = null;
        this.update_polish_ui();
        if (this.selected_file_index >= 0) {
            this.synth.generate_sound();
            this.redraw_waveform();
        }
    },

    /* ---------- polish preset files ---------- */

    save_polish_preset() {
        const file = this.files[this.selected_file_index];
        const name = (file ? file[0] : "polish") + ".bfxpolish";
        FileSaver.save(name, new Blob([Polish.preset_string(this.current_polish())]));
    },

    load_polish_preset(text) {
        const settings = Polish.parse_preset(text);
        if (!settings) { this.flash_note("That file isn't a Polish preset."); return; }
        this.set_polish(settings);
        this.flash_note("Polish preset loaded.");
    },

    open_polish_preset() {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".bfxpolish";
        input.addEventListener("change", () => {
            if (input.files[0]) input.files[0].text().then(text => this.load_polish_preset(text));
        });
        input.click();
    },

    /* ---------- polish panel UI ---------- */

    build_polish_panel(tab_page) {
        const panel = document.createElement("div");
        panel.className = "polish_panel scroll_container";
        tab_page.appendChild(panel);
        this.polish_panel = panel;
        this.polish_inputs = {};

        const head = document.createElement("div");
        head.className = "polish_head";
        const title = document.createElement("span");
        title.className = "polish_title";
        title.textContent = "Polish";
        title.title = "After-effects that work on every synth. Saved per sound and used for playback, Export WAV, Export All and the Sound Board.";
        head.appendChild(title);
        const reset = this.add_button(this.name + "_polish_reset", "Reset", () => this.set_polish(Object.assign({}, Polish.DEFAULTS)), "Reset Polish to neutral (normalized to −6 dB).");
        reset.classList.add("small_button");
        head.appendChild(reset);
        panel.appendChild(head);

        const add_table = () => {
            const t = document.createElement("table");
            t.className = "polish_table";
            panel.appendChild(t);
            return t;
        };
        const add_slider = (table, key) => {
            const f = Polish.FIELDS.find(x => x[0] === key);
            const [, label, min, max, step, unit, tip, lo, hi] = f;
            const row = table.insertRow();
            row.title = tip;
            const lc = row.insertCell();
            lc.className = "polish_label";
            lc.textContent = label;
            const sc = row.insertCell();
            sc.className = "polish_slider_cell";
            const range = document.createElement("input");
            range.type = "range";
            range.className = "polish_range";
            const log = key === "lowpass" || key === "highpass";
            if (log) { range.min = Math.log(min); range.max = Math.log(max); range.step = "any"; }
            else { range.min = min; range.max = max; range.step = step; }
            range.setAttribute("aria-label", label);
            sc.appendChild(range);
            const vc = row.insertCell();
            vc.className = "polish_value_cell";
            const box = make_value_box(min, max, Polish.DEFAULTS[key], v => this.set_polish({[key]: v}), tip, [lo, hi]);
            vc.appendChild(box);
            const uc = row.insertCell();
            uc.className = "polish_unit";
            uc.textContent = unit;

            const to_value = () => {
                let v = log ? Math.exp(+range.value) : +range.value;
                if (log) v = Math.round(v / step) * step;
                return Math.clamp(v, min, max);
            };
            range.addEventListener("input", () => { box.value = format_value(to_value(), min, max); });
            range.addEventListener("change", () => this.set_polish({[key]: to_value()}));
            range.addEventListener("keydown", e => e.stopPropagation());
            this.polish_inputs[key] = {range, box, log, min, max};
        };

        const table = add_table();
        for (const key of ["level", "lowpass", "tame", "highpass", "compress", "maxLength", "pitch"]) add_slider(table, key);

        const mode_row = table.insertRow();
        mode_row.title = "Speed: like playing a tape faster or slower, so higher is also shorter. Cleanest.\nKeep length: only the pitch moves. Can blur sharp attacks or add warble, mostly on large shifts and noisy sounds.";
        const mode_label = mode_row.insertCell();
        mode_label.className = "polish_label";
        mode_label.textContent = "Pitch mode";
        const mode_cell = mode_row.insertCell();
        mode_cell.colSpan = 3;
        const mode = document.createElement("select");
        mode.className = "polish_select";
        mode.setAttribute("aria-label", "Pitch mode");
        for (const [value, text] of Polish.PITCH_MODES) mode.add(new Option(text, value));
        mode.addEventListener("change", () => this.set_polish({pitchMode: mode.value}));
        mode.addEventListener("keydown", e => e.stopPropagation());
        mode_cell.appendChild(mode);
        this.polish_inputs.pitchMode = {select: mode};

        const checks = document.createElement("div");
        checks.className = "polish_checks";
        const mk_check = (key, text, tip) => {
            const wrap = document.createElement("label");
            wrap.title = tip;
            const cb = document.createElement("input");
            cb.type = "checkbox";
            cb.className = "normie_checkbox";
            cb.addEventListener("change", () => this.set_polish({[key]: cb.checked}));
            wrap.append(cb, document.createTextNode(text));
            checks.appendChild(wrap);
            this.polish_inputs[key] = {check: cb};
        };
        mk_check("normalize", "Normalize", "On: Level sets where the loudest peak lands, so every sound has a predictable loudness (the Sound Volume slider is then overridden). Off: Level is plain gain.");
        mk_check("trim", "Trim silence", "Remove silence at the start and end. Silence at the start delays the sound in your game.");
        panel.appendChild(checks);

        const dh = document.createElement("div");
        dh.className = "polish_section";
        dh.textContent = "De-pop";
        dh.title = "Controls for clicks and pops: sudden jumps in level at the start, middle or end of a sound.";
        panel.appendChild(dh);
        const depop = add_table();
        for (const key of ["soften", "fadeIn", "fadeOut"]) add_slider(depop, key);

        const apply_all = this.add_button(this.name + "_polish_all", "Use on all sounds in tab", this.apply_polish_to_all.bind(this), "Copy these Polish settings to every sound in this tab. New sounds in any generator already start with the last settings you used.");
        apply_all.classList.add("wide_button");
        panel.appendChild(apply_all);

        const lock = document.createElement("label");
        lock.title = "On: every sound in every generator plays and exports with these settings. Each sound's own Polish is kept and comes back when you turn this off.";
        const lock_box = document.createElement("input");
        lock_box.type = "checkbox";
        lock_box.className = "normie_checkbox";
        lock_box.addEventListener("change", () => this.set_polish_lock(lock_box.checked));
        lock.append(lock_box, document.createTextNode("Same for all sounds"));
        const lock_row = document.createElement("div");
        lock_row.className = "polish_checks";
        lock_row.appendChild(lock);
        panel.appendChild(lock_row);
        this.polish_lock_box = lock_box;

        const presets = document.createElement("div");
        presets.className = "polish_buttons";
        presets.appendChild(this.add_button(this.name + "_polish_save", "Save preset", () => this.save_polish_preset(), "Save these Polish settings on their own as a .bfxpolish file."));
        presets.appendChild(this.add_button(this.name + "_polish_load", "Load preset", () => this.open_polish_preset(), "Apply the settings from a .bfxpolish file."));
        panel.appendChild(presets);

        /* meter + stats */
        const mh = document.createElement("div");
        mh.className = "polish_section";
        mh.textContent = "Level & harshness";
        panel.appendChild(mh);
        const meter = document.createElement("canvas");
        meter.className = "polish_meter";
        meter.width = 220;
        meter.height = 14;
        meter.title = "Live output peak. Ticks: −36, −24, −12, −6, 0 dB. Green is comfortable, yellow is loud, red is too hot.";
        panel.appendChild(meter);
        PolishMeter.register(meter);
        panel.appendChild(PreviewVolume.control());
        const stats = document.createElement("div");
        stats.className = "polish_stats";
        panel.appendChild(stats);
        this.polish_stats = stats;

        /* repeat test */
        const rh = document.createElement("div");
        rh.className = "polish_section";
        rh.textContent = "Repeat test";
        rh.title = "Play the sound many times like a game would. If it gets annoying by the 10th play, soften it.";
        panel.appendChild(rh);
        const rt = document.createElement("table");
        rt.className = "polish_table repeat_table";
        panel.appendChild(rt);
        const rfields = [
            ["count", "Times", 2, 1000, "×", "How many times to play."],
            ["interval", "Every", 10, 60000, "ms", "Time between plays."],
            ["pitch", "Pitch ±", 0, 90, "%", "Random pitch change per play. 5–10% stops sounds feeling robotic."],
            ["volume", "Vol −", 0, 60, "dB", "Random volume drop per play (never louder than the sound itself)."]
        ];
        this.repeat_inputs = {};
        let row = null;
        for (const [key, label, min, max, unit, tip] of rfields) {
            if (!row || row.cells.length >= 6) row = rt.insertRow();
            const lc = row.insertCell(); lc.className = "polish_label"; lc.textContent = label; lc.title = tip;
            const vc = row.insertCell(); vc.className = "polish_value_cell";
            const box = make_value_box(min, max, this.repeat_settings[key], v => {
                this.repeat_settings[key] = key === "count" ? Math.round(v) : v;
                const ui = polish_load_json(POLISH_UI_KEY, {});
                ui.repeat = this.repeat_settings;
                polish_save_json(POLISH_UI_KEY, ui);
            }, tip);
            vc.appendChild(box);
            const uc = row.insertCell(); uc.className = "polish_unit"; uc.textContent = unit; uc.title = tip;
            this.repeat_inputs[key] = box;
        }
        const rbtns = document.createElement("div");
        rbtns.className = "polish_buttons";
        this.repeat_button = this.add_button(this.name + "_repeat", "▶ Repeat test", () => this.toggle_repeat_test(), "Play the current sound repeatedly with random pitch and volume.");
        rbtns.appendChild(this.repeat_button);
        panel.appendChild(rbtns);

        /* board */
        const bh = document.createElement("div");
        bh.className = "polish_section";
        bh.textContent = "Sound Board";
        panel.appendChild(bh);
        const bb = document.createElement("div");
        bb.className = "polish_buttons";
        bb.appendChild(this.add_button(this.name + "_board_add", "★ Add to Board", () => Board.add_from_tab(this), "Keep this sound (with its Polish) on the Sound Board, where you can compare and export sounds from every synth together. Adding a sound with the same name again updates it."));
        const open = this.add_button(this.name + "_board_open", "Open Board", () => Board.open(), "Compare, test and export your kept sounds.");
        open.classList.add("board_open_button");
        bb.appendChild(open);
        panel.appendChild(bb);

        const note = document.createElement("div");
        note.className = "polish_note";
        panel.appendChild(note);
        this.polish_note = note;

        this.update_polish_ui();
        Board.update_buttons();
    },

    flash_note(text) {
        if (!this.polish_note) return;
        this.polish_note.textContent = text;
        clearTimeout(this._note_timer);
        this._note_timer = setTimeout(() => { this.polish_note.textContent = ""; }, 2500);
    },

    update_polish_ui() {
        if (!this.polish_inputs) return;
        // Normalized: sounds saved before a field existed don't have it.
        const s = Polish.normalize_settings(this.current_polish());
        if (this.polish_lock_box) this.polish_lock_box.checked = PolishShared.locked();
        for (const key in this.polish_inputs) {
            const inp = this.polish_inputs[key];
            if (inp.check) { inp.check.checked = !!s[key]; continue; }
            if (inp.select) { inp.select.value = s[key]; continue; }
            if (document.activeElement !== inp.box) inp.box.value = format_value(s[key], inp.min, inp.max);
            inp.range.value = inp.log ? Math.log(s[key]) : s[key];
        }
        const level_label = this.polish_inputs.level.range.closest("tr").cells[0];
        level_label.textContent = s.normalize ? "Peak" : "Gain";
        const vol = this.sliders && this.sliders.masterVolume;
        if (vol) {
            const box = vol.sliderElem.parentNode;
            box.classList.toggle("volume_overridden", !!s.normalize);
            box.title = s.normalize
                ? "Normalize (in Polish) sets this sound's loudness, so this slider has no effect. To hear previews more quietly, use Preview vol in the Polish panel."
                : "Adjust the volume of the currently selected sound.";
        }
        this.refresh_polish_stats();
    },

    refresh_polish_stats() {
        if (!this.polish_stats || !this.synth.sound || !this.active) return;
        if (!this.polish_dirty_stats && this.polish_stats.childNodes.length) return;
        this.polish_dirty_stats = false;
        const a = Polish.analyze(this.synth.sound.getBuffer());
        const [hl, cls] = Polish.harsh_label(a.harsh);
        const pk = Number.isFinite(a.peakDb) ? a.peakDb.toFixed(1) : "−∞";
        const rms = Number.isFinite(a.rmsDb) ? a.rmsDb.toFixed(1) : "−∞";
        this.polish_stats.innerHTML = "";
        const line = (k, v, c, tip) => {
            const d = document.createElement("div");
            d.className = "stat_line" + (c ? " stat_" + c : "");
            d.title = tip;
            const kk = document.createElement("span"); kk.textContent = k;
            const vv = document.createElement("span"); vv.textContent = v;
            d.append(kk, vv);
            this.polish_stats.appendChild(d);
        };
        line("Peak", pk + " dB", a.peakDb > -3 ? "warn" : "ok", "Loudest sample. Exports never go above " + Polish.CEILING_DB + " dB.");
        line("Average (RMS)", rms + " dB", a.rmsDb > -10 ? "warn" : "ok", "Average loudness. Above about −10 dB tends to feel loud and tiring.");
        const len = a.lengthMs;
        line("Length", (len >= 1000 ? (len / 1000).toFixed(2) + " s" : Math.round(len) + " ms"), len > 400 ? "warn" : "ok", "Frequent sounds (steps, clicks, pickups) feel best under about 150 ms.");
        line("Above 2 kHz", Math.round(a.harsh * 100) + "% · " + hl, cls, "Share of the sound's energy above 2 kHz: the bright, fizzy part that tires ears fastest. Under 25% is soft, over 55% is harsh. Lower it with Low-pass or Tame 2–5k.");
    },

    /* ---------- repeat test ---------- */

    toggle_repeat_test() {
        if (this._repeat) { this.stop_repeat_test(); return; }
        if (this.selected_file_index < 0) return;
        if (!this.synth.sound) this.synth.generate_sound();
        const buffer = this.synth.sound._buffer;
        const r = this.repeat_settings;
        const t0 = AUDIO_CONTEXT.currentTime + 0.05;
        const sources = [];
        for (let i = 0; i < r.count; i++) {
            const rate = 1 + (Math.random() * 2 - 1) * r.pitch / 100;
            const gain = Polish.db_to_gain(-Math.random() * r.volume);
            sources.push(Polish.play_buffer(buffer, t0 + i * r.interval / 1000, rate, gain));
        }
        const total = (r.count - 1) * r.interval + buffer.duration * 1000 + 100;
        this._repeat = {sources, start: performance.now()};
        this.repeat_button.innerHTML = "■ Stop";
        const tick = () => {
            if (!this._repeat) return;
            const n = Math.min(r.count, Math.floor((performance.now() - this._repeat.start) / r.interval) + 1);
            this.repeat_button.innerHTML = "■ Stop (" + n + "/" + r.count + ")";
            if (performance.now() - this._repeat.start < total) this._repeat.timer = setTimeout(tick, 60);
            else this.stop_repeat_test();
        };
        tick();
    },

    stop_repeat_test() {
        if (!this._repeat) return;
        clearTimeout(this._repeat.timer);
        for (const s of this._repeat.sources) { try { s.stop(); } catch (e) {} }
        this._repeat = null;
        this.repeat_button.innerHTML = "▶ Repeat test";
    }
});
