import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {catalog} from '../src/character/r12-catalog.js';
import {createMaidScores} from '../src/character/r12-maid.js';
import {releaseBoard} from '../src/character/r12-touch-boards.js';
import {MaidPerformance} from '../src/character/live2d-model-system.js';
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
const removed=new Set(['intent-委婉拒绝-退后半步','touch-shoes-doubleDip',
    ...['G4','tapRush','skate','heelFreeze','shuffle'].flatMap(key=>['L','R'].map(side=>'touch-shoes-'+key+'-'+side))]);

function player() {
    const rig=new MaidPerformance(clips);
    rig.joined=true;
    rig.maid=createMaidScores(clips,refs);
    const play=id=>rig.play('Listen','cue',null,null,rig.maid.take(id));
    const advance=(frames,check=()=>{},speaking=false)=>{
        for(let i=0;i<frames;i++){
            rig.step(rig.last+1000/30,(id,v)=>assert.ok(Number.isFinite(v),id),speaking);
            check(rig.pose);
        }
    };
    return {rig,play,advance};
}

test('a settled heart keeps both hands while the face, voice and living idle continue',()=>{
    const {rig,play,advance}=player();
    play('hands-比心');
    advance(165,undefined,true);
    assert.equal(rig.name,'Speak');
    const wrists=()=>['L','R'].map(side=>rig.gesture.arms[side].wrist.point);
    const original=wrists();
    const held=pose=>{
        assert.deepEqual(wrists(),original);
        assert.equal(pose.ParamTouchInkL,9);
        assert.equal(pose.ParamTouchInkR,9);
        assert.equal(pose.ParamFoldL,0);
        assert.equal(pose.ParamFoldR,0);
    };
    for(const id of ['hands-比心','face-shy','gaze-注视']){
        play(id);
        advance(24,held,true);
    }
    rig.play('Idle');
    let minEye=1, minBreath=1, maxBreath=0;
    advance(1520,pose=>{
        held(pose);
        minEye=Math.min(minEye,pose.ParamEyeLOpen);
        minBreath=Math.min(minBreath,pose.ParamBreath);
        maxBreath=Math.max(maxBreath,pose.ParamBreath);
    });
    assert.ok(minEye<.1 && maxBreath-minBreath>.8);
    rig.play('Idle','idle',null,null,null,{interrupted:true});
    advance(90);
    assert.equal(rig.gesture,null);
    assert.ok(!rig.pose.ParamTouchInkL && !rig.pose.ParamTouchInkR);
});

test('wave to heart carries the moving wrist, and a third cue can interrupt the bridge',()=>{
    const {rig,play,advance}=player();
    play('rightHand-招手');
    advance(56);
    const wave=rig.gesture.arms.R;
    assert.ok(wave.speed[0]>0);
    play('hands-比心');
    const cut=rig.gesture.arms.R;
    assert.deepEqual(cut.wrist.point,wave.wrist.point);
    assert.deepEqual(cut.speed,wave.speed);
    const raised=pose=>assert.equal(pose.ParamTouchInkR,9);
    advance(8,raised);
    play('rightHand-托腮');
    assert.deepEqual(rig.gesture.arms.R.wrist.point,cut.wrist.point);
    advance(175,raised);
    assert.ok(!rig.gesture.arms.L);
    assert.equal(rig.gesture.arms.R.wrist.from,'cup');
    assert.equal(rig.gesture.arms.R.settled,true);
});

test('shortened entries cannot replay the discarded tail or freeze a transient gesture',()=>{
    for(const id of ['rightHand-招手','clip-Yawn']){
        const {rig,play,advance}=player();
        play('hands-比心');
        advance(160);
        play(id);
        let lowered=false;
        advance(270,pose=>{
            if (!pose.ParamTouchInkR) lowered=true;
            if (lowered) assert.ok(!pose.ParamTouchInkR,'old stroke resurfaced: '+id);
        });
        assert.ok(lowered);
        assert.equal(rig.gesture,null);
    }
});

