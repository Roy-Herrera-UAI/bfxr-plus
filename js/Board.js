"use strict";

/*
 * Sound Board: kept sounds from every synth in one list, rendered with their
 * Polish settings, so they can be compared, stress-tested and exported together.
 */
class Board {
    static KEY = "sound_board";
    static items = [];
    static synths = {};
    static cache = new Map();
    static playing = [];
    static session = null;
    static sort = "added";

    static load() {
        try {
            const v = JSON.parse(localStorage.getItem(Board.KEY));
            Board.items = Array.isArray(v) ? v.filter(i => i && i.synth && i.params) : [];
        } catch (e) { Board.items = []; }
    }

    static save() {
        try { localStorage.setItem(Board.KEY, JSON.stringify(Board.items)); } catch (e) {}
        Board.update_buttons();
    }

    static update_buttons() {
        for (const b of document.querySelectorAll(".board_open_button")) {
            b.textContent = "Open Board (" + Board.items.length + ")";
        }
    }

    static tab_for(name) { return tabs.find(t => t.name === name) || null; }

    static synth_for(name) {
        if (!Board.synths[name]) {
            const tab = Board.tab_for(name);
            if (!tab) return null;
            Board.synths[name] = new tab.synth.constructor();
        }
        return Board.synths[name];
    }

    static key(item) { return item.synth + "|" + JSON.stringify(item.params) + "|" + JSON.stringify(item.polish); }

    static render(item) {
        const k = Board.key(item);
        if (Board.cache.has(k)) return Board.cache.get(k);
        const synth = Board.synth_for(item.synth);
        if (!synth) return null;
        synth.reset_params();
        synth.apply_params(item.params);
        synth.generate_sound();
        const out = Polish.process(synth.sound.getBuffer(), item.polish);
        synth.sound = null;
        const result = {data: out, stats: Polish.analyze(out), buffer: null};
        Board.cache.set(k, result);
        return result;
    }

    static audio_buffer(item) {
        const r = Board.render(item);
        if (!r) return null;
        if (!r.buffer) r.buffer = Polish.buffer_from_array(r.data);
        return r.buffer;
    }

    static add_from_tab(tab) {
        if (tab.selected_file_index < 0) return;
        const file = tab.files[tab.selected_file_index];
        const item = {
            id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            name: file[0],
            synth: tab.name,
            params: JSON.parse(file[1]),
            polish: Object.assign({}, tab.current_polish())
        };
        const existing = Board.items.findIndex(i => i.synth === item.synth && i.name === item.name);
        if (existing >= 0) {
            item.id = Board.items[existing].id;
            Board.items[existing] = item;
            tab.flash_note("Updated “" + item.name + "” on the board.");
        } else {
            Board.items.push(item);
            tab.flash_note("Added “" + item.name + "” to the board.");
        }
        Board.save();
        if (Board.dialog && Board.dialog.open) Board.refresh();
    }

    static unique_name(name, ignore) {
        let base = (name || "Sfx").replace(/[^a-zA-Z0-9_ -]/g, "").trim() || "Sfx";
        let n = base, i = 2;
        while (Board.items.some(x => x !== ignore && x.name === n && x.synth === ignore.synth)) n = base + "_" + (i++);
        return n;
    }

    /* ---------- playback ---------- */

    static stop_all() {
        for (const s of Board.playing) { try { s.stop(); } catch (e) {} }
        Board.playing = [];
        if (Board.session) { clearTimeout(Board.session.timer); Board.session = null; }
        if (Board.session_button) Board.session_button.textContent = "▶ Game session test";
    }

    static play(item, when = 0, rate = 1, gain = 1) {
        const buf = Board.audio_buffer(item);
        if (!buf) return;
        const src = Polish.play_buffer(buf, when, rate, gain);
        Board.playing.push(src);
        src.addEventListener("ended", () => { Board.playing = Board.playing.filter(s => s !== src); });
        if (Board.rows) {
            const row = Board.rows.get(item.id);
            if (row) {
                const delay = Math.max(0, (when || AUDIO_CONTEXT.currentTime) - AUDIO_CONTEXT.currentTime) * 1000;
                setTimeout(() => {
                    row.classList.add("board_row_playing");
                    setTimeout(() => row.classList.remove("board_row_playing"), Math.max(120, buf.duration * 1000 / rate));
                }, delay);
            }
        }
    }

