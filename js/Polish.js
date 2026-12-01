"use strict";

/*
 * Polish: an after-effects chain shared by every synth.
 * It runs on the rendered buffer, so the same controls work for all tabs,
 * for playback, for WAV export and for the Sound Board.
 */
class Polish {

    static DEFAULTS = {
        pitch: 0,          // semitones
        pitchMode: "speed", // "speed" changes length with pitch, "length" keeps it
        highpass: 20,      // Hz, 20 = off
        lowpass: 20000,    // Hz, 20000 = off
        tame: 0,           // dB cut around 3.5 kHz
        compress: 0,       // 0..100 %
        soften: 0,         // ms a sudden hit takes to reach full level, 0 = off
        fadeIn: 0,         // ms
        fadeOut: 0,        // ms
        maxLength: 0,      // ms, 0 = off
        trim: false,       // remove leading/trailing silence
        normalize: true,   // normalise peak to `level`
        level: -6          // dBFS target (or gain in dB when normalize is off)
    };

    // Hard ceiling for everything that leaves the app (dBFS).
    static CEILING_DB = -1;

    // [value, label]
    static PITCH_MODES = [["speed", "Speed (changes length)"], ["length", "Keep length"]];

    // [key, label, min, max, step, unit, tooltip, typedMin, typedMax]
    // min/max are the slider's range; a typed value may go on to typedMin/typedMax.
    static FIELDS = [
        ["pitch", "Pitch", -12, 12, 0.1, "st", "Shift pitch in semitones. Lower pitch usually sounds softer. Pitch mode sets whether the length changes too.", -48, 48],
        ["lowpass", "Low-pass", 500, 20000, 10, "Hz", "Cut everything above this frequency. Lower it to soften harsh, fizzy sounds. 20000 = off.", 20, 20000],
        ["highpass", "High-pass", 20, 2000, 5, "Hz", "Cut everything below this frequency. Removes rumble and muddiness. 20 = off.", 20, 20000],
        ["tame", "Tame 2–5k", -15, 0, 0.5, "dB", "Cut the 2–5 kHz band where ears are most sensitive. The main anti-fatigue control. 0 = off.", -60, 0],
        ["compress", "Compress", 0, 100, 1, "%", "Even out sharp peaks so the sound is less spiky. 0 = off.", 0, 400],
        ["soften", "Soften hits", 0, 30, 0.5, "ms", "Ramp up every sudden jump in level, at the start or mid-sound, over about this long. Try 2–8 ms; higher takes the punch out of impacts. 0 = off.", 0, 60000],
        ["fadeIn", "Fade in", 0, 200, 1, "ms", "Soften the start. 2–5 ms removes clicks.", 0, 60000],
        ["fadeOut", "Fade out", 0, 1000, 1, "ms", "Soften the end.", 0, 60000],
        ["maxLength", "Max length", 0, 3000, 5, "ms", "Cut the sound to this length (with a short fade). Short sounds tire ears less. 0 = off.", 0, 60000],
        ["level", "Level", -30, 0, 0.5, "dB", "With Normalize on: the loudest peak lands here (−6 dB is a good start, −12 to −18 for frequent sounds). With Normalize off: plain gain.", -90, 40]
    ];

    static normalize_settings(s) {
        const out = Object.assign({}, Polish.DEFAULTS);
        if (s && typeof s === "object") {
            for (const key in Polish.DEFAULTS) {
                if (!(key in s)) continue;
                if (typeof Polish.DEFAULTS[key] === "boolean") out[key] = !!s[key];
                else if (key === "pitchMode") { if (Polish.PITCH_MODES.some(m => m[0] === s[key])) out[key] = s[key]; }
                else if (Number.isFinite(+s[key])) out[key] = +s[key];
            }
        }
        for (const f of Polish.FIELDS) {
            out[f[0]] = Math.clamp(out[f[0]], f[7], f[8]);
        }
        return out;
    }

    /* ---------- preset files (.bfxpolish) ---------- */