test('interrupting a painted heart gives both wrists time to return to rest',()=>{
    const score=createMaidScores(clips,refs).take('hands-比心');
    const exit=releaseBoard(score,score.curves,score.peak,0,null);
    const pose={};
    const check=(id,value)=>assert.ok(Number.isFinite(value),id);
    assert.ok(exit);
    assert.equal(exit(.5,pose,check),true);
    assert.ok(Object.values(pose).some(v=>v!==0));
    assert.equal(exit(.84,pose,check),false);
    assert.ok(Object.values(pose).every(v=>v===0));
});

test('desktop and review compile the same takes with stable catalogue IDs',()=>{
    const maid=createMaidScores(clips,refs);
    const baseline=file('tests/fixtures/r12-maid-baseline.ndjson').trim().split(/\r?\n/).map(s=>JSON.parse(s).slice(0,2));
    assert.deepEqual(active.map(m=>[m.number,m.id]),baseline.filter(([,id])=>!removed.has(id)));
    assert.equal(maid.size,420-removed.size);
    assert.equal(polishNumbers.size,243);
    for (const m of items) {
        const score=maid.take(m.id),n=Number(m.number);
        if(m.group==='旧版对照') { assert.equal(score,undefined); continue; }
        const play=illustratedIds.includes(n)?{board:n}:{studio:true,...m.play};
        if (polishNumbers.has(n)) play.refine=true;
        const expected=compileStudio(clips,{...m,play});
        assert.equal(score.illustrated.id,n);
        assert.equal(score.seconds,expected.seconds);
        assert.deepEqual(score.curves,expected.curves,m.id);
        const channels=new Map(score.curves.map(c=>[c.Id,c.samples]));
        const at=(key,i)=>channels.get('ParamTouch'+key)?.[i]??0;
        for(let i=0;i<=Math.round(score.seconds*60);i++){
            if(at('Hem',i)>.001)
                assert.ok(at('PinchL',i) && at('PinchR',i),m.id+' unattended skirt lift at '+i);
            if(at('Skip',i)>0)assert.ok(!at('Lift',i),m.id+' lost support at '+i);
            if(m.id==='legs-换重心'||m.id==='legs-并膝'||m.id==='legs-屈膝')
                assert.ok(!at('Step',i)&&!at('Lift',i)&&!at('Skip',i),m.id+' moved a foot');
        }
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

test('one-star takes are either removed or repaired in the actual desktop routes',()=>{
    const rows=file('tests/fixtures/r12-maid-baseline.ndjson').trim().split(/\r?\n/).map(s=>JSON.parse(s));
    const low=new Set(rows.filter(([,,rating])=>rating===1).map(([,id])=>id));
    const maid=createMaidScores(clips,refs);
    assert.equal(low.size,27);
    for(const id of low){
        const m=active.find(m=>m.id===id);
        if(removed.has(id)){
            assert.equal(m,undefined,id);
            continue;
        }
        const {zone,story,side}=m.play;
        if(story)assert.ok(tapCycles[zone].includes(story),id);
        const s=maid.take(id),tracks=new Map(s.curves.map(c=>[c.Id.slice(5),c.samples]));
        const n=Math.round(s.seconds*60);
        const peaks=(key,threshold)=>tracks.get(key).filter((v,i,a)=>v>threshold && a[i-1]<=threshold).length;
        if(zone==='dress'){
            assert.equal(peaks('TouchHem',.36),id.includes('frillShake')?3:1,id);
            if(id.endsWith('curtsy'))assert.equal(peaks('TouchDip',.7),1);
        }else if(zone==='shoes'){
            const forward=side==='R'?'TouchLift':'TouchSkip';
            const other=side==='R'?'TouchSkip':'TouchLift';
            assert.equal(peaks(forward,.055),story[0].accent==='toe'?2:1,id);
            assert.equal(peaks(other,.055),0,id);
            for(const key of ['TouchTravelL','TouchTravelR','TouchSkip','TouchLift']){
                const samples=tracks.get(key);
                assert.ok(samples[0]===0 && samples[n]===0,id);
                assert.ok(samples.every(v=>Math.abs(v)<=128));
            }
        }else{
            const paths=Object.values(s.illustrated.wrists);
            assert.ok(paths.length,id);
            for(const {points,shapes} of paths){
                if(id.includes('boop'))assert.ok(points.some(([,x,y,,locked],i)=>
                    locked===1 && shapes[i]==='point' && Math.abs(x)<26 && Math.abs(y)<5),id);
                else if(id.endsWith('C3'))assert.ok(shapes.includes('pinky'));
                else if(id.endsWith('C4'))assert.ok(!shapes.includes('paw') && !shapes.includes('fist'));
                else assert.ok(points.some(([,x],i)=>x<-230 && shapes[i]==='wave'),id);
            }
        }
    }
    for(const m of active.filter(m=>['dress','shoes'].includes(m.play.zone))){
        const published=tapCycles[m.play.zone].includes(m.play.story);
        assert.equal(m.detail.includes('不在桌宠轮播中'),!published,m.id);
    }
});

test('touch retakes keep the gesture readable on both sides of the actual R12 catalog',()=>{
    const maid=createMaidScores(clips,refs);
    const track=(s,name)=>s.curves.find(c=>c.Id==='Param'+name).samples;
    const at=(s,name,t)=>track(s,name)[Math.round(t*s.seconds*60)];
    for(const side of ['L','R']){
        const take=id=>maid.take('touch-'+id+'-'+side);
        const skirt=take('dress-flourish');
        assert.ok(Math.max(...track(skirt,'TouchHem'))>.48);
        assert.ok(Math.min(...track(skirt,'Weight'))<-.4 && Math.max(...track(skirt,'Weight'))>.4);
        const high=take('dress-spotlight').illustrated.wrists[side];
        assert.ok(high.points.some(([,x,y],i)=>x<-180 && y<-40 && high.shapes[i]==='wave'));
        const path=take('hand-airCircle').illustrated.wrists[side];
        const loop=path.points.filter(([t],i)=>t>=.30 && t<=.72 && path.shapes[i]==='point');
        const span=k=>Math.max(...loop.map(p=>p[k]))-Math.min(...loop.map(p=>p[k]));
        assert.ok(span(1)>80 && span(2)>80);
        assert.ok(Math.hypot(loop.at(-1)[1]-loop[0][1],loop.at(-1)[2]-loop[0][2])<3);
        const point=take('shoes-F4'),hand=point.illustrated.wrists[side];
        assert.ok(hand.points.some(([t,,y],i)=>y>225 && hand.shapes[i]==='point' &&
            at(point,'EyeBallY',t)<-.8 && at(point,'AilisAngleY',t)<-18));
    }
});

test('removed takes cannot be replayed through the catalog, speech, or either shoe',()=>{
    const maid=createMaidScores(clips,refs);
    for(const id of removed){
        assert.equal(maid.take(id),undefined,id);
        assert.ok(!items.some(item=>item.id===id),id);
    }
    for(const [beat] of tapCycles.shoes)
        assert.ok(!removed.has('touch-shoes-'+beat.accent) && !removed.has('touch-shoes-'+beat.accent+'-L'));
});

test('an interrupted pointing step cannot offset the shoes in the following conversation',()=>{
    for(const side of ['L','R']){
        const {play,advance,rig}=player();
        play('touch-shoes-F4-'+side);
        advance(Math.round(30*rig.directed.seconds*.48));
        const channel='ParamTouchTravel'+side;
        assert.ok(Math.abs(rig.pose[channel])>60);
        play('face-happy');
        advance(60);
        assert.ok(!rig.pose[channel]);
    }
});

test('live improvised speech and studio use the same supported lift range',()=>{
    for(const side of ['左','右']){
        const {rig}=player();
        assert.ok(rig.playDirected({legs:'抬脚',side,head:'低头'},.8,'shy'));
        const peak=id=>Math.max(...(rig.petCurves.find(c=>c.Id===id)?.samples??[0]));
        const left=peak('ParamTouchSkip'),right=peak('ParamTouchLift');
        const height=200*left+340*right+400*right**2;
        assert.ok(height>70 && height<105);
        assert.equal(left>0,side==='左');
        assert.equal(right>0,side==='右');
        assert.ok(rig.playDirected({legs:'换重心',side},.8,'shy'));
        assert.equal(peak('ParamTouchStep'),0);
    }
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
