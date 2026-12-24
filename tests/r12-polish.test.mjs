import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {expressionVertices,poseVertices} from '../src/character/r12-wave-heart/face-mesh.js';
import {actingPlan,polish} from '../src/character/r12-polish.js';
import {polishNumbers} from '../src/character/r12-polish-catalog.js';

test('retake scope matches remaining maid1 scores 2 and 3',()=>{
    const rows=fs.readFileSync(new URL('./fixtures/r12-maid-baseline.ndjson',import.meta.url),'utf8')
        .trim().split('\n').map(row=>JSON.parse(row));
    const subset=new Set(rows.filter(r=>[2,3].includes(r[2])&&!r[1].startsWith('touch-shoes-G4-')).map(r=>+r[0]));
    assert.equal(subset.size,243);
    assert.deepEqual(subset,polishNumbers);
    assert.deepEqual(subset,new Set(actingPlan.keys()));
    for(const [number] of rows)if(!subset.has(+number)){
        const take={};
        assert.equal(polish(take,{number}),take);
    }
});

test('depth studies preserve mesh orientation and the resting feet',()=>{
    const unit=1/2560;
    for(const id of [389,391,393,394,395])for(const leg of [-1,0,1]){
        for(const v of [.1,.5,.9,1])for(let y=-510;y<=1860;y+=25){
            for(let x=-430;x<=430;x+=25){
                const src=new Float32Array([x,-y,x+1,-y,x,-y+1].map(n=>n*unit));
                const out=poseVertices(new Float32Array(6),src,id,v,0,0,leg);
                const det=((out[2]-out[0])*(out[5]-out[1])-(out[3]-out[1])*(out[4]-out[0]))/unit**2;
                assert(det>.15 && det<2.1, id+' '+x+' '+y+' '+det);
                if(y>=1450)assert.deepEqual(out,src);
            }
        }
    }
});

test('partial eye directions never make either eye invisible via NaN',()=>{
    const nose=new Float32Array(72);nose[10]=1;
    const neutral={values:[1,.7,.43,.17],weight:1,lowerLid:.3};
    for(const opts of [{round:1},{acting:.72},{acting:1,round:.8},{acting:.5,lidTilt:6}]){
        for(const side of [0,1])for(const [part,width] of Object.entries({
            White:15,Iris:9,Lid:13,LashUpper:side?19:17,LashLower:side?15:14
        })){
            const raw=new Float32Array(width*2*8);
            const out=expressionVertices(new Float32Array(raw.length),raw,part,side,{...neutral,...opts},nose);
            assert(out.every(Number.isFinite),part+' '+side+' '+JSON.stringify(opts));
            assert(raw.every(n=>!n));
        }
    }
});
