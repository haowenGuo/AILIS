import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {boards,boardExit,extensionIds} from '../src/character/r12-touch-boards.js';
import {reachScores,usesReach,switchPalm,switchArt} from '../src/character/r12-reach.js';
import {tapLibrary,tapCycles} from '../src/character/r12-pet-performance.js';
import {petCurves,touchRelease} from '../src/character/r12-pet-poses.js';

const read = f => JSON.parse(readFileSync(new URL('../Resources/AilisR12/'+f,import.meta.url)));
const native = new Set(read('Ailis.cdi3.json').Parameters.map(p=>p.Id));
const listen = read(read('Ailis.model3.json').FileReferences.Motions.Listen[0].File);
const clip = {duration:listen.Meta.Duration,curves:listen.Curves.map(c=>({
    Id:c.Id, samples:Float32Array.from(c.Segments.filter((_,i)=>i%3===1))
}))};

test('each authored board occurs once in the library with real, releasable R12 keys',()=>{
    assert.deepEqual(boards.map(b=>b.key),['D1','D2','D3','D4','E1','E2','E3','E4',
        'F1','F2','F3','F4','G1','G2','G3','G4','H1','H2','H3','H4','A1','A2','A3','A4','B1','B2','B3','B4','C1','C2','C3','C4']);
    assert.equal(new Set(extensionIds).size,extensionIds.length);
    for(const id of extensionIds) assert.ok(native.has(id) && touchRelease[id]>0,id);
    for(const {key,zone,seconds} of boards){
        const hits=tapLibrary[zone].filter(([b])=>b.accent===key);
        assert.equal(hits.length,1);
        assert.equal(hits[0][0].until,seconds);
        const curves=petCurves(clip,key,'R');
        assert.equal(petCurves(clip,key,'R'),curves);
        assert.equal(new Set(curves.map(c=>c.Id)).size,curves.length);
        for(const {Id,samples} of curves) {
            assert.ok(native.has(Id) && samples.every(Number.isFinite),key+' '+Id);
            if(!Id.startsWith('ParamTouch'))continue;
            const signed=/^ParamTouch(Step|Tip|(Hinge|Carpal|Raise|Sleeve|(Depth|Bicep|Edge)[XY])[LR])$/.test(Id);
            assert.ok(samples.every(v=>v<=1 && v>=(signed?-1:0)),key+' '+Id);
            assert.equal(Math.abs(samples[0]),0);
            assert.equal(Math.abs(samples[Math.floor(seconds*60)]),0);
        }
    }
});

test('fresh head, cheek, hand and shoe taps follow the screen side without reusing the other side',()=>{
    for(const [zone,key] of [['hair','D1'],['face','D2'],['hand','D3'],['shoes','D4']]){
        assert.equal(tapCycles[zone][0][0].accent,key);
        const left=petCurves(clip,key,'L'),right=petCurves(clip,key,'R');
        assert.notEqual(left,right);
        assert.equal(petCurves(clip,key,'L'),left);
        assert.equal(petCurves(clip,key),right);
        for(const [side,other,curves] of [['L','R',left],['R','L',right]]){
            const samples=new Map(curves.map(c=>[c.Id,c.samples]));
            const at=(k,t)=>samples.get('Param'+k)[Math.round(t*60)];
            const dir=side==='L'?-1:1;
            assert.ok(dir*at('EyeBallX',.3)>.15);
            for(const [id,track] of samples)assert.ok(native.has(id)&&track.every(Number.isFinite),id);
            if(key==='D1'){
                assert.ok(dir*at('TouchTip',1.94)>.7);
                assert.ok(at('TouchShrug'+side,1.2)>at('TouchShrug'+other,1.2));
            }else if(key==='D2'){
                assert.equal(at('TouchDrape'+side,1.25),1);
                assert.ok(at('Eye'+other+'Open',1.25)<.1&&at('Eye'+side+'Open',1.25)>.65);
            }else if(key==='D3'){
                assert.ok(at('TouchPresent'+side,1.1)>.98);
                assert.equal(at('TouchDrape'+side,2.1),1);
                assert.equal(at('TouchOpen'+side,2.1),0);
                assert.ok(!samples.has('ParamTouchPresent'+other));
            }else{
                const foot=side==='L'?'Skip':'Lift';
                assert.ok(at('Touch'+foot,.91)>.4);
                assert.ok(!samples.has('ParamTouch'+(side==='L'?'Lift':'Skip')));
                assert.equal(at('Ankle'+side,2.3),0);
            }
        }
    }
});

function crownAt(key,side){
    const params=new Map(petCurves(clip,key,side).map(c=>[c.Id,c.samples]));
    return (k,t)=>params.get('Param'+k)[Math.round(t*60)];
}

