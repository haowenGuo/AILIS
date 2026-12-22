import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as turn } from 'node:timers/promises';
import spoken from '../electron/ailis-spoken-reply.cjs';
import { playSpokenBeats, waveHeartTake } from '../src/spoken-performance.js';

const beats = [
    { text: '先介绍一个工具。', emotion: 'happy', motion: 'Present', intensity: .95 },
    { text: '再比较两个选择。', emotion: 'focused', motion: 'CompareSides', intensity: .25 }
];
const rewrite = plan => spoken.prepareSpokenReply({ text: '展示对照', persona: 'AILIS',
    callModel: async () => ({ ok: true, content: JSON.stringify(plan) }) });

test('wave → heart binds one matching visual take to the two onsets only',async()=>{
    const wave={text:'原话一',motion:'none',emotion:'happy',intensity:.8,performance:{rightHand:'招手'}};
    const heart={text:'原话二',motion:'none',emotion:'love',intensity:.8,performance:{hands:'比心'}};
    for(const [emotion,take] of [['happy','playful'],['shy','bashful'],['comforting','tender']]){
        const plan=[{...wave,emotion},heart,beats[0]],original=structuredClone(plan);
        const seen=[],spokenText=[];
        await playSpokenBeats({beats:plan,joined:true,isCurrent:()=>true,
            synthesize:async text=>{spokenText.push(text);return {duration:2.125};},
            play:async(_,__,start)=>start(),onBeat:(beat,index,span,visual)=>seen.push([index,visual])});
        assert.deepEqual(seen,[[0,take],[1,take],[2,undefined]]);
        assert.deepEqual(spokenText,original.map(b=>b.text));
        assert.deepEqual(plan,original);
    }
    for(const performance of [{leftHand:'招手'},{...wave.performance,leftHand:'托腮'},{hands:'比心'}])
        assert.equal(waveHeartTake({...wave,performance},heart),undefined);
    assert.equal(waveHeartTake(heart,wave),undefined);
    assert.equal(waveHeartTake(wave,{intent:'表达亲近',motion:'none'}),undefined);
    assert.equal(waveHeartTake(wave,{...heart,performance:{...heart.performance,eyes:'闭眼'}}),'original');
    assert.equal(waveHeartTake({...wave,emotion:'sad'},heart),'original');
});

test('all spoken motions and expressions are the actual built-in resources, not lifecycle states', () => {
    const { FileReferences: r } = JSON.parse(readFileSync(new URL('../Resources/AilisR12/Ailis.model3.json', import.meta.url)));
    assert.deepEqual(Object.keys(spoken.R12_SPOKEN_MOTIONS).sort(), ['none', ...Object.keys(r.Motions)
        .filter(id => !['Idle', 'Listen', 'Speak'].includes(id))].sort());
    assert.deepEqual([...spoken.SPOKEN_EMOTIONS].sort(), ['neutral','relaxed', ...r.Expressions.map(e => e.Name)].sort());
});
test('the model owns the exact words, motion, face and strength of each span', async () => {
    const plan = { beats: [{ ...beats[0], text: 'One tool. ' }, { ...beats[1], text: 'Two options.' }] };
    const output = await rewrite(plan);
    assert.equal(output.text, 'One tool. Two options.');
    assert.deepEqual(output.beats, plan.beats);
    for (const bad of [[], Array(4).fill(beats[0]), [{ ...beats[0], motion: 'Idle' }],
        [{ ...beats[0], emotion: 'imaginary' }], [{ ...beats[0], text:' ' }], [{ ...beats[0], intensity: 2 }]])
        await assert.rejects(rewrite({ beats: bad }));
});
test('prefetch neither plays nor cues the next beat; a duplicate audio start never repeats a cue', async () => {
    const logs = [], callbacks = [], commands = [];
    const done = playSpokenBeats({ beats, isCurrent:()=>true,
        synthesize: async text => (logs.push('prepare:'+text), text),
        play: (audio,text,start) => new Promise(end => {logs.push('load:'+text); callbacks.push({start,end});}),
        onBeat: (beat, i) => commands.push([i,beat.motion,beat.emotion,beat.intensity]) });
    await turn(); assert.deepEqual(commands, []); assert.equal(logs.length,2);
    callbacks[0].start(); callbacks[0].start(); await turn();
    assert.equal(logs.length,3); assert.equal(callbacks.length,1);
    callbacks[0].end(); await turn(); assert.equal(commands.length,1);
    callbacks[1].start(); callbacks[1].end(); await done;
    assert.deepEqual(commands,[[0,'Present','happy',.95],[1,'CompareSides','focused',.25]]);
});
test('interrupting during synthesis or between beats discards late audio and actions', async () => {
    for (const cutoff of [0,1]) {
        let current=true, resolveAudio, started=0, produced=0;
        const done=playSpokenBeats({beats,isCurrent:()=>current,
            synthesize:()=> (++produced===cutoff+1 ? new Promise(r=>{resolveAudio=r;}) : 'audio'),
            play:async (_,__,start)=>start(), onBeat:()=>started++ });
        await turn(); current=false; resolveAudio('late'); await done;
        assert.equal(started,cutoff);
    }
});
test('a failed audio segment does not perform its gesture or advance to a later one', async () => {
    const played=[];
    await assert.rejects(playSpokenBeats({beats:[...beats,beats[0]],isCurrent:()=>true,
        synthesize: async text=>{if(text===beats[1].text)throw Error('silent');return text;},
        play:async (_,__,start)=>start(),onBeat:b=>played.push(b.motion)}),/silent/);
    assert.deepEqual(played,['Present']);
});
test('mute shows only the first face, and a failed first synthesis shows no planned face or gesture', async () => {
    const src=readFileSync(new URL('../src/chat-tts-system.js',import.meta.url),'utf8');
    const method=src.slice(src.indexOf('    async deliverSpokenPlan('),src.indexOf('    async playPreferredSpeech('));
    const deliver=new Function('playSpokenBeats','t',`return ({${method}}).deliverSpokenPlan`)(playSpokenBeats,s=>s);
    for (const muted of [true,false]) {
        let calls=0, notices=0;const silent=[];
        await deliver.call({speechProvider:{isSpeechDisabled:muted,synthesizeSpokenBeat:async()=>{calls++;throw Error();}},
            showSystemNotice:()=>notices++,playFallbackSpeech:(text,element,payload,options)=>silent.push([payload.surface,options]),
            executeAvatarCue:()=>assert.fail('unheard gesture')},beats,{speech_text:'完整原文'},{dataset:{}},()=>true);
        assert.equal(calls,muted?0:1); assert.equal(notices,muted?0:1);
        assert.equal(silent.length,1);assert.equal(silent[0][0].action,null);
        assert.equal(silent[0][0].emotion,muted?'happy':'neutral');
        assert.equal(silent[0][1].silentBubble,true);assert.equal(silent[0][1].animateMouth,false);
    }
});
