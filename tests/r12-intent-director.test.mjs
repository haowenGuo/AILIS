import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import spoken from '../electron/ailis-spoken-reply.cjs';
import {intentFaces, validPerformance} from '../electron/r12-performance.mjs';
import {takes} from '../src/character/r12-intent-poses.js';
import {IntentDirector} from '../src/character/r12-intent-director.js';
import {composePerformance,directedPeak} from '../src/character/r12-performance-composer.js';
import {playSpokenBeats} from '../src/spoken-performance.js';

const clips=new Map(['LivingIdle','Listen'].map(id=>{
    const {Curves,Meta}=JSON.parse(readFileSync(new URL('../Resources/AilisR12/'+id+'.motion3.json',import.meta.url)));
    return [id==='Listen'?id:'Idle',{duration:Meta.Duration,curves:Curves.map(({Id,Segments})=>({
        Id,samples:Float32Array.from(Segments.filter((_,i)=>i%3===1))
    }))}];
}));
const example={text:'太棒了。',emotion:'happy',intensity:.8,motion:'none',intent:'兴奋庆祝'};
const read=async(beat,rejections=[])=>spoken.prepareSpokenReply({
    text:beat.text,persona:'fixture',painted:true,callModel:async()=>({ok:true,content:JSON.stringify({beats:[beat]})}),
    trace:(stage,info)=>{if(stage==='performance_rejected')rejections.push(info.reason)}
});

test('intent contract: ordinary lines stay still and explicit choices are never sampled',async()=>{
    const director=new IntentDirector(()=>assert.fail('must not sample'));
    const {intent,...plain}=example;
    const {motion,...optional}=example;
    assert.deepEqual((await read(optional)).beats,[example]);
    for(const beat of [plain,{...plain,performance:{hands:'比心'}},{...plain,motion:'Agree'}]){
        assert.equal(director.resolve(beat),beat);
        assert.deepEqual((await read(beat)).beats,[beat]);
    }
    for(const direct of [{motion:'FormalBow'},{performance:{leftHand:'招手'}}]){
        const reasons=[];
        assert.deepEqual((await read({...example,...direct},reasons)).beats,[{...plain,...direct}]);
        assert.deepEqual(reasons,['intent_conflict']);
    }
    for(const bad of ['constructor','__proto__',null,['害羞回避'],'not an intent']){
        const reasons=[];
        assert.deepEqual((await read({...example,intent:bad},reasons)).beats,[plain]);
        assert.deepEqual(reasons,['invalid_intent']);
    }
    assert.deepEqual((await read({...example,performance:{hands:'invalid'}})).beats,[plain]);
});

test('32 intents, 159 different registered poses; real gesture peaks use the playback clock',()=>{
    assert.deepEqual(Object.keys(takes),Object.keys(intentFaces));
    assert.equal(Object.keys(takes).length,32);
    const unique=new Set();
    for(const [intent,items] of Object.entries(takes)){
        assert.ok(spoken.REWRITE_INSTRUCTION.includes(intent));
        assert.equal(items.length,intent==='委婉拒绝'?4:5);
        const emotion=intentFaces[intent];
        assert.ok(spoken.SPOKEN_EMOTIONS.has(emotion));
        for(const [name,p] of items){
            assert.ok(validPerformance(p,{painted:true,emotion}),name);
            const key=JSON.stringify(Object.entries(p).sort());
            assert.ok(!unique.has(key),intent+' '+name);
            unique.add(key);
            const score=composePerformance(clips,p,.8,true,emotion);
            assert.equal(score.peak,directedPeak(p));
            for(const {samples} of score.curves)assert.ok(samples.every(Number.isFinite));
        }
    }
    assert.equal(unique.size,159);
});

test('apron detail is scoped to a directed take; direct gestures retain priority',()=>{
    const beat={...example,emotion:'shy',intent:'故作镇定'};
    const director=new IntentDirector(()=>.9999);
    const pick=director.resolve(beat,{joined:true});
    assert.equal(pick.armDetail,'apron');
    const pose=composePerformance(clips,pick.performance,.8,true,'shy',undefined,undefined,pick.armDetail);
    assert.equal(pose.acting.L,'apron');
    assert.ok(pose.curves.find(c=>c.Id==='ParamTouchInkL').samples.includes(16));
    assert.equal(director.resolve(beat,{joined:false}).armDetail,undefined);
    const direct={...beat,performance:{hands:'比心'}};
    assert.equal(director.resolve(direct,{joined:true}),direct);
    assert.equal(composePerformance(clips,direct.performance,.8,true,'shy',undefined,undefined,'apron').acting.pair,'比心');
});