test('crown taps lead with a glance, use five different silhouettes and release face and hair',()=>{
    const choices={D1:['Drape','Fist'],E1:['Point','Drape'],F1:['Drape','Drape'],G1:['Fist','Fist'],H1:['Open','Open']};
    for(const [key,[near,far]] of Object.entries(choices))for(const side of ['L','R']){
        const other=side==='L'?'R':'L',sign=side==='L'?-1:1;
        const at=crownAt(key,side),{peak,seconds}=reachScores[key];
        assert.ok(sign*at('EyeBallX',.25)>.5,key);
        assert.equal(at('Touch'+near+side,peak),1,key);
        assert.equal(at('Touch'+far+other,peak),1,key);
        for(const s of ['L','R'])assert.equal(at('Eye'+s+'Open',seconds),1,key);
        for(const id of ['BrowLY','BrowRY','MouthOpenY','MouthForm','EyeBallX','EyeBallY',
            'Weight','AilisAngleX','AilisAngleY','AilisAngleZ','HairFollow','LockFollowL','LockFollowR','FringeFollow','SkirtFollow'])
            assert.equal(Math.abs(at(id,seconds)),0,key+' '+id);
    }
});

test('brush follows the lock down; point and wink precede the second dip',()=>{
    for(const side of ['L','R']){
        const other=side==='L'?'R':'L';
        const brush=crownAt('D1',side),point=crownAt('E1',side);
        assert.ok(brush('TouchRaise'+side,1.3)-brush('TouchRaise'+side,2.1)>.21);
        assert.ok(brush('EyeLOpen',1.32)>.8 && brush('EyeLOpen',1.92)<.02);
        assert.ok(brush('TouchCup'+side,1.96)>.5);
        assert.ok(point('Eye'+other+'Open',1.45)<.03 && point('Eye'+side+'Open',1.45)>.9);
        assert.ok(point('MouthOpenY',1.38)>.4 && point('MouthOpenY',2.2)<.01);
        assert.ok(point('TouchDip',2.14)-point('TouchDip',1.44)>.25);
        for(const s of ['L','R'])assert.ok(point('Eye'+s+'Open',2.21)<.03);
    }
});

test('ears fold in sequence, paws alternate, and the hug lands before the palms turn',()=>{
    for(const side of ['L','R']){
        const other=side==='L'?'R':'L';
        const ears=crownAt('F1',side),paw=crownAt('G1',side),hug=crownAt('H1',side);
        for(const [s,o,t] of [[side,other,1.31],[other,side,1.8]]){
            assert.ok(ears('TouchCarpal'+s,t)>.15 && ears('TouchCarpal'+o,t)<-.8);
            assert.ok(ears('TouchRaise'+s,t)>.89 && ears('TouchRaise'+o,t)>.89);
        }
        for(const [s,o,t] of [[side,other,1.04],[other,side,1.35],[side,other,1.44],[other,side,1.78]]){
            assert.ok(paw('TouchShrug'+s,t)>paw('TouchShrug'+o,t));
            for(const name of [s,o])assert.ok(paw('Eye'+name+'Open',t)<.025);
        }
        assert.ok(paw('Eye'+other+'Open',2.03)>.8 && paw('Eye'+side+'Open',2.03)<.04);
        const foot=side==='L'?'TouchSkip':'TouchLift';
        assert.ok(hug('TouchDip',.58)>.4 && hug(foot,1.43)>.36);
        assert.ok(hug(foot,2.08)===0 && hug('TouchOpenL',2.08)===1 && hug('TouchOpenR',2.08)===1);
    }
});


test('all five takes on both sides have ordered paths and clear the resting foot',()=>{
    for(const {key,seconds} of boards.filter(b=>reachScores[b.key].right)){
        for(const side of ['L','R']){
            const spec=side==='L'?reachScores[key]:reachScores[key].right;
            const ordered=ts=>assert.ok(ts.every((t,i)=>Number.isFinite(t)&&(!i||t>ts[i-1])),key+' '+side+' '+ts);
            for(const arm of [spec.L,spec.R]) ordered([.16,...arm.map(row=>row[0]),seconds-.12]);
            for(const keys of Object.values(spec.body)){
                assert.equal(keys.length%2,0);
                ordered([0,...keys.filter((_,i)=>i%2===0)]);
            }
            const curves=petCurves(clip,key,side);
            for(const {Id,samples} of curves){
                assert.ok(native.has(Id)&&samples.every(Number.isFinite),key+' '+Id);
                if(/^Param(Touch|Ankle|Knee)/.test(Id))
                    assert.equal(Math.abs(samples[Math.floor(seconds*60)]),0,key+' '+side+' '+Id);
            }
            const skip=curves.find(c=>c.Id==='ParamTouchSkip');
            const lift=curves.find(c=>c.Id==='ParamTouchLift');
            if(skip&&lift)assert.ok(skip.samples.every((v,i)=>!v||!lift.samples[i]),key+' feet airborne');
        }
    }
});