    static preset_string(s) {
        return JSON.stringify({type: "bfxr_polish", version: 1, polish: Polish.normalize_settings(s)}, null, 2);
    }

    // The settings in a preset file, or null if the text isn't one.
    static parse_preset(text) {
        try {
            const data = JSON.parse(text);
            if (!data || data.type !== "bfxr_polish" || !data.polish || typeof data.polish !== "object") return null;
            return Polish.normalize_settings(data.polish);
        } catch (e) { return null; }
    }

    static is_neutral(s) {
        s = Polish.normalize_settings(s);
        return s.pitch === 0 && s.highpass <= 20 && s.lowpass >= 20000 && s.tame === 0 &&
            s.compress === 0 && s.soften === 0 && s.fadeIn === 0 && s.fadeOut === 0 && s.maxLength === 0 && !s.trim;
    }

    /* ---------- DSP helpers ---------- */

    static db_to_gain(db) { return Math.pow(10, db / 20); }
    static gain_to_db(g) { return g <= 0 ? -Infinity : 20 * Math.log10(g); }

    // RBJ cookbook biquad coefficients
    static biquad(type, freq, sr, q = Math.SQRT1_2, gainDb = 0) {
        const w0 = 2 * Math.PI * Math.min(freq, sr * 0.49) / sr;
        const cos = Math.cos(w0), sin = Math.sin(w0);
        const alpha = sin / (2 * q);
        let b0, b1, b2, a0, a1, a2;
        if (type === "lowpass") {
            b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2;
            a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
        } else if (type === "highpass") {
            b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2;
            a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
        } else if (type === "bandpass") {
            b0 = alpha; b1 = 0; b2 = -alpha;
            a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
        } else { // peaking
            const A = Math.pow(10, gainDb / 40);
            b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A;
            a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A;
        }
        return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
    }

    static run_biquad(buf, c) {
        const out = new Float32Array(buf.length);
        let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
        const [b0, b1, b2, a1, a2] = c;
        for (let i = 0; i < buf.length; i++) {
            const x = buf[i];
            let y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
            if (!Number.isFinite(y)) y = 0;
            x2 = x1; x1 = x; y2 = y1; y1 = y;
            out[i] = y;
        }
        return out;
    }

