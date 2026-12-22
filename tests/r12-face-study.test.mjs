import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sampleFace,paintFace} from '../src/character/r12-wave-heart/face-score.js';
import {expressionVertices} from '../src/character/r12-wave-heart/face-mesh.js';

for(const take of ['tender','playful','bashful']){
    test(take+': smooth cut from wave to heart; fades to live face',()=>{
        assert.equal(sampleFace(take,0,0),undefined);
        assert.equal(sampleFace(take,1,1),undefined);
        const outgoing=sampleFace(take,0,.675),incoming=sampleFace(take,1,0);
        outgoing.values.forEach((v,i)=>assert.ok(Math.abs(v-incoming.values[i])<1e-6));
        assert.equal(outgoing.warmth,incoming.warmth);
        assert.equal(outgoing.lowerLid,incoming.lowerLid);
        for(const beat of [0,1]){
            for(let i=1;i<(beat?1000:680);i++){
                const {values,weight,warmth}=sampleFace(take,beat,i/1000);
                assert.equal(values.length,8);
                for(const v of [weight,warmth,...values])assert.ok(Number.isFinite(v)&&Math.abs(v)<=1);
                for(const v of [weight,warmth,values[0],values[1],values[7]])assert.ok(v>=0);
            }
        }
    });
}

test('a wink, a downward glance and a delayed blushing look have separate silhouettes',()=>{
    assert.deepEqual(sampleFace('playful',0,.46).values.slice(0,1),[0]);
    assert.ok(sampleFace('playful',0,.46).values[1]>.9);
    assert.deepEqual(sampleFace('playful',1,.6).values.slice(0,2),[0,0]);
    assert.ok(sampleFace('tender',1,.31).values[3]<-.6);
    assert.ok(sampleFace('tender',1,.5).values[3]>0);
    const shy=[[0,.12],[0,.45],[1,.14],[1,.365],[1,.58],[1,.818]]
        .map(([beat,t])=>sampleFace('bashful',beat,t));
    assert.ok(shy[0].values[6]<-.7 && shy[0].values[7]>.3);
    assert.ok(shy[1].values[2]<-.85);
    assert.deepEqual(shy[2].values.slice(0,2),[0,0]);
    assert.ok(shy[3].values[2]>.8 && shy[3].values[0]<.5);
    assert.ok(Math.abs(shy[4].values[2])<.05 && shy[4].values[0]>.9);
    assert.ok(shy[4].warmth>.8 && shy[4].warmth>shy[1].warmth);
    assert.ok(shy[5].values[2]<-.35 && shy[5].values[3]<-.6 && shy[5].warmth>.5);
    assert.equal(sampleFace('',1,.6),undefined);
});

test('downcast iris keeps its diameter inside the smaller mask without modifying Cubism data',()=>{
    const nose=new Float32Array(72);nose[10]=1;
    const sample=sampleFace('tender',1,.365);
    const raw=new Float32Array(9*8*2);
    for(let j=0;j<72;j++)raw[j*2+1]=-6*Math.floor(j/9)*(1-.91*(1-sample.values[0]))/2560;
    const copy=raw.slice();
    const after=expressionVertices(new Float32Array(raw.length),raw,'Iris',0,sample,nose);
    assert.deepEqual(raw,copy);
    assert.ok(Math.abs((after[1]-after[127])*2560-42)<.001);
});

test('smile and shy closed lashes use different arcs with no sudden inversion',()=>{
    const nose=new Float32Array(72);nose[10]=1;
    const lid=new Float32Array(13*5*2);
    const arc=sample=>{
        const v=expressionVertices(lid.slice(),lid,'Lid',1,sample,nose);
        return ((v[1]+v[25])/2-v[13])*2560;
    };
    assert.ok(arc(sampleFace('bashful',1,.14))>20);
    assert.equal(arc(sampleFace('playful',1,.58)),0);
    for(let j=330;j<=460;j++)assert.ok(Math.abs(arc(sampleFace('playful',1,j/1000))-
        arc(sampleFace('playful',1,(j-1)/1000)))<.4);
});

test('a sideways look keeps the lower lash on the aperture and the upper lash rows in order',()=>{
    const nose=new Float32Array(72);nose[10]=1;
    for(const [side,beat,t] of [[1,1,.365],[0,0,.45]]){
        const sample=sampleFace('bashful',beat,t);
        const flatten=1-.91*(1-sample.values[side]);
        function surface(name,cols,rows){
            const grid=new Float32Array(cols*rows*2);
            for(let i=0;i<cols*rows;i++)grid[2*i+1]=-Math.floor(i/cols)*6*flatten/2560;
            return expressionVertices(grid.slice(),grid,name,side,sample,nose);
        }
        const upperCols=side?19:17;
        const upper=surface('LashUpper',upperCols,7);
        for(let j=2*upperCols+1;j<upper.length;j+=2)assert.ok(upper[j]<upper[j-2*upperCols]);
        const white=surface('White',15,8),lash=surface('LashLower',side?15:14,4);
        // White centres are x=711 and 855.5; the nearest lash vertices are
        // x=713 and 856 despite the different widths and origins of the art.
        assert.ok(Math.abs(white[15]-lash[(side?10:4)*2+1])*2560<.1);
    }
});

test('only temporary face values change; base, arms and live speech are untouched',()=>{
    const params={values:[.1,.75,.35],minimumValues:[0,-1,0],maximumValues:[.41,1,1]};
    const avatar={performanceRig:{directed:{seconds:2},t:1.2},core:{_model:{parameters:params}},
        parameters:new Map([['ParamMouthOpenY',0],['ParamWristL',1],['ParamEyeLOpen',2]])};
    paintFace(avatar,'',1);
    assert.deepEqual(params.values,[.1,.75,.35]);
    avatar.isSpeaking=true;
    const voiced=paintFace(avatar,'playful',1);
    assert.equal(voiced.audioMouth,true);
    assert.deepEqual(params.values,[.1,.75,0]);
    const jaw=new Float32Array(360),nose=new Float32Array(72);
    nose[10]=1;
    assert.equal(expressionVertices(jaw.slice(),jaw,'MouthInside',undefined,voiced,nose,jaw),jaw);
    avatar.isSpeaking=false;
    avatar.performanceRig.closed=true;
    params.values[0]=0;
    paintFace(avatar,'playful',1);
    assert.deepEqual(params.values,[0,.75,0]);
    avatar.performanceRig.closed=false;
    paintFace(avatar,'playful',1);
    assert.deepEqual(params.values,[.41,.75,0]);
});
