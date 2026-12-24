import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {catalog} from '../scripts/r12-motion-review/catalog.mjs';
import {compileStudio} from '../src/character/r12-studio.js';
import {illustratedIds,compileIllustrated} from '../src/character/r12-illustrated.js';
import {silhouette} from '../src/character/r12-wave-heart/hand-mesh.js';
import {switchArt} from '../src/character/r12-reach.js';

const file=name=>JSON.parse(fs.readFileSync(new URL('../Resources/AilisR12/'+name,import.meta.url)));
const refs=file('Ailis.model3.json').FileReferences;
const clips=new Map(Object.entries(refs.Motions).map(([name,[{File}]])=>{
    const {Meta,Curves}=file(File);
    return [name,{duration:Meta.Duration,curves:Curves.map(({Id,Segments})=>({
        Id,samples:Float32Array.from(Segments.filter((_,i)=>i%3===1))
    }))}];
}));
const library=catalog(refs);
const original=structuredClone(clips);
const queue=library.filter(x=>x.group!=='旧版对照');
const scores=queue.map(item=>compileStudio(clips,item));
const byId=id=>scores.find(s=>s.illustrated.id===id);

test('studio keeps approved takes and source clips, excludes retired comparisons',()=>{
    assert.equal(scores.length,408);
    assert.equal(new Set(scores.map(s=>s.illustrated.id)).size,scores.length);
    for(const item of library.filter(x=>x.group==='旧版对照'))assert.throws(()=>compileStudio(clips,item));
    for(const id of illustratedIds){
        const before=compileIllustrated(clips,id),after=byId(id);
        assert.deepEqual(after.curves,before.curves);
        assert.deepEqual(after.illustrated.wrists,before.illustrated.wrists);
        assert.equal(after.seconds,before.seconds);
    }
    assert.deepEqual(clips,original);
});

test('studio compiles every active frame and keeps contact tracks discrete',()=>{
    for(const s of scores){
        const n=Math.round(s.seconds*60),id=s.illustrated.id;
        for(const {Id,samples} of s.curves){
            assert.ok(samples.length>n && samples.every(Number.isFinite),id+':'+Id);
            if(switchArt(Id))assert.ok(samples.every(Number.isInteger),id+':'+Id);
            if(s.illustrated.wrists && Id.startsWith('ParamStage'))assert.fail(id+' double arm transform');
        }
        for(const w of Object.values(s.illustrated.wrists||{})){
            for(let i=1;i<w.points.length;i++)assert.ok(w.points[i-1][0]<w.points[i][0],id);
            assert.equal(w.shapes[0],'rest');assert.equal(w.shapes.at(-1),'rest');
        }
    }
    assert.equal(byId(315).seconds,50);
    for(const id of [6,7,8,20,193,287,355])assert.ok(byId(id).illustrated.wrists);
    for(const id of [15,17,24,123,280,315,338])assert.ok(!byId(id).illustrated.wrists);
});

function assertNative(score,side,start=0,end=Math.round(score.seconds*60)){
    const label=score.illustrated.id+':'+side;
    for(const {Id,samples} of score.curves){
        if(!Id.endsWith(side) || !/^Param(?:Arc|ArmFront|Shoulder|Elbow|Wrist|Touch(?:Ink|Hide|Joined|Raise|Sleeve|Tuck|Near|Cuff|Hinge|Carpal|Curl|Depth|Bicep|Edge|Shrug))/.test(Id))continue;
        assert.ok(samples.subarray(start,end+1).every(v=>Math.abs(v)<1e-6),label+' REST drives '+Id);
    }
}

test('109 lifts an open hand to the cheek and releases it without a midair grip',()=>{
    const score=byId(109);
    const {L,R}=score.illustrated.wrists;
    assert.equal(L,undefined);
    assertNative(score,'L');
    assert.equal(Math.round(score.seconds*60),262);
    // One continuous close and release; keep the original nose-relative hold.
    assert.deepEqual(R.shapes.filter((s,i)=>s!==R.shapes[i-1]),['rest','cup','rest']);
    assert.deepEqual(R.points.filter(([t])=>t>=.522 && t<=.684),[
        [.522,-22,-12,-11,1],[.684,-25,-11,-10,1]
    ]);
    for(const [t,x,y] of R.points){
        if(y>=75 && y<=210)assert.ok(x<=-95,'keep wrist outside the bodice at '+t);
    }
});