test('hand keys retain palm size and the replacement alpha accounts for exactly one hand',()=>{
    for(const {key,seconds} of boards)for(const side of ['L','R']){
        const curves=petCurves(clip,key,side);
        const hand=new Map(curves.map(({Id,samples})=>[Id,samples]));
        const palms=curves.filter(c=>/^ParamTouch(Open|Fist|Cover|Point|Pinky|Heart|Drape|Offer|Pinch)[LR]$/.test(c.Id) && c.Id.endsWith(side));
        if(!palms.length)continue;
        for(let i=0;i<seconds*60;i++){
            const c=1+2*hand.get('ParamArcHC'+side)[i],s=hand.get('ParamArcHS'+side)[i];
            const hide=hand.get('ParamTouchHide'+side)[i];
            assert.ok(Math.abs(Math.hypot(c,s)-1)<1e-5,key+' '+side+' '+i);
            assert.ok(hide===0||hide===1);
            if(i && palms.some(p=>p.samples[i]!==p.samples[i-1])){
                const edge=axis=>hand.get('ParamTouchEdge'+axis+side)[i];
                assert.ok(Math.hypot(edge('X'),edge('Y'))>.30,key+' '+side+' switched face-on at '+i);
                for(const palm of palms)assert.ok(switchPalm(palm.Id));
            }
            assert.ok(Math.abs(palms.reduce((sum,p)=>sum+p.samples[i],0)-hide)<1e-5);
        }
    }
});

test('all board elbow and wrist transforms keep a continuous, positive projected length',()=>{
    assert.ok(boards.every(b=>usesReach(b.key)));
    for(const {key,seconds} of boards){
        const c=new Map(petCurves(clip,key,'R').map(t=>[t.Id,t.samples]));
        assert.ok(c.has('ParamTouchRaiseL')&&c.has('ParamTouchRaiseR'));
        for(const s of ['L','R'])for(const k of ['U','F']){
            const at=(name,i)=>c.get('ParamArc'+k+name+s)[i];
            let prev=1;
            for(let i=0;i<seconds*60;i++){
                const x=1+2*at('C',i),y=at('S',i),a=at('K',i),b=at('T',i);
                const length=1+x*a+y*b;
                assert.ok(Math.abs(x*x+y*y-1)<1e-5 && Math.abs(x*b-y*a)<1e-5);
                assert.ok(length>.28 && length<1.25 && Math.abs(length-prev)<.08,key+' '+s+k+' '+i+' '+length);
                prev=length;
            }
        }
    }
});

test('only a reaching palm grows; the opposite foot keeps support',()=>{
    for(const key of ['B1','C3']){
        const rows=new Map(petCurves(clip,key,'R').map(t=>[t.Id,t.samples]));
        const present=rows.get('ParamTouchPresentL');
        assert.ok(Math.max(...present)>.98);
        assert.ok(!rows.has('ParamTouchPresentR'));
        for(let i=0;i<present.length;i++)if(present[i]>.01){
            assert.equal(rows.get('ParamTouchHideL')[i],1);
        }
        if(key==='B1'){
            assert.ok(Math.max(...rows.get('ParamTouchSkip'))>.98);
            assert.ok(!rows.has('ParamTouchLift'));
        }
    }
});

test('curtsy keeps both shoes planted and releases the cloth before opening the fingers',()=>{
    const curves=new Map(petCurves(clip,'B2','R').map(c=>[c.Id,c.samples]));
    const at=(name,i)=>curves.get('ParamTouch'+name)[i];
    for(const key of ['Step','BackStep','Lift','Skip'])
        assert.ok(!curves.get('ParamTouch'+key)?.some(Boolean),key);
    assert.ok(at('Hem',98)>.9 && at('Dip',98)>.5);
    for(let i=0;i<=186;i++){
        if(at('Hem',i)>0){
            assert.equal(at('PinchL',i),1);
            assert.equal(at('PinchR',i),1);
        }
    }
});

test('interrupts unwind arms and leg/skirt keys without writing over speech or eyes',()=>{
    for(const {key,seconds} of boards){
        const curves=petCurves(clip,key,'R');
        for(const fraction of [.22,.5,.72]){
            const exit=boardExit(key,curves,seconds*fraction,10);
            const pose={}, write=(id,v)=>{
                assert.match(id,/^Param(Arc|Touch|ArmFront)/);
                assert.ok(Number.isFinite(v));
                if(switchArt(id))assert.ok(v===0||v===1);
            };
            assert.ok(exit(10,pose,write));
            for(let i=1;i<30;i++)exit(10+i/60,pose,write);
            assert.equal(exit(10.51,pose,write),false);
            assert.ok(Object.values(pose).every(v=>v===0),key);
        }
    }
});
