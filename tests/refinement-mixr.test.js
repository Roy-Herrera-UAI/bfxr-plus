const test=require('node:test');
const assert=require('node:assert/strict');
const {createContext,plain}=require('./helpers/synth-context');
const setup=()=>createContext(['Clonkr','Jinglr','Mixr']);
test('Mixr holds up to four independent snapshots and rejects recursive mixes',()=>{
 const {run}=setup();
 assert.equal(run(`(()=>{const mix=new Mixr(),source=new Clonkr();source.generate_recipe('glass_ping');
 mix.set_source(0,source,'Glass');const saved=mix.params.sources;source.set_param('seed',.81);
 if(mix.params.sources!==saved)return false;mix.set_source(1,mix,'Recursive');
 if(mix.get_sources()[1])return false;mix.set_source(1,source,'Changed glass');
 const one=mix.get_sources()[0];mix.set_param('sources',[one,one,one,one,one,one]);return mix.get_sources().length===4;})()`),true);
});
test('Mixr balance endpoints isolate sources and one occupied slot stays audible',()=>{
 const {run}=setup();
 const data=run(`(()=>{const p={sources:'[{"synth":"A"},{"synth":"B"}]',masterVolume:.5};
 const render=s=>new Float32Array(9000).fill(s.synth==='A'?.2:-.4);
 return [Mixr_DSP.render({...p,balance:0},render),Mixr_DSP.render({...p,balance:1},render),
 Mixr_DSP.render({...p,balance:.5},render),Mixr_DSP.render({...p,sources:'[null,{"synth":"B"}]',balance:0},render)];})()`);
 assert.equal(data[0][1000],Math.fround(.2));assert.equal(data[1][1000],Math.fround(-.4));
 assert.equal(data[2][1000],Math.fround(-.1));assert.equal(data[3][1000],data[1][1000]);
 assert.ok(data.every(a=>a.every(Number.isFinite)&&a.at(-1)===0));
});
test('Mixr sound files and share links carry both source snapshots',()=>{
 const {run,load}=setup();load('js/SaveLoad.js');
 assert.equal(run(`(()=>{const s=new Mixr(),source=new Clonkr();source.generate_recipe('wood_knock');s.set_source(0,source,'Wood');
 source.generate_recipe('glass_ping');s.set_source(1,source,'Glass');s.set_param('balance',.71);s.generate_sound();const original=s.sound.getBuffer();
 tabs=[{synth:s}];const link=SaveLoad.shallow_dict_serialize('Mixr','Wood ~ glass',s.params);
 const decoded=SaveLoad.shallow_dict_deserialize(link),copy=new Mixr();copy.apply_params(decoded[2]);copy.generate_sound();
 return decoded[1]==='Wood ~ glass'&&copy.sound.getBuffer().every((v,i)=>v===original[i]);})()`),true);
});
test('Mix this sound opens Mixr before saving, fills all four layers, then starts a fresh file',()=>{
 const {run,load}=setup();load('js/Tab.js');
 assert.equal(run(`(()=>{const source=Object.create(Tab.prototype);source.synth=new Clonkr();source.get_current_file_name=()=> 'Knock';
 const destination={name:'Mixr',synth:new Mixr(),set_active_tab(){this.open=true;},parameter_changed(){if(!this.open)throw Error('inactive');},
 create_new_sound_from_params(name,params,force){this.forced=force;this.synth.apply_params(params);}};
 tabs=[source,destination];for(let i=0;i<4;i++)source.mix_sound();if(destination.synth.get_sources().filter(Boolean).length!==4)return false;
 source.mix_sound();return destination.forced&&destination.synth.get_sources().filter(Boolean).length===1;})()`),true);
});
test('retired collections survive serialization and active tab names survive navigation pruning',()=>{
 const {run,load}=setup();load('js/SaveLoad.js');
 const result=plain(run(`(()=>{const archive={files:[['Old weather','{}','{}']],selected_file_index:0};SaveLoad.loaded_data={Weathr:archive};
 let opened;tabs=['Bfxr','Jinglr','Mixr','Pluckr'].map(name=>({synth:{name},files:[],set_active_tab(){opened=name;}}));
 SaveLoad.restore_active_tab({active_tab_index:28});const legacy=opened;SaveLoad.restore_active_tab({active_tab_index:9});
 const mix=opened;SaveLoad.restore_active_tab({active_tab_name:'Jinglr',active_tab_index:28});
 return [legacy,mix,opened,JSON.parse(SaveLoad.serialize_collection()).Weathr];})()`));
 assert.deepEqual(result.slice(0,3),['Pluckr','Mixr','Jinglr']);assert.equal(result[3].files[0][0],'Old weather');
});