    static play_all() {
        Board.stop_all();
        let t = AUDIO_CONTEXT.currentTime + 0.05;
        for (const item of Board.sorted()) {
            const buf = Board.audio_buffer(item);
            if (!buf) continue;
            Board.play(item, t);
            t += buf.duration + 0.25;
        }
    }

    // Random sounds at game-like intervals for ~30 seconds, to judge the mix and fatigue.
    static session_test() {
        if (Board.session) { Board.stop_all(); return; }
        const pool = Board.items.filter(i => !i.mute);
        if (!pool.length) return;
        Board.stop_all();
        const weights = pool.map(i => i.freq || 2);
        const total = weights.reduce((a, b) => a + b, 0);
        const pick = () => {
            let r = Math.random() * total;
            for (let i = 0; i < pool.length; i++) { r -= weights[i]; if (r <= 0) return pool[i]; }
            return pool[pool.length - 1];
        };
        const end = performance.now() + 30000;
        Board.session = {};
        const step = () => {
            if (!Board.session) return;
            if (performance.now() > end) { Board.stop_all(); return; }
            const remaining = Math.ceil((end - performance.now()) / 1000);
            Board.session_button.textContent = "■ Stop (" + remaining + " s)";
            Board.play(pick(), 0, 1 + (Math.random() * 2 - 1) * 0.06, Polish.db_to_gain(-Math.random() * 2));
            Board.session.timer = setTimeout(step, 180 + Math.random() * 650);
        };
        step();
    }

    /* ---------- export ---------- */

    static safe_name(s) { return (s || "Sfx").replace(/[^a-zA-Z0-9_-]/g, "_"); }

    static download(item) {
        const r = Board.render(item);
        if (!r) return;
        FileSaver.save(Board.safe_name(item.name) + ".wav", Polish.wav_data_uri(r.data));
    }

    static async export_zip() {
        if (!Board.items.length) return;
        const zip = new JSZip();
        Board.status("Rendering…");
        let i = 0;
        for (const item of Board.items) {
            const r = Board.render(item);
            if (!r) continue;
            const uri = Polish.wav_data_uri(r.data);
            zip.file(Board.safe_name(synth_display_name(item.synth)) + "/" + Board.safe_name(item.name) + ".wav", uri.split(",")[1], {base64: true});
            Board.status("Rendering " + (++i) + "/" + Board.items.length + "…");
            await new Promise(res => setTimeout(res, 0));
        }
        zip.file("board.json", JSON.stringify(Board.items, null, 2));
        const blob = await zip.generateAsync({type: "blob"});
        FileSaver.save("sound_board.zip", blob);
        Board.status("Exported " + Board.items.length + " sounds (peaks ≤ " + Polish.CEILING_DB + " dB).");
    }

    static save_json() {
        FileSaver.save("sound_board.json", new Blob([JSON.stringify(Board.items, null, 2)]));
    }

    static load_json() {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".json,application/json";
        input.onchange = () => {
            const f = input.files[0];
            if (!f) return;
            f.text().then(txt => {
                try {
                    const data = JSON.parse(txt);
                    const list = Array.isArray(data) ? data : [];
                    let added = 0;
                    for (const it of list) {
                        if (!it || !it.synth || !it.params || !Board.tab_for(it.synth)) continue;
                        it.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
                        it.name = Board.unique_name(it.name, it);
                        Board.items.push(it);
                        added++;
                    }
                    Board.save();
                    Board.refresh();
                    Board.status("Loaded " + added + " sounds.");
                } catch (e) { Board.status("That file isn't a sound board."); }
            });
        };
        input.click();
    }

    /* ---------- editing ---------- */

    static edit(item) {
        const tab = Board.tab_for(item.synth);
        if (!tab) return;
        Board.stop_all();
        Board.dialog.close();
        tab.set_active_tab();
        PolishShared.set(item.polish);
        tab.invalidate_polish();
        const existing = tab.files.findIndex(f => f[0] === item.name);
        if (existing >= 0 && JSON.stringify(JSON.parse(tab.files[existing][1])) === JSON.stringify(item.params)) {
            tab.files[existing][3] = PolishShared.copy();
            tab.set_selected_file(item.name);
            tab.synth.sound_params = null;
            tab.update_ui();
            tab.play_sound();
        } else {
            tab.create_new_sound_from_params(item.name, item.params, true, item.polish);
        }
        tab.update_polish_ui();
        tab.flash_note("Editing “" + item.name + "”. Press ★ Add to Board to update it.");
    }

