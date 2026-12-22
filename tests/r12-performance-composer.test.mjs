import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {vocabulary,validPerformance} from '../electron/r12-performance.mjs';
import spoken from '../electron/ailis-spoken-reply.cjs';
import {composePerformance} from '../src/character/r12-performance-composer.js';
import {releaseBoard} from '../src/character/r12-touch-boards.js';
import {playSpokenBeats} from '../src/spoken-performance.js';

const read=id=>JSON.parse(readFileSync(new URL('../Resources/AilisR12/'+id+'.motion3.json',import.meta.url)));
const clips=new Map(['LivingIdle','Listen'].map(id=>{
    const {Curves,Meta}=read(id);
    return [id==='Listen'?id:'Idle',{duration:Meta.Duration,curves:Curves.map(({Id,Segments})=>({
        Id,samples:Float32Array.from(Segments.filter((_,i)=>i%3===1))
    }))}];
}));
const make=(performance,motion='none')=>({text:'谢谢你。',emotion:'shy',motion,intensity:.8,performance});
const rewrite=(beats,trace)=>spoken.prepareSpokenReply({text:'谢谢你。',persona:'AILIS',trace,
    callModel:async()=>({ok:true,content:JSON.stringify({beats})})});

test('the same words can carry independently authored performances without a speech rewrite',async()=>{
    const plans=[{leftHand:'摊掌',rightHand:'招手',gaze:'偷看'},{hands:'抱臂',style:'傲娇'},{head:'点头'}];
    for(const p of plans){
        const b=make(p),result=await rewrite([b]);
        assert.equal(result.text,b.text);
        assert.deepEqual(result.beats,[b]);
    }
    for(const [key,values] of Object.entries(vocabulary)){
        assert.ok(spoken.REWRITE_INSTRUCTION.includes(key));
        for(const value of values)assert.ok(spoken.REWRITE_INSTRUCTION.includes(value));
    }
});

test('style describes manner and size describes travel, with no cross-field inference',async()=>{
    assert.deepEqual(vocabulary.size,['小幅','中幅','大幅']);
    assert.match(spoken.REWRITE_INSTRUCTION,/style 是表演气质/);
    assert.match(spoken.REWRITE_INSTRUCTION,/size 是头身动作幅度/);
    const pose={hands:'举拳欢呼',rhythm:'弹一下'};
    const plans=[pose,{...pose,style:'俏皮'}, {...pose,size:'大幅',style:'俏皮'}];
    const beats=plans.map(p=>({...make(p),emotion:'happy'}));
    assert.deepEqual((await rewrite(beats)).beats,beats);
    for(const field of [{style:'活泼'},{style:'自然'},{style:'大幅'},{size:'俏皮'},{size:'活泼'},{size:['大幅']}]){
        const p={...pose,...field};
        assert.equal(validPerformance(p),false);
        const result=await rewrite([make(p)]);
        assert.equal(result.beats[0].performance,undefined);
        assert.equal(result.beats[0].text,'谢谢你。');
    }
    assert.equal(validPerformance({size:'大幅'}),false);
    assert.equal(validPerformance({hands:'轻轻贴脸',size:'小幅'},{painted:true,emotion:'shy'}),false);
});

test('new amplitude labels preserve archived motion curves, contact and default amplitude',()=>{
    const peak=[];
    for(const [size,legacy] of [['小幅','克制'],['中幅','自然'],['大幅','活泼']]){
        const pose={hands:'比心',head:'微抬'};
        const current=composePerformance(clips,{...pose,size},.5,true);
        const saved=Object.freeze({...pose,size:legacy});
        assert.ok(current?.contact);
        assert.deepEqual(composePerformance(clips,saved,.5,true),current);
        if(size==='中幅')assert.deepEqual(composePerformance(clips,pose,.5,true),current);
        peak.push(Math.max(...current.curves.find(c=>c.Id==='ParamAilisAngleY').samples));
    }
    assert.ok(peak[0]<peak[1] && peak[1]<peak[2]);
});

