// Layer editor for Mixr: up to four layers, each with its own synth, preset,
// delay, pitch, level, reverse and mute, plus "your sounds" from other tabs.
class MixEditor {
    constructor(tab,parent) {
        this.tab=tab;
        this.catalog=Mixr.generators().filter((entry,index,entries)=>
            index===0 || entry.synth!==entries[index-1].synth);
        this.shown=2;
        this.root=document.createElement('section');this.root.className='mix-editor';
        parent.appendChild(this.root);
        this.rows=[];
        for(let slot=0;slot<Mixr_DSP.MAX_LAYERS;slot++)this.rows.push(this.build_row(slot));
        const bar=document.createElement('div');bar.className='mix-bar';
        this.add=document.createElement('button');this.add.textContent='+ Add layer';
        this.add.title='Add another layer (up to four).';
        this.add.addEventListener('click',()=>{this.shown=Math.min(Mixr_DSP.MAX_LAYERS,this.visible_count()+1);this.update();});
        this.both=document.createElement('button');this.both.textContent='Regen all';
        this.both.title='New variations of every layer that came from a preset.';
        this.both.addEventListener('click',()=>{tab.synth.regenerate_both();tab.parameter_changed();});
        bar.append(this.add,this.both);
        this.root.appendChild(bar);
        this.root.addEventListener('keydown',event=>event.stopPropagation());
        this.update();
    }

    build_row(slot) {
        const tab=this.tab;
        const letter='ABCD'[slot];
        const wrap=document.createElement('div');wrap.className='mix-layer';
        const top=document.createElement('div');top.className='mix-slot';
        const label=document.createElement('span');label.className='mix-letter';label.textContent=letter;
        const select=document.createElement('select');select.setAttribute('aria-label','Layer '+letter+' source');
        select.title='Pick a synth (a random preset of it), or one of your own saved sounds from another tab.';
        select.addEventListener('change',()=>{
            const v=select.value;
            if(v==='empty')tab.synth.set_source(slot,null);
            else if(v.startsWith('file:'))this.load_file(slot,v);
            else tab.synth.set_generator(slot,v,'*');
            tab.parameter_changed();
        });
        const preset=document.createElement('select');preset.className='mix-preset';
        preset.setAttribute('aria-label','Layer '+letter+' preset');
        preset.title='Which preset of this synth to use. "Any preset" picks a random one on each Regen.';
        preset.addEventListener('change',()=>{
            const cur=tab.synth.get_sources()[slot];
            if(!cur)return;
            tab.synth.set_generator(slot,cur.synth,preset.value);tab.parameter_changed();
        });
        const play=document.createElement('button');play.textContent='▶';play.title='Hear only this layer.';
        play.addEventListener('click',()=>this.preview(slot));
        const regen=document.createElement('button');regen.textContent='Regen';
        regen.setAttribute('aria-label','Regen '+letter);regen.title='A new variation of this layer.';
        regen.addEventListener('click',()=>{tab.synth.regenerate_source(slot);tab.parameter_changed();});
        top.append(label,select,preset,play,regen);

        const knobs=document.createElement('div');knobs.className='mix-knobs';
        const boxes={};
        const field=(key,text,min,max,unit,tip)=>{
            const l=document.createElement('label');l.title=tip;
            const t=document.createElement('span');t.textContent=text;
            const box=make_value_box(min,max,0,v=>{tab.synth.set_layer(slot,{[key]:v});tab.parameter_changed();},tip);
            const u=document.createElement('span');u.className='polish_unit';u.textContent=unit;
            l.append(t,box,u);knobs.appendChild(l);boxes[key]=box;
        };
        field('offset','Delay',0,2000,'ms','Start this layer later, e.g. a debris tail after an impact.');
        field('pitch','Pitch',-24,24,'st','Shift this layer up or down in semitones.');
        field('gain','Level',-40,12,'dB','Make this layer louder or quieter.');
        const check=(key,text,tip)=>{
            const l=document.createElement('label');l.title=tip;l.className='mix-check';
            const cb=document.createElement('input');cb.type='checkbox';
            cb.addEventListener('change',()=>{tab.synth.set_layer(slot,{[key]:cb.checked});tab.parameter_changed();});
            const t=document.createElement('span');t.textContent=text;l.append(cb,t);knobs.appendChild(l);boxes[key]=cb;
        };
        check('reverse','Rev','Play this layer backwards (good for swells and charge-ups).');
        check('mute','Mute','Silence this layer without losing it.');
        wrap.append(top,knobs);
        this.root.appendChild(wrap);
        return {wrap,select,preset,play,regen,boxes,knobs};
    }