    static remove(item) {
        Board.items = Board.items.filter(i => i !== item);
        Board.save();
        Board.refresh();
    }

    static move(item, dir) {
        const i = Board.items.indexOf(item), j = i + dir;
        if (i < 0 || j < 0 || j >= Board.items.length) return;
        [Board.items[i], Board.items[j]] = [Board.items[j], Board.items[i]];
        Board.save();
        Board.refresh();
    }

    /* ---------- dialog ---------- */

    static status(text) { if (Board.status_el) Board.status_el.textContent = text; }

    static sorted() {
        const list = Board.items.slice();
        const st = i => (Board.render(i) || {stats: {}}).stats;
        if (Board.sort === "loud") list.sort((a, b) => st(b).rmsDb - st(a).rmsDb);
        else if (Board.sort === "harsh") list.sort((a, b) => st(b).harsh - st(a).harsh);
        else if (Board.sort === "synth") list.sort((a, b) => a.synth.localeCompare(b.synth) || a.name.localeCompare(b.name));
        return list;
    }

    static open() {
        if (!Board.dialog) Board.build();
        Board.refresh();
        if (!Board.dialog.open) Board.dialog.showModal();
    }

    static build() {
        const d = document.getElementById("board-dialog");
        Board.dialog = d;
        d.innerHTML = "";
        d.addEventListener("close", () => Board.stop_all());
        d.addEventListener("keydown", e => {
            e.stopPropagation();
            if (e.key === "Escape") return;
        });

        const head = document.createElement("div");
        head.className = "board_head";
        const h = document.createElement("h2");
        h.textContent = "Sound Board";
        head.appendChild(h);
        const close = document.createElement("button");
        close.className = "normie_button";
        close.textContent = "Close";
        close.onclick = () => d.close();
        head.appendChild(close);
        d.appendChild(head);

        const help = document.createElement("p");
        help.className = "board_help";
        help.textContent = "Sounds you kept from any synth, with their Polish. Compare loudness and harshness side by side, run a game session test, and export everything with peaks capped at " + Polish.CEILING_DB + " dB. “How often” sets how frequently a sound plays in the session test, so you can hear your mix the way a player will.";
        d.appendChild(help);

        const bar = document.createElement("div");
        bar.className = "board_bar";
        const btn = (text, fn, tip) => {
            const b = document.createElement("button");
            b.className = "normie_button";
            b.textContent = text;
            b.title = tip || "";
            b.onclick = fn;
            bar.appendChild(b);
            return b;
        };
        btn("▶ Play all", () => Board.play_all(), "Play every sound in order.");
        Board.session_button = btn("▶ Game session test", () => Board.session_test(), "Play random board sounds for 30 seconds at game-like intervals, weighted by “How often”. Listen for what gets tiring.");
        btn("■ Stop", () => Board.stop_all());
        btn("Export WAVs (.zip)", () => Board.export_zip(), "Download every sound as a WAV, with Polish applied and peaks capped.");
        btn("Save board", () => Board.save_json(), "Save the board as a .json file.");
        btn("Load board", () => Board.load_json(), "Add sounds from a saved board .json file.");
        const sortLabel = document.createElement("label");
        sortLabel.className = "board_sort";
        sortLabel.textContent = "Sort ";
        const sel = document.createElement("select");
        for (const [v, t] of [["added", "as added"], ["synth", "by synth"], ["loud", "loudest first"], ["harsh", "harshest first"]]) {
            const o = document.createElement("option"); o.value = v; o.textContent = t; sel.appendChild(o);
        }
        sel.onchange = () => { Board.sort = sel.value; Board.refresh(); };
        sortLabel.appendChild(sel);
        bar.appendChild(sortLabel);
        d.appendChild(bar);

        const meter = document.createElement("canvas");
        meter.className = "polish_meter board_meter";
        meter.width = 600;
        meter.height = 12;
        d.appendChild(meter);
        PolishMeter.register(meter);
        const pv = PreviewVolume.control();
        pv.classList.add("board_preview_volume");
        d.appendChild(pv);

        const wrap = document.createElement("div");
        wrap.className = "board_list_wrap";
        const table = document.createElement("table");
        table.className = "board_table";
        wrap.appendChild(table);
        d.appendChild(wrap);
        Board.table = table;

        const st = document.createElement("div");
        st.className = "board_status";
        d.appendChild(st);
        Board.status_el = st;
    }