test('native cheek beats are opt-in from the spoken prompt through onset and composition',async()=>{
    const p={hands:'轻轻贴脸'},b=make(p);
    const plain=await rewrite([b]);
    assert.equal(plain.beats[0].performance,undefined);
    assert.equal(composePerformance(clips,p,.8),null);
    assert.ok(!spoken.REWRITE_INSTRUCTION.includes(p.hands));
    const plan=await spoken.prepareSpokenReply({text:b.text,persona:'AILIS',painted:true,callModel:async({messages})=>{
        assert.ok(messages[0].content.includes(p.hands));
        return {ok:true,content:JSON.stringify({beats:[b]})};
    }});
    const events=[];
    await playSpokenBeats({beats:plan.beats,isCurrent:()=>true,synthesize:async text=>{
        assert.equal(text,b.text);
        return {};
    },play:async(_,text,onset)=>{assert.equal(text,b.text);events.push('audio');onset()},
    onBeat:beat=>{
        const score=composePerformance(clips,beat.performance,beat.intensity,true,beat.emotion);
        assert.ok(!score.painted && score.curves.some(c=>c.Id==='ParamTouchInkL' && c.samples.some(Boolean)));
        events.push(beat.performance.hands);
    }});
    assert.deepEqual(events,['audio',p.hands]);
    for(const extra of [{leftHand:'招手'},{eyes:'未知'},{ending:'回望'},{tempo:'unknown'}]){
        assert.equal(composePerformance(clips,{...p,...extra},.8,true,'shy'),null);
    }
    assert.equal(composePerformance(clips,p,.8,true,'angry'),null);
    const right=composePerformance(clips,{...p,eyes:'睁大',gaze:'偷看',legs:'并膝',side:'右'},.8,true,'shy');
    assert.ok(right.curves.some(c=>c.Id==='ParamTouchInkR' && c.samples.some(Boolean)));
});

test('the joined rig keeps face, speech and legs intact and uses one drawing per wrist',()=>{
    const plans=[...vocabulary.hands.map(hands=>({hands})),
        ...vocabulary.leftHand.map(leftHand=>({leftHand})),...vocabulary.rightHand.map(rightHand=>({rightHand}))];
    for(const pose of plans){
        const p={...pose,eyes:'单眼眨',legs:'抬脚',style:'俏皮',rhythm:'扭动',head:'歪头'};
        const legacy=composePerformance(clips,p,.8);
        const score=composePerformance(clips,p,.8,true);
        assert.equal(legacy.seconds,score.seconds);
        const tracks=new Map(score.curves.map(c=>[c.Id,c.samples]));
        for(const {Id,samples} of legacy.curves){
            if(!/^Param(Arc|Touch|GatherHands|ArmFront|Fold|Curl)/.test(Id))
                assert.deepEqual(tracks.get(Id),samples,Id);
        }
        for(const side of ['L','R']){
            if(p.hands==='抱臂'||(!p.hands && !p[side==='L'?'leftHand':'rightHand']))continue;
            const ink=tracks.get('ParamTouchInk'+side),joined=tracks.get('ParamTouchJoined'+side);
            assert.ok(ink?.some(Boolean),JSON.stringify(p));
            assert.equal(ink.at(-1),0);
            for(const [i,value] of ink.entries()){
                assert.ok(Number.isInteger(value) && value>=0 && value<=16);
                assert.equal(joined[i],Number(value!==0));
                const pinch=tracks.get('ParamTouchPinch'+side)?.[i]??0;
                const heart=tracks.get('ParamTouchHeart'+side)?.[i]??0;
                assert.equal(tracks.get('ParamTouchHide'+side)[i],joined[i]+pinch+heart);
                if(value)assert.equal(pinch+heart,0);
            }
        }
    }
});

