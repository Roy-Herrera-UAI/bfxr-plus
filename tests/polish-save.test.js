const test = require('node:test');
const assert = require('node:assert/strict');
const {createContext, plain} = require('./helpers/synth-context');

function setup() {
    const api = createContext();
    for (const source of ['js/Polish.js', 'js/Tab.js', 'js/PolishPanel.js', 'js/SaveLoad.js']) api.load(source);
    api.run(`
        var tab = Object.create(Tab.prototype);
        Object.assign(tab, {
            name: 'Bfxr', files: [], selected_file_index: -1, create_new_sound: true,
            played: [],
            synth: {name: 'Bfxr', version: '1', apply_params() {}}, play_on_change: true,
            play_sound() { this.played.push(this.current_polish().lowpass); },
            update_ui() {}, set_active_tab() {}, find_unique_filename(n) { return n; }
        });
        var tabs = [tab];
        SaveLoad.save_all_collections = () => {};
        PolishShared.set({lowpass: 9000});
        tab.flash_note = () => {};
        tab.update_polish_ui = () => {};
        tab.redraw_waveform = () => {};
        tab.synth.generate_sound = () => {};
    `);
    return api;
}

test('a saved sound carries its Polish and gets it back on load', () => {
    const result = plain(setup().run(`(() => {
        tab.create_new_sound_from_params('A', {x: 1}, true, {lowpass: 3000, trim: true});
        const saved = tab.serialize_params();
        tab.files = []; tab.selected_file_index = -1; tab.played = [];
        SaveLoad.load_serialized_synth(saved);
        return {saved: JSON.parse(saved).polish, loaded: tab.files[0][3], played: tab.played};
    })()`));
    assert.equal(result.saved.lowpass, 3000);
    assert.equal(result.saved.trim, true);
    assert.deepEqual(result.loaded, result.saved);
    assert.deepEqual(result.played, [3000]);
});

test('a plain .bfxr without Polish takes the last-used settings', () => {
    assert.equal(setup().run(`(() => {
        SaveLoad.load_serialized_synth(JSON.stringify({synth_type: 'Bfxr', file_name: 'B', params: {x: 1}}));
        return tab.current_polish().lowpass;
    })()`), 9000);
});

test('new sounds in another generator start with the last Polish used', () => {
    assert.equal(setup().run(`(() => {
        tab.create_new_sound_from_params('A', {x: 1}, true);
        tab.set_polish({lowpass: 4000});
        const other = Object.create(Tab.prototype);
        Object.assign(other, {files: [['B', '{}', '{}']], selected_file_index: 0, synth: {}});
        return other.current_polish().lowpass;
    })()`), 4000);
});

test('"same for all sounds" overrides without overwriting, and survives a reload', () => {
    const result = plain(setup().run(`(() => {
        tab.create_new_sound_from_params('A', {x: 1}, true, {lowpass: 3000});
        tab.create_new_sound_from_params('B', {x: 2}, true, {lowpass: 5000});
        tab.set_polish_lock(true);
        tab.selected_file_index = 0;
        const locked = tab.current_polish().lowpass;
        tab.set_polish({lowpass: 7000});
        const exported = tab.polish_for(tab.files[1]).lowpass;
        PolishShared._state = null;
        const reloaded = PolishShared.locked() && PolishShared.copy().lowpass;
        tab.set_polish_lock(false);
        return {locked, exported, reloaded, own: tab.files.map(f => f[3].lowpass)};
    })()`));
    assert.deepEqual(result, {locked: 5000, exported: 7000, reloaded: 7000, own: [3000, 5000]});
});

test('a Polish preset round-trips and rejects other files', () => {
    const result = plain(setup().run(`(() => {
        tab.create_new_sound_from_params('A', {x: 1}, true, {lowpass: 3000, trim: true});
        const text = Polish.preset_string(tab.current_polish());
        tab.set_polish({lowpass: 12000, trim: false});
        tab.load_polish_preset(text);
        const loaded = tab.current_polish();
        tab.load_polish_preset(tab.serialize_params());
        tab.load_polish_preset('nonsense');
        return {lowpass: loaded.lowpass, trim: loaded.trim, after: tab.current_polish().lowpass};
    })()`));
    assert.deepEqual(result, {lowpass: 3000, trim: true, after: 3000});
});
