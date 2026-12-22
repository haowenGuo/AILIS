import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {catalog} from '../src/character/r12-catalog.js';
import {createMaidScores} from '../src/character/r12-maid.js';
import {compileStudio} from '../src/character/r12-studio.js';
import {illustratedIds} from '../src/character/r12-illustrated.js';
import {tapCycles} from '../src/character/r12-pet-performance.js';
import {polishNumbers} from '../src/character/r12-polish-catalog.js';
import {waveHeartTake} from '../src/spoken-performance.js';

const file=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const json=name=>JSON.parse(file('Resources/AilisR12/'+name));
const refs=json('Ailis.model3.json').FileReferences;
const clips=new Map(Object.entries(refs.Motions).map(([name,[{File}]])=>{
    const {Meta,Curves}=json(File);
    return [name,{duration:Meta.Duration,curves:Curves.map(({Id,Segments})=>({
        Id,samples:Float32Array.from(Segments.filter((_,i)=>i%3===1))
    }))}];
}));
const items=catalog(refs);
const active=items.filter(i=>i.group!=='旧版对照');

test('desktop IDs, roles, mirroring and every curve agree with the approved review',()=>{
    const maid=createMaidScores(clips,refs);
    const baseline=file('tests/fixtures/r12-maid-baseline.ndjson').trim().split(/\r?\n/).map(s=>JSON.parse(s).slice(0,2));
    assert.deepEqual(active.map(m=>[m.number,m.id]),baseline);
    assert.equal(maid.size,420);
    assert.equal(polishNumbers.size,245);
    for (const m of items) {
        const score=maid.take(m.id),n=Number(m.number);
        if(m.group==='旧版对照') { assert.equal(score,undefined); continue; }
        const play=illustratedIds.includes(n)?{board:n}:{studio:true,...m.play};
        if (polishNumbers.has(n)) play.refine=true;
        const expected=compileStudio(clips,{...m,play});
        assert.equal(score.illustrated.id,n);
        assert.equal(score.seconds,expected.seconds);
        assert.deepEqual(score.curves,expected.curves,m.id);
        const {story,side,beats,clip,face}=m.play;
        let actual;
        if(story) actual=maid.story(story,side);
        if(clip) actual=maid.clip(clip);
        if(face) actual=maid.face(face);
        if(beats?.length===1) {
            const beat=beats[0];
            actual=maid.directed(m.group==='口播动作'?{...beat,intent:m.section,variant:m.title}:beat);
        } else if(beats) {
            const id=maid.sequence(beats.map(b=>({...b,motion:'none'})),beats[0].waveHeart);
            assert.equal(id,m.id);
            let start=0;
            for(const [i,beat] of beats.entries()) {
                const part=maid.segment(id,i,beat);
                actual=part.score;
                if(i===beats.length-1)assert.equal(part.end,null);
                else assert(part.end>start && part.end<actual.seconds);
                start=part.end;
            }
        }
        assert.equal(actual?.illustrated.id,n,m.id);
    }
    for (const pool of Object.values(tapCycles)) for (const story of pool)
        for(const side of ['L','R']) assert(maid.story(story,side));
});

test('unknown or conflicting cues cannot select a different catalog pose',()=>{
    const maid=createMaidScores(clips,refs);
    const item=active[125],beat=item.play.beats[0];
    assert.equal(maid.directed({...beat,intent:item.section,variant:'不存在'}),undefined);
    assert.equal(maid.directed({...beat,intent:item.section,variant:item.title,performance:{head:'微抬'}}),undefined);
    assert.equal(maid.directed({performance:{head:'低头',style:'矜持',legs:'并膝'}}),undefined);
    assert.equal(maid.sequence([{intent:'表达亲近'},{intent:'真诚感谢'}]),undefined);
    assert.equal(maid.story([], 'L'),undefined);
    assert.equal(maid.take('clip-unavailable'),undefined);
});

test('optional delivery hints retain a unique illustrated gesture, not a different body pose',()=>{
    const maid=createMaidScores(clips,refs);
    const beat={emotion:'love',performance:{hands:'比心',style:'俏皮',size:'小幅',tempo:'轻快'}};
    const original=structuredClone(beat);
    assert.equal(maid.directed(beat),maid.take('hands-比心'));
    assert.deepEqual(beat,original);
    for(const extra of [{head:'低头'},{gaze:'躲闪'},{eyes:'闭眼'},{legs:'并膝'},{body:'侧倾'},
        {ending:'回望'},{side:'右'},{rhythm:'轻摆'},{leftHand:'招手'},{style:'unknown'}])
        assert.equal(maid.directed({...beat,performance:{...beat.performance,...extra}}),undefined);
    const scene=active.find(i=>i.id==='scene-P7').play.beats[0];
    assert.equal(maid.directed({...scene,performance:{...scene.performance,style:'慵懒'}}),undefined);
    const variant=active.find(i=>i.group==='口播动作');
    const source=variant.play.beats[0];
    assert.equal(maid.directed({...source,intent:variant.section,variant:variant.title,
        performance:{...source.performance,tempo:'轻快'}}),undefined);
});

test('accented wave and heart select and play the same continuous score on both onsets',()=>{
    const maid=createMaidScores(clips,refs);
    for(const [style,take] of [['俏皮','playful'],['矜持','bashful'],['优雅','tender']]){
        const wave={emotion:'happy',motion:'none',performance:{rightHand:'招手',style}};
        const heart={emotion:'love',motion:'none',performance:{hands:'比心',size:'小幅'}};
        const id=maid.sequence([wave,heart],waveHeartTake(wave,heart));
        assert.equal(id,'wave-'+take);
        const first=maid.segment(id,0,wave),last=maid.segment(id,1,heart);
        assert.equal(first.score,maid.take(id));
        assert.equal(first.score,last.score);
        assert.ok(first.end>0);
        assert.equal(last.end,null);
        const changed={...heart,performance:{...heart.performance,eyes:'闭眼'}};
        assert.equal(maid.sequence([wave,changed],waveHeartTake(wave,changed)),undefined);
        assert.equal(maid.segment(id,1,changed),undefined);
        assert.equal(maid.sequence([{...wave,performance:{leftHand:'招手',style}},heart],take),undefined);
    }
});

test('continuous takes can supply their own gaze but cannot replace a requested gaze',()=>{
    const maid=createMaidScores(clips,refs);
    const wave={emotion:'shy',motion:'none',performance:{rightHand:'招手',gaze:'躲闪'}};
    const heart={emotion:'love',motion:'none',performance:{hands:'比心'}};
    const slow={...wave,emotion:'happy',performance:{rightHand:'招手',tempo:'舒缓'}};
    assert.equal(maid.sequence([slow,heart],waveHeartTake(slow,heart)),'wave-tender');
    const id=maid.sequence([wave,heart],waveHeartTake(wave,heart));
    assert.equal(id,'wave-bashful');
    assert.equal(maid.segment(id,0,wave).score,maid.take(id));
    assert.equal(maid.segment(id,0,{...wave,performance:{rightHand:'招手',gaze:'注视'}}),undefined);
    const plan=active.find(i=>i.id==='scene-P12').play.beats.map(b=>({...b,motion:'none'}));
    plan[1]={...plan[1],performance:{hands:'轻轻贴脸',side:'左'}};
    assert.equal(maid.sequence(plan),'scene-P12');
    assert.equal(maid.segment('scene-P12',1,plan[1]).score,maid.take('scene-P12'));
    plan[1].performance.gaze='抬眼';
    assert.equal(maid.sequence(plan),undefined);
    assert.equal(maid.segment('scene-P12',1,plan[1]),undefined);
});