test('the joined heart has no second shoulder kick; the nested palm hold survives retiming',()=>{
    const heart=composePerformance(clips,{hands:'比心'},.8,true);
    for(const side of ['L','R']){
        const shrug=heart.curves.find(c=>c.Id==='ParamTouchShrug'+side).samples;
        assert.ok(Math.max(...shrug)<.28);
    }
    for(const tempo of vocabulary.tempo){
        const nest=composePerformance(clips,{hands:'交叠裙前',tempo},.8,true);
        const [a,b]=nest.palmHold;
        assert.ok(b-a>=12);
        for(const [s,ink] of [['L',16],['R',11]])
            assert.ok(nest.curves.find(c=>c.Id==='ParamTouchInk'+s).samples.slice(a,b+1).every(v=>v===ink));
    }
});

test('the native cheek pose preserves the palm order across tempo and holds',()=>{
    for(const tempo of vocabulary.tempo){
        for(const ending of ['自然收回','多停一拍']){
            const score=composePerformance(clips,{hands:'轻轻贴脸',tempo,ending},.8,true,'shy');
            const art=score.curves.find(c=>c.Id==='ParamTouchInkL').samples;
            assert.deepEqual([...art].filter((v,i)=>v!==art[i-1]),[0,9,1,10,3,4,3,10,1,9,0]);
        }
    }
});

test('bad optional acting data does not suppress valid speech or dispatch raw model fields',async()=>{
    for(const p of [null,[],{},false,'捂脸',{leftHand:'招手',hands:'抱臂'},
        {gaze:'抬眼',goal:'other'}, {gaze:'123'}, {side:'左'},{style:['矜持']},
        {ParamWristL:15},JSON.parse('{"__proto__":"偷看"}')]){
        const events=[];
        const result=await rewrite([make(p)],type=>events.push(type));
        assert.equal(result.text,'谢谢你。');
        assert.equal(result.beats[0].performance,undefined);
        assert.ok(events.includes('performance_rejected'));
        assert.equal(composePerformance(clips,p),null);
    }
    const legacy=(await rewrite([make({gaze:'偷看'},'Welcome')])).beats[0];
    assert.equal(legacy.motion,'Welcome');
    assert.equal(legacy.performance,undefined);
});

test('audio onset owns the cue; muting keeps only the face, with no motion on either view',async()=>{
    const js=readFileSync(new URL('../src/chat-tts-system.js',import.meta.url),'utf8');
    const method=js.slice(js.indexOf('    async deliverSpokenPlan('),js.indexOf('    async playPreferredSpeech('));
    const deliver=new Function('playSpokenBeats','t','window','AVATAR_SPEECH_EVENT_NAME',
        'return ({'+method+'}).deliverSpokenPlan')(playSpokenBeats,s=>s,{dispatchEvent(){}},'test');
    const b=make({hands:'比心'}),events=[];
    for(const muted of [true,false]){
        const stub={speechProvider:{isSpeechDisabled:muted,synthesizeSpokenBeat:async text=>{
            assert.equal(text,b.text);
            return {play({onPlaybackStart}){events.push('start');onPlaybackStart();}};
        }},playFallbackSpeech:(_,__,payload)=>events.push(payload.surface.performance||'silent'),
        executeAvatarCue:payload=>events.push(payload.surface.performance),
        finishSpokenPlan(){},startAvatarSpeech(){},showSystemNotice(){assert.fail('speech failed')}};
        await deliver.call(stub,[b],{speech_text:b.text},{dataset:{}},()=>true);
    }
    assert.deepEqual(events,['silent','start',b.performance]);
});