test('a wholly unused arm has no illustrated wrist, arm route or replacement palm',()=>{
    for(const [id,side] of [[89,'L'],[94,'L'],[103,'R'],[107,'R'],[308,'L']]){
        const score=byId(id);
        assert.equal(score.illustrated.wrists[side],undefined);
        assert.ok(score.illustrated.wrists[side==='L'?'R':'L']);
        assert.ok(!score.curves.some(c=>c.Id==='ParamTouchInk'+side));
        assertNative(score,side);
    }
    for(const id of [6,115,176])for(const side of ['L','R']){
        const arm=byId(id).illustrated.wrists[side];
        assert.ok(arm && !arm.spans);
    }
});

test('an arm enters and releases only on its own beats, including separated gestures',()=>{
    // Expected ownership from the catalog, in 60 Hz frames.
    for(const [id,side,intervals] of [
        [7,'L',[[0,155]]],[210,'R',[[0,171]]],[246,'R',[[171,342]]],
        [308,'R',[[171,482]]],[314,'L',[[0,171],[342,513]]],[314,'R',[[342,513]]]
    ]){
        const score=byId(id),n=Math.round(score.seconds*60);
        const {spans}=score.illustrated.wrists[side];
        assert.deepEqual(spans.map(([a,b])=>[Math.round(a*n),Math.round(b*n)]),intervals);
        const ink=score.curves.find(c=>c.Id==='ParamTouchInk'+side).samples;
        const hide=score.curves.find(c=>c.Id==='ParamTouchHide'+side).samples;
        const joined=score.curves.find(c=>c.Id==='ParamTouchJoined'+side).samples;
        let last=0;
        for(const [a,b] of intervals){
            assertNative(score,side,last,a);
            assert.equal(ink[Math.floor((a+b)/2)],9);
            last=b;
        }
        assertNative(score,side,last,n);
        for(let i=0;i<=n;i++){
            assert.equal(hide[i],Number(ink[i]!==0));
            assert.equal(joined[i],hide[i]);
        }
    }
});

test('long studio sequences hold the runtime Listen return channels through their last frame',()=>{
    const runtime=new Map(clips),listen=clips.get('Listen');
    const samples=new Float32Array(Math.round(listen.duration*60)+1).fill(.125);
    const rest={Id:'ParamPalmL',samples,lag:0,span:.44};
    runtime.set('Listen',{...listen,curves:[...listen.curves,rest]});
    for(let n=307;n<=314;n++){
        const score=compileStudio(runtime,queue.find(item=>Number(item.number)===n));
        const end=Math.round(score.seconds*60);
        const palm=score.curves.find(c=>c.Id===rest.Id);
        assert.ok(end>=samples.length);
        assert.equal(palm.samples[end],.125);
        assert.ok(score.curves.every(c=>Number.isFinite(c.samples[end])));
    }
    assert.equal(rest.samples.length,Math.round(listen.duration*60)+1);
});

test('all used hand pairs stay simple through the intermediate silhouettes',()=>{
    const unique=new Set();
    for(const s of scores)for(const w of Object.values(s.illustrated.wrists||{})){
        for(let i=1;i<w.shapes.length;i++)unique.add([w.shapes[i-1],w.shapes[i]].sort().join('/'));
    }
    const cross=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
    for(const pair of unique){
        const [a,b]=pair.split('/');
        for(let n=0;n<=100;n++){
            const poly=silhouette(a,b,n/100);
            poly.push(poly[0]);
            for(let i=0;i<poly.length-1;i++)for(let j=i+2;j<poly.length-1;j++){
                const w=poly[i],x=poly[i+1],y=poly[j],z=poly[j+1];
                if(cross(w,x,y)*cross(w,x,z)<0 && cross(y,z,w)*cross(y,z,x)<0)
                    assert.fail(pair+' crossed at '+n+'%');
            }
        }
    }
});