test('Mixr preserves edited musical phrases through source sanitization',()=>{
 const {run}=setup();
 assert.equal(run(`(()=>{const mix=new Mixr(),source=new Jinglr();
 source.set_param('phrase',JSON.stringify([{degree:null,beats:2},{degree:13,beats:.25}]));
 const phrase=source.params.phrase;mix.set_source(0,source,'Hand edited');
 const saved=mix.get_sources()[0],restored=new Jinglr();Mixr.sanitize_source(restored,saved.params);
 return saved.params.phrase===phrase&&restored.params.phrase===phrase;})()`),true);
});

test('nested Pluckr snapshots run the same migrations as directly loaded sounds',()=>{
 const {run}=createContext(['Pluckr','Mixr']);
 assert.equal(run(`(()=>{const strings=new Pluckr(),old={...strings.params,material:5};
 delete old.tremolo;delete old.tremoloRate;
 const restored=Mixr.sanitize_source(new Pluckr(),old);
 return restored.material===4&&restored.tremolo===.35&&restored.tremoloRate===1.7;})()`),true);
});

test('Mixr layers apply delay, pitch, level, reverse and mute, and never hard-clip',()=>{
 const {run}=setup();
 const d=plain(run(`(()=>{const render=s=>new Float32Array(4410).fill(s.synth==='A'?.5:.25);const base={masterVolume:.5,balance:.5};
 const plain=Mixr_DSP.render({...base,sources:JSON.stringify([{synth:'A'}])},render);
 const late=Mixr_DSP.render({...base,sources:JSON.stringify([{synth:'A',offset:100}])},render);
 const low=Mixr_DSP.render({...base,sources:JSON.stringify([{synth:'A',pitch:-12}])},render);
 const quiet=Mixr_DSP.render({...base,sources:JSON.stringify([{synth:'A',gain:-6}])},render);
 const muted=Mixr_DSP.render({...base,sources:JSON.stringify([{synth:'A'},{synth:'B',mute:true}])},render);
 const loud=Mixr_DSP.render({...base,sources:JSON.stringify([{synth:'A',gain:12},{synth:'A',gain:12},{synth:'B',gain:12},{synth:'B',gain:12}])},render);
 const ramp=s=>Float32Array.from({length:4410},(_,i)=>i/4410*.5);
 const rev=Mixr_DSP.render({...base,sources:JSON.stringify([{synth:'A',reverse:true}])},ramp);
 return {first:plain[10],lateStart:late[10],lateAt:late[4500],lowLen:low.length,quiet:quiet[10],muted:muted[10],
  loudPeak:Math.max(...loud.map(Math.abs)),loudFlat:loud[100]===loud[2000],revStart:rev[0]>rev[4000]};})()`));
 assert.equal(d.first,Math.fround(.5));assert.equal(d.lateStart,0);assert.equal(d.lateAt,Math.fround(.5));
 assert.equal(d.lowLen,8820);assert.ok(Math.abs(d.quiet-.5*Math.pow(10,-6/20))<1e-6);
 assert.equal(d.muted,Math.fround(.5));assert.ok(d.loudPeak<=1);assert.ok(d.loudFlat);assert.ok(d.revStart);
});