test('all hand pairings compile on demand and leave the base clips unchanged',()=>{
    const saved=structuredClone(clips);
    const combos=vocabulary.hands.map(hands=>({hands}));
    for(const leftHand of vocabulary.leftHand)for(const rightHand of vocabulary.rightHand)combos.push({leftHand,rightHand});
    const durations=[];
    for(const [i,pair] of combos.entries()){
        const request={...pair};
        for(const [field,choices] of Object.entries(vocabulary)){
            if(!['leftHand','rightHand','hands'].includes(field))request[field]=choices[i%choices.length];
        }
        assert.ok(validPerformance(request));
        const start=performance.now();
        const score=composePerformance(clips,request,.9);
        durations.push(performance.now()-start);
        const n=Math.round(score.seconds*60)+1;
        for(const {Id,samples} of score.curves){
            assert.equal(samples.length,n);
            assert.ok(samples.every(Number.isFinite),Id);
            if(/^ParamTouch(Hide|Heart|Drape|Fist|Open|Point|Offer|Pinch)[LR]$/.test(Id))
                assert.ok(samples.every(x=>x===0||x===1),Id);
        }
        for(const t of [.39,score.peak,score.seconds-.36]){
            const exit=releaseBoard(score,score.curves,t,0),pose={};
            assert.ok(exit);
            for(let j=0;j<32;j++)exit(j/60,pose,(id,v)=>assert.ok(Number.isFinite(v)&&!id.includes('Mouth'),id));
            assert.ok(Object.values(pose).every(v=>v===0));
        }
    }
    assert.deepEqual(clips,saved);
    durations.sort((a,b)=>a-b);
    console.log(combos.length+' semantic plans P50/P95 ms',durations[37].toFixed(2),durations[71].toFixed(2));
});

test('only linked voiced spans provide arm timing; the model beats stay unchanged', async()=>{
    const beats=[make({hands:'理领结'}),make({hands:'张开双臂'}),make({hands:'比心'})];
    const saved=structuredClone(beats);
    for(const joined of [true,false]){
        const observed=[],lengths=[2.4,NaN,3.3];
        await playSpokenBeats({joined,beats,isCurrent:()=>true,synthesize:()=>({}),
            play:async(a,t,start)=>start(lengths.shift()),
            onBeat:(_,i,span)=>observed.push(span)});
        assert.deepEqual(observed,[joined?2.4:undefined,undefined,undefined]);
    }
    assert.deepEqual(beats,saved);
});

test('voiced handovers keep wrists raised, use a single silhouette and cancel to neutral',()=>{
    const join=(p,d)=>composePerformance(clips,p,.7,true,'happy',d);
    for(const [a,b,span] of [
        [{hands:'理领结'},{hands:'张开双臂'},2.42],
        [{rightHand:'招手'},{hands:'比心'},2.1],
        [{hands:'比心'},{hands:'捂脸'},1.86],
        [{hands:'比心'},{rightHand:'招手'},2.57],
        [{leftHand:'竖指'},{leftHand:'摊掌'},2.2],
    ]){
        const prev=join(a,span),next=join(b,undefined);
        assert.ok(prev.peak<span && prev.seconds>span);
        for(const cancel of [false,true]){
            const exit=releaseBoard(prev,prev.curves,span,0,next);
            const pose={};
            assert.ok(exit?.leadTime,JSON.stringify(a));
            for(let i=0;i<=45;i++){
                const current=cancel&&i>=11 ? null:next;
                const active=exit(i/60,pose,(id,value)=>{
                    assert.ok(Number.isFinite(value),id);
                    assert.ok(!id.includes('Mouth'));
                },current);
                for(const s of ['L','R']){
                    const n=key=>pose['ParamTouch'+key+s]??0;
                    assert.equal(n('Hide'),n('Joined')+n('Heart'));
                    assert.ok(n('Hide')===0||n('Hide')===1);
                    assert.ok(Number.isInteger(n('Ink')));
                    assert.equal(n('Joined'),Number(n('Ink')!==0));
                    for(const arm of ['U','F','H']){
                        const c=pose['ParamArc'+arm+'C'+s]??0;
                        const sin=pose['ParamArc'+arm+'S'+s]??0;
                        assert.ok(Math.abs(Math.hypot(1+2*c,sin)-1)<.01);
                    }
                }
                if(i===14&&!cancel){
                    assert.ok(pose.ParamTouchInkL || pose.ParamTouchInkR);
                    assert.ok(Math.min(pose.ParamArcFCL??0,pose.ParamArcFCR??0)<-.04);
                }
                if(!active){
                    if(cancel)assert.ok(Object.values(pose).every(v=>v===0));
                    else {
                        const at=Math.round(exit.leadTime(i/60,next)*60);
                        for(const {Id,samples} of next.curves)if(Id in pose)assert.equal(pose[Id],samples[at],Id);
                    }
                    break;
                }
                assert.ok(i<45);
            }
        }
    }
});