    static resample(buf, ratio) {
        const n = Math.max(1, Math.floor(buf.length / ratio));
        const out = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            const p = i * ratio;
            const j = Math.floor(p), f = p - j;
            const a = buf[j] || 0, b = buf[j + 1] || 0;
            out[i] = a + (b - a) * f;
        }
        return out;
    }

    /*
     * Change length without changing pitch (WSOLA): overlap-add short windows,
     * nudging each one to where it best continues the one before it.
     */
    static stretch(buf, length, size = 1024, search = 384) {
        const hop = size / 2, out = new Float32Array(length);
        const last = Math.max(0, buf.length - hop);
        let from = 0;
        for (let at = 0; at < length; at += hop) {
            if (at > 0) {
                const ideal = Math.min(last, Math.round(at * buf.length / length));
                const next = from + hop; // what would follow the previous window
                let best = -Infinity;
                for (let p = Math.max(0, ideal - search); p <= Math.min(last, ideal + search); p++) {
                    let dot = 0, energy = 0;
                    for (let i = 0; i < hop; i += 2) {
                        const v = buf[p + i] || 0;
                        dot += v * (buf[next + i] || 0);
                        energy += v * v;
                    }
                    const score = dot / Math.sqrt(energy + 1e-9);
                    if (score > best) { best = score; from = p; }
                }
            }
            for (let i = 0; i < size && at + i < length; i++) {
                // The first window starts at full level so the attack survives.
                const w = at === 0 && i < hop ? 1 : 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size);
                out[at + i] += w * (buf[from + i] || 0);
            }
        }
        return out;
    }

    /*
     * Limit how fast the level can rise: from silence to the loudest peak takes
     * `ms`. Falls and slower swells pass untouched. The level is the largest
     * sample of the last 15 ms, so cycles of a low tone don't count as new hits.
     */
    static soften(buf, ms, sr) {
        const out = new Float32Array(buf.length);
        const rise = Polish.peak(buf) / Math.max(1, ms / 1000 * sr);
        const hold = Math.round(0.015 * sr);
        const recent = new Int32Array(buf.length); // indices of falling maxima
        let head = 0, tail = 0, allowed = 0;
        for (let i = 0; i < buf.length; i++) {
            const v = Math.abs(buf[i]);
            while (tail > head && Math.abs(buf[recent[tail - 1]]) <= v) tail--;
            recent[tail++] = i;
            if (recent[head] <= i - hold) head++;
            const level = Math.abs(buf[recent[head]]);
            if (level === 0) { allowed = 0; continue; }
            // Silent samples don't use up the ramp.
            if (v > 0) allowed += rise;
            if (allowed > level) allowed = level;
            out[i] = buf[i] * (allowed / level);
        }
        return out;
    }

    static peak(buf) {
        let p = 0;
        for (let i = 0; i < buf.length; i++) {
            const v = Math.abs(buf[i]);
            if (v > p) p = v;
        }
        return p;
    }

    /* ---------- main chain ---------- */

    static process(input, settings, sr = SAMPLE_RATE) {
        const s = Polish.normalize_settings(settings);
        let buf = new Float32Array(input.length);
        for (let i = 0; i < input.length; i++) buf[i] = Number.isFinite(input[i]) ? input[i] : 0;

        if (s.pitch !== 0) {
            const shifted = Polish.resample(buf, Math.pow(2, s.pitch / 12));
            buf = s.pitchMode === "length" ? Polish.stretch(shifted, buf.length) : shifted;
        }
        if (s.highpass > 20) buf = Polish.run_biquad(buf, Polish.biquad("highpass", s.highpass, sr));
        if (s.lowpass < 20000) buf = Polish.run_biquad(buf, Polish.biquad("lowpass", s.lowpass, sr));
        if (s.tame < 0) buf = Polish.run_biquad(buf, Polish.biquad("peaking", 3500, sr, 0.8, s.tame));

        if (s.compress > 0) {
            const a = s.compress / 100;
            const threshold = Polish.db_to_gain(-3 - 27 * a);
            const ratio = 1 + 7 * a;
            const att = Math.exp(-1 / (0.002 * sr)), rel = Math.exp(-1 / (0.06 * sr));
            let env = 0;
            for (let i = 0; i < buf.length; i++) {
                const v = Math.abs(buf[i]);
                env = v > env ? att * env + (1 - att) * v : rel * env + (1 - rel) * v;
                if (env > threshold) {
                    const over = env / threshold;
                    buf[i] *= Math.pow(over, 1 / ratio - 1);
                }
            }
        }

        if (s.trim) {
            const thr = Polish.db_to_gain(-60);
            let start = 0, end = buf.length - 1;
            while (start < buf.length && Math.abs(buf[start]) < thr) start++;
            while (end > start && Math.abs(buf[end]) < thr) end--;
            if (end > start) buf = buf.slice(start, end + 1);
        }

        let autoFade = 0;
        if (s.maxLength > 0) {
            const n = Math.round(s.maxLength / 1000 * sr);
            if (n < buf.length) { buf = buf.slice(0, Math.max(1, n)); autoFade = Math.round(0.005 * sr); }
        }

        // After the compressor and the cuts, so it also catches what they leave.
        if (s.soften > 0) buf = Polish.soften(buf, s.soften, sr);

        const fin = Math.min(buf.length, Math.round(s.fadeIn / 1000 * sr));
        for (let i = 0; i < fin; i++) buf[i] *= Math.sin(0.5 * Math.PI * i / fin);
        const fout = Math.min(buf.length, Math.max(autoFade, Math.round(s.fadeOut / 1000 * sr)));
        for (let i = 0; i < fout; i++) {
            buf[buf.length - 1 - i] *= Math.sin(0.5 * Math.PI * i / fout);
        }

        // Level, then the ear-safe ceiling.
        const pk = Polish.peak(buf);
        let gain;
        if (s.normalize) gain = pk > 1e-6 ? Polish.db_to_gain(s.level) / pk : 1;
        else gain = Polish.db_to_gain(s.level);
        const ceiling = Polish.db_to_gain(Polish.CEILING_DB);
        if (pk * gain > ceiling) gain = ceiling / pk;
        for (let i = 0; i < buf.length; i++) buf[i] *= gain;
        return buf;
    }

    /* ---------- analysis ---------- */

    static analyze(buf, sr = SAMPLE_RATE) {
        let peak = 0, sum = 0;
        for (let i = 0; i < buf.length; i++) {
            const v = buf[i];
            const a = Math.abs(v);
            if (a > peak) peak = a;
            sum += v * v;
        }
        const rms = Math.sqrt(sum / Math.max(1, buf.length));
        // Share of energy above 2 kHz: the bright/fizzy part that tires ears.
        const hpc = Polish.biquad("highpass", 2000, sr);
        const high = Polish.run_biquad(Polish.run_biquad(buf, hpc), hpc);
        let highSum = 0;
        for (let i = 0; i < high.length; i++) highSum += high[i] * high[i];
        const harsh = sum > 1e-12 ? Math.min(1, highSum / sum) : 0;
        return {
            peakDb: Polish.gain_to_db(peak),
            rmsDb: Polish.gain_to_db(rms),
            lengthMs: buf.length / sr * 1000,
            harsh: harsh
        };
    }

    static harsh_label(h) {
        if (h < 0.25) return ["soft", "ok"];
        if (h < 0.55) return ["bright", "warn"];
        return ["harsh", "bad"];
    }

    /* ---------- shared output bus with level meter ---------- */

    static bus = null;
    static analyser = null;

    static output_node() {
        if (!AUDIO_CONTEXT) return null;
        if (!Polish.bus) {
            Polish.bus = AUDIO_CONTEXT.createGain();
            Polish.analyser = AUDIO_CONTEXT.createAnalyser();
            Polish.analyser.fftSize = 1024;
            // The meter reads the sound's real level; Preview volume only
            // changes what reaches your speakers, never the exported files.
            Polish.monitor = AUDIO_CONTEXT.createGain();
            Polish.monitor.gain.value = PreviewVolume.gain();
            Polish.bus.connect(Polish.analyser);
            Polish.analyser.connect(Polish.monitor);
            Polish.monitor.connect(AUDIO_CONTEXT.destination);
        }
        return Polish.bus;
    }

    // Play a raw AudioBuffer through the metered bus.
    static play_buffer(audio_buffer, when = 0, rate = 1, gain = 1) {
        ULBS();
        const src = AUDIO_CONTEXT.createBufferSource();
        src.buffer = audio_buffer;
        src.playbackRate.value = rate;
        let node = src;
        if (gain !== 1) {
            const g = AUDIO_CONTEXT.createGain();
            g.gain.value = gain;
            src.connect(g);
            node = g;
        }
        node.connect(Polish.output_node());
        src.start(when || AUDIO_CONTEXT.currentTime);
        src.onended = () => { try { node.disconnect(); src.disconnect(); } catch (e) {} };
        PolishMeter.wake();
        return src;
    }

    static buffer_from_array(arr) {
        const b = AUDIO_CONTEXT.createBuffer(1, Math.max(1, arr.length), SAMPLE_RATE);
        b.copyToChannel(arr instanceof Float32Array ? arr : Float32Array.from(arr), 0);
        return b;
    }

    static wav_data_uri(arr) {
        const out = new Array(arr.length);
        for (let i = 0; i < arr.length; i++) {
            out[i] = Math.floor(32767 * Math.max(-1, Math.min(arr[i], 1))) | 0;
        }
        return MakeRiff(SAMPLE_RATE, 16, out).dataURI;
    }
}

