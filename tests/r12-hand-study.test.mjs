import {test} from 'node:test';
import assert from 'node:assert/strict';
import {motion,silhouette,tessellate} from '../src/character/r12-wave-heart/hand-mesh.js';
import {canJoinWave} from '../src/character/r12-wave-heart/hand-material.js';
import {sampleFace} from '../src/character/r12-wave-heart/face-score.js';

test('only join a raised wave; delayed synthesis releases the expression too',()=>{
    const score={seconds:3.125};
    assert.ok(canJoinWave(score,2.125));
    for(const time of [undefined,NaN,.7,2.55,3.2])assert.equal(canJoinWave(score,time),false);
    for(const take of ['playful','tender','bashful']){
        assert.equal(sampleFace(take,0,.68).weight,1);
        assert.ok(sampleFace(take,0,.82).weight<1);
        assert.equal(sampleFace(take,0,.92),undefined);
    }
});

const cross=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
test('gather keeps a rounded back of the hand through lift and release',()=>{
    // Samples 0..8 run from wrist to knuckle. A simple, non-crossing
    // outline can still collapse inward: measure its signed sag as well.
    for(const [from,to] of [['rest','gather'],['gather','gather'],['gather','cup'],
        ['cup','gather'],['gather','rest'],['gather','heart'],['heart','gather']]){
        for(let i=0;i<=100;i++){
            const p=silhouette(from,to,i/100),a=p[0],b=p[8];
            const length=Math.hypot(b.x-a.x,b.y-a.y);
            const sag=p.slice(1,8).map(q=>cross(a,b,q)/length);
            assert.ok(Math.max(...sag)<.25 && Math.min(...sag)>-6,
                from+' → '+to+' at '+i+'%: pinched or swollen hand');
        }
    }
});

test('studio elbow follows the painted rail on both mirrored upper-arm grids',()=>{
    for(const left of [true,false]){
        const side=left?'L':'R';
        const shape=left?[192,318,51,270]:[183,327,130,279];
        const [w,h,x,y]=shape;
        const upper=new Float32Array(14*23*2);
        for(let j=0;j<=22;j++)for(let i=0;i<=13;i++){
            const idx=2*(j*14+i);
            upper[idx]=(i*w/13-x)/2560;
            upper[idx+1]=(y-j*h/22)/2560;
        }
        const grid={Bow:new Float32Array(96),Nose:new Float32Array(72),['Upper'+side]:upper,
            ['RaisedFore'+side]:new Float32Array(left?720:640)};
        const ids=Object.fromEntries(Object.keys(grid).map(k=>[k,k]));
        // A right angle to the upper shaft, first inward and then outward.
        for(const dir of [-1,1]){
            const key=[90*dir,(left?34:33)*dir,dir>0?110:-70,0];
            const path={points:[[0,...key],[1,...key]],shapes:['rest','rest']};
            const illustrated={nativePalms:true,wrists:{[side]:path}};
            const pose=motion({directed:{illustrated,seconds:1},t:.5},{vertexPositions:grid},ids,left);
            assert.ok(pose.outerWidth>30 && pose.outerWidth<39,side+' rail measured across the wrong slope');
            const [ex,ey]=pose.elbow,dx=pose.x-ex,dy=pose.y-ey;
            const depth=Math.max(...tessellate(pose).filter(p=>!p.line)
                .map(p=>((ex-p.x)*dx+(ey-p.y)*dy)/Math.hypot(dx,dy)));
            assert.ok(Math.abs(depth-pose.outerWidth)<3,side+' elbow protrudes beyond the arm');
        }
    }
});

for(const [from,to] of [['rest','gather'],['gather','curl'],['curl','wave'],['gather','heart']]){
    test('R12 study: non-crossing outline '+from+' → '+to,()=>{
        for(let step=0;step<=100;step++){
            const u=step/100,p=silhouette(from,to,u);
            p.push(p[0]);
            for(let i=0;i<p.length-1;i++)for(let j=i+2;j<p.length-1;j++){
                const A=p[i],B=p[i+1],C=p[j],D=p[j+1];
                if(cross(A,B,C)*cross(A,B,D)<0 && cross(C,D,A)*cross(C,D,B)<0)
                    assert.fail('edges '+i+' and '+j+' cross at '+step+'%');
            }
            for(const sign of [1,-1]){
                const points=tessellate({elbow:[-sign*50,240],x:0,y:0,spin:.22,scale:2.16,sign,from,to,u});
                assert.ok(points.length>0 && points.length%3===0 && points.length<=4096);
                assert.ok(points.every(p=>Number.isFinite(p.x+p.y)&&p.u>=0&&p.u<=1&&p.v>=0&&p.v<=1));
            }
        }
    });
}
