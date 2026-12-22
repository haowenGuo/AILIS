import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {catalog} from '../scripts/r12-motion-review/catalog.mjs';
import {openRatings} from '../scripts/r12-motion-review/store.mjs';
import {editor} from '../scripts/r12-motion-review/scores.js';
import {tapCycles,idleStories} from '../src/character/r12-pet-performance.js';
import {takes} from '../src/character/r12-intent-poses.js';
import {petCurves} from '../src/character/r12-pet-poses.js';
import {composePerformance} from '../src/character/r12-performance-composer.js';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../dist/Resources/AilisR12/',import.meta.url));
const file=name=>fs.readFileSync(new URL('../Resources/AilisR12/'+name,import.meta.url));
const refs=JSON.parse(file('Ailis.model3.json')).FileReferences;
const list=catalog(refs);

test('retakes: three separate skirt gestures and linked three-beat cues',()=>{
    const first=n=>list[n-1].play.beats[0];
    assert.equal(first(15).performance.hands,'交叠裙前');
    assert.equal(first(17).performance.hands,'捏裙角');
    assert.equal(first(25).armDetail,'apron');
    assert.ok(!first(25).performance.hands);
    assert.equal(list.filter(m=>m.group==='口播动作' &&
        m.play.beats[0].performance.hands==='交叠裙前').length,3);
    for(const n of [9,10]){
        const beats=list[n-1].play.beats;
        for(const [i,b] of beats.slice(0,-1).entries())
            assert.ok(Math.abs(b.armSpan-(beats[i+1].at-b.at))<1e-6);
        assert.equal(beats.at(-1).armSpan,undefined);
    }
});

test('each desktop score and touch variant has a unique selectable entry',()=>{
    assert.equal(new Set(list.map(m=>m.id)).size,440);
    assert.equal(list.filter(m=>m.group==='口播动作').length,Object.values(takes).flat().length);
    assert.equal(list.filter(m=>m.group==='旧版对照').length,20);
    for(const m of list){
        if(m.play.pair){
            const other=list.find(v=>v.play.pair===m.play.pair&&v.id!==m.id);
            assert.ok(other && other.play.side!==m.play.side);
        }
        assert.ok(!m.detail.includes('undefined'));
    }
    for(const s of Object.values(tapCycles).flat())assert.ok(list.some(m=>m.play.story===s&&m.group==='点击互动'));
    for(const s of Object.values(idleStories))assert.ok(list.some(m=>m.play.story===s));
    for(const key of Object.keys(refs.Motions))assert.ok(list.some(m=>m.play.clip===key));
    for(const {Name} of refs.Expressions)assert.ok(list.some(m=>m.play.face===Name));
});

test('all reviewed paths bind finite curves to this staged Cubism model',{
    skip:!fs.existsSync(path.join(root,'runtime/core.js')) && 'Requires pnpm build:desktop'
},async()=>{
    createRequire(import.meta.url)('../scripts/r12-inventory.cjs').verifyR12(path.resolve(root,'../..'));
    const core=fs.readFileSync(path.join(root,'runtime/core.js'),'utf8');
    const C=new Function('module','exports','require','__dirname',core+';return Live2DCubismCore;')({},{},createRequire(import.meta.url),root);
    await new Promise(r=>setTimeout(r,550));
    const data=file('Ailis.moc3');
    const moc=C.Moc.fromArrayBuffer(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
    const model=C.Model.fromMoc(moc),p=model.parameters,indices=new Map(p.ids.map((id,i)=>[id,i]));
    const clips=new Map();
    for(const [key,[{File}]] of Object.entries(refs.Motions)){
        const {Meta,Curves}=JSON.parse(file(File));
        clips.set(key,{duration:Meta.Duration,curves:Curves.map(c=>({Id:c.Id,samples:Float32Array.from(c.Segments.filter((_,j)=>j%3===1))}))});
    }
    for(const [name,clip] of clips)if(name!=='Idle')for(const {Id} of clips.get('Idle').curves){
        if(!clip.curves.some(c=>c.Id===Id))clip.curves.push({Id,samples:new Float32Array(clip.duration*60+1).fill(p.defaultValues[indices.get(Id)])});
    }
    let checked=0;
    function check(id,curves){
        p.values.set(p.defaultValues);
        for(const {Id,samples} of curves){
            assert.ok(indices.has(Id),id+' missing '+Id);
            assert.ok(samples.length && samples.every(Number.isFinite),id+' invalid '+Id);
            p.values[indices.get(Id)]=samples[Math.floor(samples.length*.46)];
        }
        model.update();
        checked++;
    }
    for(const {id,play} of list){
        let previous;
        for(const b of play.beats||[]){
            const score=composePerformance(clips,b.performance,.8,true,b.emotion,b.armSpan,previous,b.armDetail);
            assert.ok(score?.seconds>0,id);
            check(id,score.curves);previous=score.acting;
        }
        if(play.clip)check(id,clips.get(play.clip).curves);
        if(play.face){
            const expr=JSON.parse(file(refs.Expressions.find(f=>f.Name===play.face).File));
            check(id,expr.Parameters.map(({Id,Value})=>({Id,samples:[Value]})));
        }
        for(const b of play.story||[]){
            const clip=clips.get(b.motion);
            assert.ok(clip && b.until>0 && b.until<=clip.duration,id+' invalid beat span '+b.until);
            check(id,(b.accent&&petCurves(clip,b.accent,play.side))||clip.curves);
        }
    }
    model.release();moc._release();
    assert.ok(checked>=list.length);
    console.log('Bound',list.length,'entries,',checked,'beat samples (not visual approval)');
});

test('changed drafts, stale tabs, failed saves and reload retain per-item ownership',async()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'r12-scores-spec-'));
    const items=catalog(refs),store=openRatings(dir,items,'test');
    const [a,b]=items;
    let fail=false;
    const edit=editor({},()=>{},async body=>{
        await new Promise(r=>setTimeout(r,4));
        if(fail)throw Error('offline');
        return store.save(body);
    });
    edit.change(a,{score:2});
    await new Promise(r=>setTimeout(r,1));
    edit.change(b,{score:4});edit.change(a,{score:5});edit.change(a,{note:'第 2 拍',tags:['手型自然'],at:2.06});
    assert.ok(await edit.flush());
    const reload=openRatings(dir,items,'test');
    assert.deepEqual(reload.all()[a.id],edit.get(a.id));
    assert.equal(edit.get(a.id).score,5);
    assert.equal(edit.get(b.id).note,'');
    assert.equal(reload.all()[b.id].score,4);
    const input={id:b.id,fingerprint:b.fingerprint,rating:edit.get(b.id),revision:0};
    assert.equal(store.save(input).status,409);
    assert.equal(store.save({...input,rating:{...input.rating,score:8}}).status,400);
    fail=true;await edit.change(b,{score:1});assert.equal(await edit.flush(),false);
    fail=false;await edit.retry(b);assert.equal(await edit.flush(),true);
    assert.equal(store.all()[b.id].score,1);
    assert.equal(store.export().records.length,2);
    assert.deepEqual(openRatings(dir,catalog(refs),'new').all(),{});
});