// Route every normal preview through the metered bus.
RealizedSound.prototype.play = function (loop = false) {
    ULBS();
    if (this.source != null) this.stop();
    this.source = AUDIO_CONTEXT.createBufferSource();
    this.source.buffer = this._buffer;
    this.source.loop = loop;
    this.source.connect(Polish.output_node());
    this.source.start(AUDIO_CONTEXT.currentTime);
    this.started_at = AUDIO_CONTEXT.currentTime;
    this.looping = loop;
    const src = this.source;
    this.source.onended = () => { try { src.disconnect(); } catch (e) {} };
    PolishMeter.wake();
};

/* Listening level for previews only (0–100 %, perceptual curve). Shared by every tab. */
class PreviewVolume {
    static KEY = "preview_volume";
    static controls = new Set();
    static value = (() => {
        try {
            const v = parseFloat(localStorage.getItem("preview_volume"));
            return Number.isFinite(v) ? Math.clamp(v, 0, 100) : 50;
        } catch (e) { return 50; }
    })();

    static gain() { return Math.pow(PreviewVolume.value / 100, 2); }

    static set(v) {
        PreviewVolume.value = Math.clamp(+v || 0, 0, 100);
        try { localStorage.setItem(PreviewVolume.KEY, String(PreviewVolume.value)); } catch (e) {}
        if (Polish.monitor) Polish.monitor.gain.setTargetAtTime(PreviewVolume.gain(), AUDIO_CONTEXT.currentTime, 0.015);
        for (const c of PreviewVolume.controls) c.sync();
    }

