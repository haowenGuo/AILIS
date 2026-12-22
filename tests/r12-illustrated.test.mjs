import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {compileIllustrated,illustratedIds} from '../src/character/r12-illustrated.js';
import {silhouette} from '../src/character/r12-wave-heart/hand-mesh.js';
import {switchArt} from '../src/character/r12-reach.js';

const clips=new Map(['Listen','LivingIdle'].map(name=>{
    const {Meta,Curves}=JSON.parse(fs.readFileSync(new URL('../Resources/AilisR12/'+name+'.motion3.json',import.meta.url)));
    return [name==='Listen'?name:'Idle',{duration:Meta.Duration,curves:Curves.map(({Id,Segments})=>({
        Id,samples:Float32Array.from(Segments.filter((_,i)=>i%3===1))
    }))}];
}));
const source=structuredClone(clips);
const scores=illustratedIds.map(id=>compileIllustrated(clips,id));
test('apron and clasp changes share one continuous hand; pinch keeps its own contact',()=>{
    for(const score of scores){
        const {id,windows}=score.illustrated;
        const curve=key=>score.curves.find(c=>c.Id==='ParamTouch'+key).samples;
        for(const side of ['L','R']){
            if(id===17){
                assert.ok(curve('Ink'+side).every(v=>v===0));
                assert.ok(curve('Pinch'+side).some(v=>v>0));
            }
            if(id!==15 && id!==25){
                assert.equal(windows,null);
                continue;
            }
            const ink=curve('Ink'+side);
            const segments=windows[side];
            assert.equal(segments.length,4);
            for(const [i,{a,b,start,end}] of segments.entries()){
                assert.ok(end-start>=9 && (!i || start>=segments[i-1].end));
                assert.equal(ink[Math.ceil(start)-1],a);
                assert.equal(ink[Math.ceil(end)],b);
                for(let j=Math.ceil(start);j<end;j++)assert.ok(ink[j] && (ink[j]===a || ink[j]===b));
            }
        }
    }
});
test('all retakes preserve the base clips, stay finite and return both hands',()=>{
    assert.deepEqual(illustratedIds,[1,2,3,4,5,9,10,12,13,14,15,17,18,23,25]);
    assert.deepEqual(clips,source);
    assert.throws(()=>compileIllustrated(clips,6));
    for(const score of scores){
        const last=Math.round(score.seconds*60);
        assert.ok(score.directed && score.wrists && score.peak<score.seconds);
        for(const {Id,samples} of score.curves){
            assert.ok(samples.length>last && samples.every(Number.isFinite),Id);
            if(switchArt(Id))assert.ok(samples.every(Number.isInteger),Id);
            if(/Touch(Hide|Joined|Ink)[LR]$/.test(Id))assert.equal(samples[last],0);
        }
        const pose=Object.fromEntries(score.curves.map(c=>[c.Id,c.samples[last>>1]]));
        const sample=score.illustrated.expression({t:score.seconds/2,pose},{isSpeaking:true});
        assert.ok(sample.audioMouth && sample.values.every(Number.isFinite));
    }
});

test('heart contact and eye closures follow the take, not an unrelated beat',()=>{
    for(const id of [1,2,3,4,5,10]){
        const score=scores.find(s=>s.illustrated.id===id);
        const {L,R}=score.illustrated.wrists;
        const at=side=>side.points.filter((_,i)=>side.shapes[i]==='heart').slice(-2);
        assert.deepEqual(at(L),at(R));
        assert.equal(at(L).length,2);
        assert.ok(at(L)[1][0]-at(L)[0][0]>.06);
        if(id<=4){
            const eyes=['L','R'].map(s=>score.curves.find(c=>c.Id==='ParamEye'+s+'Open').samples[Math.round(.7*score.seconds*60)]>.75);
            assert.deepEqual(eyes,id===1?[true,false]:id===3?[false,false]:[true,true]);
        }
    }
});
test('each used hand morph has a simple outline and retains fingertip reach',()=>{
    const pairs=new Set();
    for(const score of scores)for(const {shapes} of Object.values(score.illustrated.wrists||{})){
        for(let i=1;i<shapes.length;i++)pairs.add([shapes[i-1],shapes[i]].sort().join('/'));
    }
    const side=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
    for(const pair of pairs){
        const [a,b]=pair.split('/');
        for(let i=0;i<=100;i++){
            const p=silhouette(a,b,i/100);
            assert.ok(Math.max(...p.map(pt=>Math.hypot(pt.x,pt.y)))>65,pair);
            p.push(p[0]);
            for(let j=0;j<p.length-1;j++)for(let k=j+2;k<p.length-1;k++){
                const A=p[j],B=p[j+1],C=p[k],D=p[k+1];
                if(side(A,B,C)*side(A,B,D)<0 && side(C,D,A)*side(C,D,B)<0)
                    assert.fail(pair+' edges '+j+'/'+k+' cross at '+i+'%');
            }
        }
    }
});