    static refresh() {
        if (!Board.table) return;
        const t = Board.table;
        t.innerHTML = "";
        Board.rows = new Map();
        const head = t.createTHead().insertRow();
        for (const [txt, tip] of [["", ""], ["Name", "Click to rename."], ["Synth", ""], ["Length", ""], ["Peak", "Loudest sample (dB)."], ["Avg", "Average loudness, RMS (dB)."], ["Above 2 kHz", "Share of energy above 2 kHz (bright/fizzy part). Under 25% soft, over 55% harsh."], ["How often", "How often this plays in the session test."], ["", ""]]) {
            const th = document.createElement("th");
            th.textContent = txt;
            th.title = tip;
            head.appendChild(th);
        }
        const body = t.createTBody();
        if (!Board.items.length) {
            const r = body.insertRow();
            const c = r.insertCell();
            c.colSpan = 9;
            c.className = "board_empty";
            c.textContent = "The board is empty. In any synth, press ★ Add to Board to keep the current sound here.";
            return;
        }
        for (const item of Board.sorted()) {
            const r = body.insertRow();
            Board.rows.set(item.id, r);
            const res = Board.render(item);
            const s = res ? res.stats : null;

            const pc = r.insertCell();
            const play = document.createElement("button");
            play.className = "normie_button small_button";
            play.textContent = "▶";
            play.title = "Play";
            play.onclick = () => Board.play(item);
            pc.appendChild(play);

            const nc = r.insertCell();
            const name = document.createElement("input");
            name.className = "board_name";
            name.value = item.name;
            name.onchange = () => { item.name = Board.unique_name(name.value, item); name.value = item.name; Board.save(); };
            nc.appendChild(name);

            r.insertCell().textContent = synth_display_name(item.synth);
            const fmt = v => Number.isFinite(v) ? v.toFixed(1) : "−∞";
            if (s) {
                r.insertCell().textContent = s.lengthMs >= 1000 ? (s.lengthMs / 1000).toFixed(2) + " s" : Math.round(s.lengthMs) + " ms";
                r.insertCell().textContent = fmt(s.peakDb);
                const avg = r.insertCell();
                avg.textContent = fmt(s.rmsDb);
                if (s.rmsDb > -10) avg.className = "stat_warn";
                const hc = r.insertCell();
                const [hl, cls] = Polish.harsh_label(s.harsh);
                hc.textContent = Math.round(s.harsh * 100) + "% " + hl;
                hc.className = "stat_" + cls;
            } else {
                const c = r.insertCell(); c.colSpan = 4; c.textContent = "(synth not available)";
            }

            const fc = r.insertCell();
            const freq = document.createElement("select");
            freq.className = "board_freq";
            for (const [v, txt] of [[0, "never"], [1, "rare"], [2, "sometimes"], [4, "often"], [8, "constant"]]) {
                const o = document.createElement("option"); o.value = v; o.textContent = txt; freq.appendChild(o);
            }
            freq.value = item.mute ? 0 : (item.freq || 2);
            freq.onchange = () => { const v = +freq.value; item.mute = v === 0; item.freq = v || item.freq || 2; Board.save(); };
            fc.appendChild(freq);

            const acell = r.insertCell();
            acell.className = "board_actions";
            const ac = document.createElement("div");
            acell.appendChild(ac);
            const mk = (txt, tip, fn) => {
                const b = document.createElement("button");
                b.className = "normie_button small_button";
                b.textContent = txt;
                b.title = tip;
                b.onclick = fn;
                ac.appendChild(b);
            };
            mk("Edit", "Open this sound in its synth to tweak it, then press ★ Add to Board to update it.", () => Board.edit(item));
            mk("WAV", "Download this sound as a WAV.", () => Board.download(item));
            if (Board.sort === "added") {
                mk("↑", "Move up", () => Board.move(item, -1));
                mk("↓", "Move down", () => Board.move(item, 1));
            }
            mk("✕", "Remove from the board", () => Board.remove(item));
        }
    }
}

Board.load();
