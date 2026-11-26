const test = require('node:test');
const assert = require('node:assert/strict');
const {createContext, plain} = require('./helpers/synth-context');

// One second of a 440 Hz sine through Polish; frequency comes from rising zero crossings.
function shift(pitch, pitchMode) {
    const api = createContext();
    api.load('js/Polish.js');
    return plain(api.run(`(() => {
        const input = Float32Array.from({length: SAMPLE_RATE}, (_, i) => Math.sin(2 * Math.PI * 440 * i / SAMPLE_RATE));
        const out = Polish.process(input, {pitch: ${pitch}, pitchMode: '${pitchMode}', normalize: false, level: 0});
        const body = out.subarray(2048, out.length - 2048);
        let crossings = 0, peak = 0, largestStep = 0;
        for (let i = 1; i < body.length; i++) {
            if (body[i - 1] < 0 && body[i] >= 0) crossings++;
            peak = Math.max(peak, Math.abs(body[i]));
            largestStep = Math.max(largestStep, Math.abs(body[i] - body[i - 1]));
        }
        return {length: out.length, hz: crossings * SAMPLE_RATE / body.length, peak, largestStep};
    })()`));
}

for (const pitch of [-12, -5, 7, 12]) {
    test('keep length shifts ' + pitch + ' semitones without changing the length', () => {
        const result = shift(pitch, 'length'), hz = 440 * Math.pow(2, pitch / 12);
        assert.equal(result.length, 44100);
        assert.ok(Math.abs(result.hz / hz - 1) < 0.02, 'frequency ' + result.hz);
        assert.ok(result.peak < 1, 'peak ' + result.peak);
        assert.ok(result.largestStep < 2 * Math.PI * hz / 44100 * 1.2, 'click ' + result.largestStep);
    });
}

test('speed mode changes the length along with the pitch', () => {
    assert.equal(shift(12, 'speed').length, 22050);
    assert.equal(shift(-12, 'speed').length, 88200);
});

test('settings saved without a pitch mode still use speed', () => {
    const api = createContext();
    api.load('js/Polish.js');
    assert.equal(api.run("Polish.normalize_settings({pitch: 3}).pitchMode"), 'speed');
    assert.equal(api.run("Polish.normalize_settings({pitchMode: 'bogus'}).pitchMode"), 'speed');
});

test('keep length leaves the attack intact and copes with very short sounds', () => {
    const api = createContext();
    api.load('js/Polish.js');
    assert.deepEqual(plain(api.run(`(() => {
        const source = Float32Array.from({length: 4000}, (_, i) => i < 3 ? 1 : 0);
        const out = Polish.stretch(source, 6000);
        const tiny = Polish.process(new Float32Array([0.5, -0.5, 0.5]), {pitch: 12, pitchMode: 'length'});
        return {start: Array.from(out.subarray(0, 4)), tiny: tiny.length, finite: tiny.every(Number.isFinite)};
    })()`)), {start: [1, 1, 1, 0], tiny: 3, finite: true});
});