    // Builds a "Preview volume" row: label, range, % box.
    static control() {
        const row = document.createElement("div");
        row.className = "preview_volume";
        row.title = "How loud previews play on your speakers or headphones. Only affects listening: exported files, the meter and the Sound Board numbers are unchanged. Shared by every tab and remembered.";
        const label = document.createElement("span");
        label.textContent = "Preview vol";
        const range = document.createElement("input");
        range.type = "range";
        range.min = 0; range.max = 100; range.step = 1;
        range.className = "polish_range";
        range.setAttribute("aria-label", "Preview volume");
        const box = make_value_box(0, 100, PreviewVolume.value, v => PreviewVolume.set(v), "Preview volume in %.");
        const unit = document.createElement("span");
        unit.className = "polish_unit";
        unit.textContent = "%";
        range.addEventListener("input", () => PreviewVolume.set(range.value));
        range.addEventListener("keydown", e => e.stopPropagation());
        row.append(label, range, box, unit);
        const ctl = {sync() {
            range.value = PreviewVolume.value;
            if (document.activeElement !== box) box.value = Math.round(PreviewVolume.value);
        }};
        ctl.sync();
        PreviewVolume.controls.add(ctl);
        return row;
    }
}

/* Live peak meters: every registered canvas shows the shared bus level. */
class PolishMeter {
    static canvases = new Set();
    static running = false;
    static held = 0;
    static hold_time = 0;
    static data = null;
    static last_active = 0;

    static register(canvas) { PolishMeter.canvases.add(canvas); PolishMeter.draw(-Infinity); }

    static wake() {
        PolishMeter.last_active = performance.now();
        if (PolishMeter.running) return;
        PolishMeter.running = true;
        requestAnimationFrame(PolishMeter.tick);
    }