test('the middle of a spoken sequence keeps its clock, wrist clearance and fingertip release',()=>{
    const wave={rightHand:'招手'},heart={hands:'比心'};
    const first=composePerformance(clips,wave,.6,true,'happy',2.12);
    const middle=composePerformance(clips,heart,.6,true,'love',1.86);
    const last=composePerformance(clips,wave,.6,true,'happy');
    const into=releaseBoard(first,first.curves,2.12,0,middle);
    const out=releaseBoard(middle,middle.curves,1.86,0,last);
    assert.ok(middle.contact[0]<=1.86*60 && middle.contact[1]>=1.86*60);
    const pose={};
    for(const exit of [into,out]){
        const next=exit===into?middle:last;
        for(let i=1;i<=30;i++){
            if(exit===into)assert.equal(exit.leadTime(i/60,next),i/60);
            exit(i/60,pose,()=>{},next);
            assert.equal(pose.ParamArmFrontL,1);
            if(i===16){
                assert.equal(pose.ParamTouchHeartL,0);
                assert.equal(pose.ParamTouchJoinedL,1);
                assert.equal(pose.ParamTouchInkL,1);
            }
        }
    }
});

test('hand acting keeps a resting hand, an earlier cheek and a separate farewell route',()=>{
    const makeScore=(p,prior)=>composePerformance(clips,p,.6,true,'happy',undefined,prior?.acting);
    const at=(s,k,u)=>s.curves.find(c=>c.Id==='Param'+k).samples[Math.round(s.seconds*60*u)];
    const wave={rightHand:'招手'};
    const first=makeScore(wave),heart=makeScore({hands:'比心'},first);
    const goodbye=makeScore(wave,heart);
    assert.equal(at(first,'TouchInkL',.54),9);
    assert.equal(at(goodbye,'TouchInkL',.54),9);
    assert.ok(at(first,'ArcFCL',.54)>-.5);
    assert.ok(at(goodbye,'ArcFCL',.54)<-.92);
    const both=makeScore({leftHand:'托腮',rightHand:'招手'});
    assert.equal(at(both,'TouchInkL',.42),4);
    assert.notEqual(at(both,'TouchInkR',.42),5);
    assert.equal(at(both,'TouchInkR',.53),5);
    for(const side of ['左','右']){
        const cover=makeScore({hands:'捂脸',side},heart);
        const early=side==='左'?'L':'R';
        assert.equal(at(cover,'TouchInk'+early,.35),9);
        assert.ok(at(cover,'Eye'+early+'Open',.66)>.94);
        assert.ok(at(cover,early==='L'?'EyeROpen':'EyeLOpen',.66)<.1);
    }
});

test('new wrist paths keep contact, head choices and all ink switches valid on both sides',()=>{
    const score=(p,prior,d)=>composePerformance(clips,p,.6,true,'happy',d,prior?.acting);
    for(const v of ['leftHand','rightHand']){
        const wave=score({[v]:'招手'},null,2.12);
        const heart=score({hands:'比心'},wave,1.86);
        const next=score({hands:'捂脸'},heart);
        const welcome=score({hands:'张开双臂'},score({hands:'理领结'}));
        for(const s of [wave,heart,next,welcome,score({[v]:'招手'},heart)]){
            const values=id=>s.curves.find(c=>c.Id==='ParamTouch'+id)?.samples;
            for(const side of ['L','R']){
                const ink=values('Ink'+side);
                for(const [i,k] of ink.entries()){
                    assert.ok(Number.isInteger(k) && k>=0 && k<=16);
                    assert.equal(values('Hide'+side)[i],Number(!!k)+(values('Heart'+side)?.[i]??0));
                    assert.ok(Math.abs(values('Carpal'+side)[i])<.72);
                }
            }
        }
        const turn=score({[v]:'托腮',head:'微抬',gaze:'低垂',eyes:'眯眼'});
        for(const {Id,samples} of turn.curves)if(Id==='ParamAilisAngleZ')assert.ok(samples.every(x=>!x));
    }
});