test('short clips, legacy models and mismatched faces cannot select an incompatible gesture',()=>{
    const beat={...example,emotion:'shy',intent:'害羞回避'};
    const director=new IntentDirector(()=>.6);
    const short=director.resolve(beat,{duration:.3,hasNext:true,joined:true});
    assert.ok(!short.performance.hands&&!short.performance.leftHand&&!short.performance.rightHand);
    for(const joined of [false,true])for(const emotion of ['shy','happy']){
        const seen=new Set();
        for(let i=0;i<100;i++){
            const d=new IntentDirector(()=>i/100);
            const v=d.resolve({...beat,emotion},{joined});
            seen.add(v.variant);
            assert.ok(validPerformance(v.performance,{painted:joined,emotion}));
        }
        assert.equal(seen.size,joined&&emotion==='shy'?5:4);
    }
});

test('100 sequential onsets sample within intent, keep no words and remember only played cues',async()=>{
    let seed=42;
    const director=new IntentDirector(()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32));
    const choices=new Set();
    const sent=[];
    let last;
    const run=(beat,interrupted=false)=>playSpokenBeats({
        beats:[beat],joined:true,director,isCurrent:()=>true,
        synthesize:text=>{sent.push(text);return {duration:4}},
        play:async(a,t,start)=>{if(!interrupted){start();start()}},
        onBeat:b=>{
            assert.ok(takes[b.intent].some(([name])=>name===b.variant));
            assert.notEqual(b.variant,last);
            last=b.variant;
            choices.add(last);
        }
    });
    await assert.rejects(run(example,true));
    assert.equal(director.history.length,0);
    for(let i=0;i<100;i++)await run(example);
    assert.equal(choices.size,5);
    assert.equal(director.history.length,8);
    assert.ok(sent.every(t=>t===example.text));
    assert.ok(!JSON.stringify(director.history).includes(example.text));
    director.reset();
    assert.equal(director.history.length,0);
});

test('history penalizes same hands and head across intents; intensity shifts the distribution',()=>{
    const d=new IntentDirector();
    const pick=(intensity,pose)=>{
        d.reset();
        if(pose)d.remember({motion:'none',performance:pose});
        const counts=[0,0,0,0,0];
        for(let i=0;i<200;i++){
            d.random=()=>i/200;
            const b=d.resolve({...example,intensity});
            counts[takes[b.intent].findIndex(([n])=>n===b.variant)]++;
        }
        return counts;
    };
    const mild=pick(.1),strong=pick(.95);
    assert.ok(mild[0]>strong[0]&&strong[4]>mild[4]);
    assert.ok(pick(.95,{hands:'举拳欢呼'})[3]<strong[3]);
    assert.ok(pick(.95,{head:'微抬'})[3]<strong[3]);
});

test('interleaved conversations use all eligible takes before repeating, without storing dialogue',()=>{
    const d=new IntentDirector(()=>0);
    for(let round=0;round<Math.max(...Object.values(takes).map(t=>t.length));round++){
        for(const [intent,emotion] of Object.entries(intentFaces)){
            if(round>=takes[intent].length)continue;
            const beat={...example,intent,emotion};
            const pick=d.resolve(beat,{duration:5,joined:true});
            assert.equal(d.resolve(beat,{duration:5,joined:true}).variant,pick.variant);
            assert.ok(!d.recentTakes.get(intent)?.includes(pick.variant),intent);
            d.remember(pick);
        }
    }
    assert.equal(d.recentTakes.size,32);
    for(const [intent,played] of d.recentTakes){
        assert.deepEqual(new Set(played),new Set(takes[intent].map(([name])=>name)));
    }
    d.reset();
    assert.equal(d.recentTakes.size,0);
    assert.equal(d.resolve(example,{joined:true}).variant,takes[example.intent][0][0]);
});

test('frequency biases the next draw; only actual, compatible director cues count',()=>{
    const d=new IntentDirector(), items=takes[example.intent];
    const record=i=>d.remember({...example,variant:items[i][0],performance:items[i][1]});
    d.remember({...example,intent:undefined,performance:{leftHand:'摊掌'}});
    assert.equal(d.recentTakes.size,0);
    const count=indices=>{
        d.reset();
        indices.forEach(record);
        // Keep global hand/head continuity identical in the two experiments.
        for(let i=0;i<10;i++)d.remember({motion:'Agree'});
        let hits=0;
        for(let i=0;i<200;i++){
            d.random=()=>i/200;
            if(d.resolve(example,{joined:true}).variant===items[0][0])hits++;
        }
        return hits;
    };
    assert.ok(count([0,1,2,3,4])>count([0,1,0,2,0,3,4]));
    for(let i=0;i<20;i++)record(0);
    assert.equal(d.recentTakes.get(example.intent).length,10);
    const brief=d.resolve(example,{joined:true,hasNext:true,duration:.1});
    assert.equal(brief.variant,items[0][0]);
    assert.notEqual(d.resolve(example,{joined:true,exclude:items[1][0]}).variant,items[1][0]);
});