    own_sounds() {
        const list=[];
        for(const t of (typeof tabs!=='undefined'?tabs:[])){
            if(!t || t.name==='Mixr' || !t.files)continue;
            t.files.forEach((f,i)=>list.push({tab:t,index:i,label:synth_display_name(t.name)+' › '+f[0]}));
        }
        return list;
    }

    load_file(slot,value) {
        const [,name,index]=value.split(':');
        const t=tabs.find(x=>x.name===name);
        const f=t && t.files[+index];
        if(!f)return;
        const synth=new t.synth.constructor();
        synth.apply_params(JSON.parse(f[1]));
        this.tab.synth.set_source(slot,synth,f[0]);
    }

    preview(slot) {
        const source=this.tab.synth.get_sources()[slot];
        if(!source || typeof Polish==='undefined')return;
        const solo={...source,mute:false};
        const pcm=Mixr_DSP.render({...this.tab.synth.params,sources:JSON.stringify([solo])});
        const settings=Object.assign({},this.tab.current_polish());
        Polish.play_buffer(Polish.buffer_from_array(Polish.process(pcm,settings)));
    }

    visible_count() {
        const sources=this.tab.synth.get_sources();
        let last=-1;
        sources.forEach((s,i)=>{if(s)last=i;});
        return Math.max(2,this.shown,last+1);
    }

    update() {
        const sources=this.tab.synth.get_sources();
        const locked=this.tab.synth.locked_param('sources');
        const own=this.own_sounds();
        const count=this.visible_count();
        this.rows.forEach((row,slot)=>{
            const {wrap,select,preset,play,regen,boxes,knobs}=row;
            wrap.hidden=slot>=count;
            const current=sources[slot];
            select.replaceChildren();
            const option=(parent,value,text)=>{const o=document.createElement('option');o.value=value;o.textContent=text;parent.appendChild(o);return o;};
            option(select,'empty','— empty —');
            const gen=document.createElement('optgroup');gen.label='Synths (random preset)';
            if(current&&!this.catalog.some(entry=>entry.synth===current.synth))
                option(gen,current.synth,synth_display_name(current.synth));
            for(const entry of this.catalog)option(gen,entry.synth,entry.family);
            select.appendChild(gen);
            if(own.length){
                const mine=document.createElement('optgroup');mine.label='Your sounds';
                for(const o of own)option(mine,'file:'+o.tab.name+':'+o.index,o.label);
                select.appendChild(mine);
            }
            select.value=current?current.synth:'empty';
            select.title=current ? synth_display_name(current.synth)+' · '+current.name : 'Pick a synth or one of your sounds.';

            preset.replaceChildren();
            const synth=current && Mixr.source(current.synth);
            const templates=synth ? Mixr.templates_for(synth) : [];
            if(current && !current.generator){
                option(preset,'',current.name||'Your sound');
                preset.value='';preset.disabled=true;
            } else {
                option(preset,'*','Any preset');
                for(const [name,tip,generator] of templates){const o=option(preset,generator,name);o.title=tip;}
                preset.value=current&&current.generator?current.generator:'*';
                preset.disabled=!current||locked||!templates.length;
            }
            play.disabled=!current;
            regen.disabled=!current || !current.generator || locked;
            const ls=Mixr_DSP.layer_settings(current);
            for(const key of ['offset','pitch','gain']){
                if(document.activeElement!==boxes[key])boxes[key].value=+ls[key].toFixed(2);
                boxes[key].disabled=!current;
            }
            boxes.reverse.checked=ls.reverse;boxes.mute.checked=ls.mute;
            boxes.reverse.disabled=boxes.mute.disabled=!current;
            knobs.classList.toggle('mix-knobs-off',!current);
            wrap.classList.toggle('mix-layer-muted',!!(current&&ls.mute));
        });
        this.add.hidden=count>=Mixr_DSP.MAX_LAYERS;
        this.both.disabled=this.rows.every(row=>row.regen.disabled);
    }
}