test('independent hands stage their palm turns, with a steady pointing arm',()=>{
    const both=composePerformance(clips,{leftHand:'摊掌',rightHand:'举拳',style:'俏皮',tempo:'轻快'});
    const series=(score,id)=>score.curves.find(c=>c.Id==='Param'+id).samples;
    const first=id=>series(both,id).findIndex(Boolean);
    assert.ok(first('TouchFistR')-first('TouchOfferL')>=6);
    const single=composePerformance(clips,{rightHand:'竖指'});
    const reach=['ArcFCR','ArcFSR','ArcFKR','ArcFTR'].map(id=>series(single,id));
    const lengths=[];
    for(let i=Math.round(single.seconds*60*.38);i<single.seconds*60*.62;i++){
        const [c,s,k,t]=reach.map(channel=>channel[i]);
        lengths.push(Math.hypot(1+2*c+k,s+t));
    }
    assert.ok(Math.max(...lengths)-Math.min(...lengths)<.06);
});

test('a continuing elbow can join the next phrase without collapsing a palm or drawing both',()=>{
    const scores=vocabulary.leftHand.map(leftHand=>composePerformance(clips,{leftHand}));
    scores.push(composePerformance(clips,{hands:'捧脸'}));
    const heart=composePerformance(clips,{hands:'比心'});
    for(const a of scores)for(const b of [...scores,heart]){
        const exit=releaseBoard(a,a.curves,a.peak,0,b);
        assert.ok(exit.leadTime);
        assert.equal(exit.leadTime(.4,null),0);
        const pose={};
        for(let i=0;i<=30;i++){
            const t=i/60,frame=Math.floor(exit.leadTime(t,b)*60);
            for(const {Id,samples} of b.curves)pose[Id]=samples[frame];
            assert.equal(pose.ParamTouchHideL,0);
            const active=exit(t,pose,()=>{},b);
            const palms=['Drape','Point','Fist','Open','Offer','Heart'].map(id=>pose['ParamTouch'+id+'L']||0);
            assert.ok(palms.every(v=>v===0||v===1));
            assert.equal(palms.reduce((n,v)=>n+v,0),pose.ParamTouchHideL);
            for(const segment of ['U','F','H']){
                const axis='ParamArc'+segment;
                const norm=Math.hypot(1+2*pose[axis+'CL'],pose[axis+'SL']);
                assert.ok(Math.abs(1-norm)<.015,segment+' '+norm);
            }
            if(!active){
                assert.ok(frame>0);
                assert.equal(pose.ParamTouchHideR||0,0);
                break;
            }
        }
    }
    // Release a linked gesture as a unit, without a second arm clock.
    assert.equal(releaseBoard(heart,heart.curves,heart.peak,0,scores[0]).leadTime,undefined);
});

test('the same palm contact can have different gaze, posture and timing',()=>{
    const a=composePerformance(clips,{hands:'比心',gaze:'偷看',style:'矜持',head:'低头'});
    const b=composePerformance(clips,{hands:'比心',gaze:'抬眼',style:'俏皮',head:'歪头',legs:'抬脚'});
    assert.notEqual(a.seconds,b.seconds);
    const series=(o,id)=>o.curves.find(c=>c.Id==='Param'+id)?.samples;
    assert.ok(Math.min(...series(a,'EyeBallY'))<-.3 && Math.min(...series(b,'EyeBallY'))===0);
    assert.ok(Math.min(...series(a,'AilisAngleY'))<-6);
    assert.ok(Math.max(...series(b,'AilisAngleZ'))>4);
    assert.ok(!series(a,'TouchLift')&&Math.max(...series(b,'TouchLift'))>.45);
});
