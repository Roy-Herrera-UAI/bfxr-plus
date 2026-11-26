const test = require('node:test');
const assert = require('node:assert/strict');
const {createContext, plain} = require('./helpers/synth-context');

function run(code) {
    const api = createContext();
    api.load('js/Polish.js');
    return plain(api.run(code));
}

test('soften hits ramps a hard start and a mid-sound hit', () => {
    const r = run(`(() => {
        // square burst, 100 ms of silence, square burst
        const x = Float32Array.from({length: 13230}, (_, i) => i < 4410 || i >= 8820 ? (i % 100 < 50 ? 0.8 : -0.8) : 0);
        const y = Polish.soften(x, 10, SAMPLE_RATE);
        return [0, 220, 441, 4000, 8820, 9040, 9261, 13000].map(i => Math.abs(y[i]));
    })()`);
    const want = [0, 0.4, 0.8, 0.8, 0, 0.4, 0.8, 0.8];
    r.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 0.01, i + ': ' + v));
});

test('soften hits leaves steady low tones and slow swells alone', () => {
    const worst = run(`(() => {
        const x = Float32Array.from({length: SAMPLE_RATE}, (_, i) => Math.min(1, i / 8820) * Math.sin(2 * Math.PI * 45 * i / SAMPLE_RATE));
        const y = Polish.soften(x, 10, SAMPLE_RATE);
        let worst = 0;
        for (let i = 0; i < x.length; i++) worst = Math.max(worst, Math.abs(x[i] - y[i]));
        return worst;
    })()`);
    assert.ok(worst < 0.02, 'changed by ' + worst);
});

test('soften hits is off by default, copes with silence and never adds level', () => {
    assert.equal(run('Polish.normalize_settings({}).soften'), 0);
    assert.equal(run('Polish.is_neutral({soften: 5})'), false);
    assert.equal(run('Polish.normalize_settings({soften: 999}).soften'), 999);
    assert.equal(run('Polish.normalize_settings({soften: -1}).soften'), 0);
    assert.deepEqual(run('Array.from(Polish.process(new Float32Array(50), {soften: 5}))'), new Array(50).fill(0));
    assert.equal(run(`(() => {
        let seed = 1;
        const x = Float32Array.from({length: 8000}, () => ((seed = seed * 16807 % 2147483647) / 2147483647 - 0.5));
        return Polish.soften(x, 5, SAMPLE_RATE).every((v, i) => Number.isFinite(v) && Math.abs(v) <= Math.abs(x[i]) + 1e-6);
    })()`), true);
});

test('values far past the slider ranges still render finite, audible sound', () => {
    assert.deepEqual(run(`(() => {
        const x = Float32Array.from({length: 4410}, (_, i) => Math.sin(i * 0.3));
        const bad = [];
        for (const f of Polish.FIELDS) for (const value of [f[7], f[8]]) {
            const y = Polish.process(x, {[f[0]]: value});
            const peak = Polish.peak(y);
            if (!y.every(Number.isFinite) || peak > 1) bad.push([f[0], value, peak]);
            if (f[0] === "compress" && peak < 0.1) bad.push([f[0], value, peak]);
        }
        return bad;
    })()`), []);
});