    static tick() {
        const an = Polish.analyser;
        let db = -Infinity;
        if (an) {
            if (!PolishMeter.data || PolishMeter.data.length !== an.fftSize) PolishMeter.data = new Float32Array(an.fftSize);
            an.getFloatTimeDomainData(PolishMeter.data);
            let p = 0;
            for (let i = 0; i < PolishMeter.data.length; i++) {
                const v = Math.abs(PolishMeter.data[i]);
                if (v > p) p = v;
            }
            db = Polish.gain_to_db(p);
            if (p > 1e-4) PolishMeter.last_active = performance.now();
        }
        const now = performance.now();
        if (db > PolishMeter.held || now - PolishMeter.hold_time > 1200) {
            PolishMeter.held = db;
            PolishMeter.hold_time = now;
        }
        PolishMeter.draw(db);
        if (now - PolishMeter.last_active < 1500) {
            requestAnimationFrame(PolishMeter.tick);
        } else {
            PolishMeter.running = false;
            PolishMeter.held = -Infinity;
            PolishMeter.draw(-Infinity);
        }
    }

    static x_for(db, w) {
        const min = -48;
        return Math.max(0, Math.min(1, (db - min) / -min)) * w;
    }

    static draw(db) {
        for (const c of PolishMeter.canvases) {
            if (!c.isConnected || c.offsetParent === null) continue;
            const ctx = c.getContext("2d");
            const w = c.width, h = c.height;
            ctx.clearRect(0, 0, w, h);
            ctx.fillStyle = "#e7d1a7";
            ctx.fillRect(0, 0, w, h);
            const x = PolishMeter.x_for(db, w);
            const grad = ctx.createLinearGradient(0, 0, w, 0);
            grad.addColorStop(0, "#5f8a4a");
            grad.addColorStop(PolishMeter.x_for(-12, w) / w, "#5f8a4a");
            grad.addColorStop(PolishMeter.x_for(-6, w) / w, "#c9a33a");
            grad.addColorStop(PolishMeter.x_for(-2, w) / w, "#b3452e");
            ctx.fillStyle = grad;
            ctx.fillRect(0, 2, x, h - 4);
            if (Number.isFinite(PolishMeter.held)) {
                ctx.fillStyle = "#000";
                ctx.fillRect(PolishMeter.x_for(PolishMeter.held, w) - 1, 0, 2, h);
            }
            ctx.fillStyle = "#5c574c";
            for (const mark of [-36, -24, -12, -6, 0]) {
                ctx.fillRect(Math.round(PolishMeter.x_for(mark, w)) - (mark === 0 ? 1 : 0), h - 4, 1, 4);
            }
        }
    }
}

/*
 * File saving that works both as a normal web page and inside a hosted
 * sandbox (where pages must use the `downloads` capability, and only some
 * extensions are allowed: other files are wrapped in a .zip).
 */
const FileSaver = {
    host: null,
    allowed: new Set(["zip", "json", "txt", "csv", "md", "html", "svg", "png", "jpg", "jpeg", "gif", "webp", "mp4", "webm", "pdf"]),

    init() {
        try {
            if (window.claude && typeof window.claude.use === "function") {
                window.claude.use("downloads").then(d => { FileSaver.host = d; }).catch(() => {});
            }
        } catch (e) {}
    },

    to_blob(data) {
        if (data instanceof Blob) return data;
        if (typeof data === "string" && data.startsWith("data:")) {
            const comma = data.indexOf(",");
            const meta = data.slice(5, comma);
            const body = data.slice(comma + 1);
            if (meta.endsWith(";base64")) {
                const bin = atob(body);
                const bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                return new Blob([bytes]);
            }
            return new Blob([decodeURIComponent(body)]);
        }
        return new Blob([data]);
    },

    async save(filename, data) {
        let blob = FileSaver.to_blob(data);
        if (FileSaver.host) {
            const ext = (filename.split(".").pop() || "").toLowerCase();
            if (!FileSaver.allowed.has(ext)) {
                const zip = new JSZip();
                zip.file(filename, blob);
                blob = await zip.generateAsync({type: "blob"});
                filename = filename + ".zip";
            }
            try {
                await FileSaver.host.save({filename, data: blob});
                return true;
            } catch (e) {
                if (e && (e.code === "declined" || e.code === "rate_limited")) return false;
                console.error("save failed", e);
            }
        }
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        return true;
    }
};
FileSaver.init();
