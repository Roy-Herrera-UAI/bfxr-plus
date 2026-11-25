// Up to four independently saved sounds (layers), mixed together.
// A and B share the Balance control; every layer also has its own delay,
// pitch, level, reverse and mute settings.
class Mixr_DSP {
    static MAX_LAYERS = 4;

    static layer_settings(source) {
        const num = (v, lo, hi) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0;
        return {
            offset: num(source && source.offset, 0, 2000),   // ms
            pitch: num(source && source.pitch, -24, 24),     // semitones
            gain: num(source && source.gain, -40, 12),       // dB
            reverse: !!(source && source.reverse),
            mute: !!(source && source.mute)
        };
    }

    // Reverse and pitch-shift one rendered layer.
    static shape_layer(pcm, source) {
        const s = Mixr_DSP.layer_settings(source);
        let out = pcm;
        if (s.reverse) out = Float32Array.from(out).reverse();
        if (s.pitch !== 0) {
            const ratio = Math.pow(2, s.pitch / 12);
            const n = Math.max(1, Math.floor(out.length / ratio));
            const shifted = new Float32Array(n);
            for (let i = 0; i < n; i++) {
                const p = i * ratio, j = Math.floor(p), f = p - j;
                const a = out[j] || 0, b = out[j + 1] || 0;
                shifted[i] = a + (b - a) * f;
            }
            out = shifted;
        }
        return out;
    }

    static render(p, renderSource = source => Mixr.render_source(source, Number.isFinite(source.renderSeed) ? source.renderSeed : p.seed)) {
        let sources;
        try { sources = JSON.parse(p.sources); } catch { sources = []; }
        if (!Array.isArray(sources)) sources = [];
        sources = sources.slice(0, Mixr_DSP.MAX_LAYERS);
        const live = sources.map(source => source && !Mixr_DSP.layer_settings(source).mute ? source : null);
        const pcm = live.map(source => source ? Mixr_DSP.shape_layer(renderSource(source), source) : null);
        const offsets = live.map(source => source ? Math.round(Mixr_DSP.layer_settings(source).offset / 1000 * SoundDSP.rate) : 0);
        const balance = Number.isFinite(p.balance) ? SoundDSP.clamp(p.balance, 0, 1) : 0.5;
        const volume = Number.isFinite(p.masterVolume) ? SoundDSP.clamp(p.masterVolume, 0, 1) : 0.5;
        const ends = pcm.map((a, i) => a ? a.length + offsets[i] : 0);
        const out = new Float32Array(Math.min(SoundDSP.rate * 12, Math.max(4410, ...ends)));
        const both = pcm[0] && pcm[1];
        for (let slot = 0; slot < pcm.length; slot++) {
            if (!pcm[slot]) continue;
            const base = slot < 2 ? (both ? (slot === 0 ? 1 - balance : balance) : 1) : 0.5;
            const gain = base * volume * 2 * Math.pow(10, Mixr_DSP.layer_settings(live[slot]).gain / 20);
            const off = offsets[slot];
            for (let i = 0; i < pcm[slot].length && i + off < out.length; i++) out[i + off] += pcm[slot][i] * gain;
        }
        // Scale the whole mix down when layers add up past full scale,
        // instead of clipping (clipping adds harsh distortion).
        let peak = 0;
        for (let i = 0; i < out.length; i++) {
            if (!Number.isFinite(out[i])) out[i] = 0;
            const a = Math.abs(out[i]);
            if (a > peak) peak = a;
        }
        const scale = peak > 1 ? 1 / peak : 1;
        for (let i = 0; i < out.length; i++) {
            out[i] = SoundDSP.clamp(out[i] * scale, -1, 1);
            if (i > out.length - 128) out[i] *= (out.length - 1 - i) / 127;
        }
        return out;
    }
}
