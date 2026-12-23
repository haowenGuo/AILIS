import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attachFooting,footingParts} from '../src/character/r12-footing.js';

function fixture(){
    const d={ids:[],vertexPositions:[],vertexUvs:[]};
    for(const side of ['L','R','RearR']){
        const left=side==='L';
        for(const [part,cols,rows,w,h] of [
            ['Ruffle',left?9:10,5,left?176:177,87],
            ['Sock',8,24,147,487],
            ['Shoe',8,14,139,left?273:274]
        ]){
            const v=[],uv=[];
            for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
                const x=w*col/(cols-1),y=h*row/(rows-1);
                v.push(x/2560,(0-y)/2560);
                uv.push(x/2048,1-y/4096);
            }
            d.ids.push(side==='RearR'?'Rear'+part+'R':part+side);
            d.vertexPositions.push(new Float32Array(v));
            d.vertexUvs.push(new Float32Array(uv));
        }
    }
    return d;
}

test('R12 tailoring holds the sole and lower frill, with no cumulative edits',()=>{
    const d=fixture(),source=structuredClone(d),parts=footingParts(d);
    assert.equal(parts.size,9);
    for(const [index,part] of parts){
        const raw=d.vertexPositions[index],v=part.project(raw);
        assert.notEqual(v,raw);
        assert.deepEqual(v.slice(),part.project(raw));
        if(part.kind==='Shoe'){
            const side=d.ids[index].endsWith('L')?-1:1;
            assert.ok(v[1]<raw[1]); // lower the opening
            assert.ok(v[8*2*7+1]>raw[8*2*7+1]); // raise the vamp
            for(let i=v.length-16;i<v.length;i+=2){
                assert.ok(side*(v[i]-raw[i])>0);
                assert.equal(v[i+1],raw[i+1]);
            }
        }else if(part.kind==='Ruffle'){
            // Both grids leave curvature to the shader. A peaked first row
            // would apply it twice and expose a notch in the narrower trim.
            const stride=part.edge+2;
            for(let j=1;j<stride;j+=2){
                assert.ok(Math.abs((v[j]-raw[j])*2560-5)<1e-4);
                assert.equal(v[4*stride+j],raw[4*stride+j]);
                for(let h=j+stride;h<v.length;h+=stride)assert.ok(v[h]<v[h-stride]);
            }
        }else assert.equal(v[1],raw[1]);
    }
    assert.deepEqual(d,source);
});

test('travel keeps both sides of the knee seam together and the sole on its shadow',()=>{
    const d=fixture();
    for(const prefix of ['L','R','RearR']){
        for(const kind of ['Thigh','Calf']){
            d.ids.push(prefix==='RearR'?'Rear'+kind+'R':kind+prefix);
            d.vertexPositions.push(Float32Array.of(0,(1280-1200)/2560,0,(1280-1740)/2560));
        }
    }
    const original=structuredClone(d);
    let stride=0;
    const parts=footingParts(d,true,s=>s==='L'?-stride:stride);
    const project=id=>parts.get(d.ids.indexOf(id)).project(d.vertexPositions[d.ids.indexOf(id)]);
    for(const [rear,side] of [['','L'],['','R'],['Rear','R']]){
        stride=0;
        const shoe=parts.get(d.ids.indexOf(rear+'Shoe'+side)).foot;
        const rest=structuredClone(shoe.pose().contacts);
        for(const amount of [53,112,13,0]){
            stride=amount;
            const v=project(rear+'Thigh'+side);
            assert.deepEqual(v,project(rear+'Calf'+side));
            assert.equal(v[0],0);
            assert.ok(amount===0?v[2]===0:Math.abs(v[2]*2560)>amount*.35);
            for(const [i,p] of shoe.pose().contacts.entries()){
                assert.ok(Math.abs((p.x-rest[i].x)*2560-(side==='L'?-amount:amount))<.001);
                assert.equal(p.y,rest[i].y);
            }
        }
    }
    assert.deepEqual(d,original);
});

test('R12 shoe and sock move in the same ankle frame after a quarter turn',()=>{
    const d=fixture(),parts=footingParts(d);
    const before=d.vertexPositions.map((v,i)=>parts.get(i).project(v).slice());
    for(const v of d.vertexPositions)for(let j=0;j<v.length;j+=2){
        const x=v[j];
        v[j]=-v[j+1];v[j+1]=x;
    }
    for(const [index,part] of parts){
        const v=part.project(d.vertexPositions[index]);
        for(let j=0;j<v.length;j+=2){
            assert.ok(Math.abs(v[j]+before[index][j+1])<1e-6);
            assert.ok(Math.abs(v[j+1]-before[index][j])<1e-6);
        }
    }
});

test('studio comparison returns the unmodified buffers on the same frame and detaches',()=>{
    const d=fixture(),raw=i=>d.vertexPositions[i],draw=()=>{};
    const core={_model:{drawables:d},getDrawableVertices:raw};
    const renderer={drawMeshWebGL:draw};
    const app={renderer:{gl:{createVertexArray(){}}},canvas:new EventTarget()};
    const control=attachFooting({app,model:{internalModel:{coreModel:core,renderer}},releaseCanvas:()=>{}});
    const index=d.ids.indexOf('ShoeR');
    const projected=core.getDrawableVertices(index).slice();
    assert.notDeepEqual(projected,raw(index));
    control.enable(false);
    assert.equal(core.getDrawableVertices(index),raw(index));
    control.enable(true);
    assert.deepEqual(core.getDrawableVertices(index),projected);
    control.dispose();
    assert.equal(core.getDrawableVertices,raw);
    assert.equal(renderer.drawMeshWebGL,draw);
});

test('the new ankle, toe and heel follow the actual leg, including the rear stack',()=>{
    const d=fixture(),parts=footingParts(d,true);
    for(const id of ['ShoeL','ShoeR','RearShoeR']){
        const shoe=d.ids.indexOf(id),sock=d.ids.indexOf(id.replace('Shoe','Sock'));
        const foot=parts.get(shoe).foot;
        const v=foot.pose().vertices.slice(),contacts=structuredClone(foot.contacts);
        assert.equal(parts.get(sock).foot,foot);
        const [toe,heel]=contacts;
        assert.ok(heel.y>toe.y);
        assert.equal(toe.x<heel.x,id.endsWith('L'));
        for(const k of [sock,shoe]){
            const raw=d.vertexPositions[k];
            for(let j=0;j<raw.length;j+=2){
                const x=raw[j];
                raw[j]=.25-raw[j+1];
                raw[j+1]=.0625+x;
            }
        }
        const after=foot.pose().vertices;
        for(let i=0;i<v.length;i+=5){
            assert.ok(Math.abs(after[i]-(.25-v[i+1]))<1e-6);
            assert.ok(Math.abs(after[i+1]-(.0625+v[i]))<1e-6);
            assert.deepEqual(after.subarray(i+2,i+5),v.subarray(i+2,i+5));
        }
        for(const [i,c] of foot.contacts.entries()){
            assert.ok(Math.abs(c.x-(.25-contacts[i].y))<1e-6);
            assert.ok(Math.abs(c.y-(.0625+contacts[i].x))<1e-6);
        }
    }
});

test('painted preview keeps the last studio as the A/B control without mutating the rig',()=>{
    const d=fixture(),source=structuredClone(d),raw=i=>d.vertexPositions[i];
    const core={_model:{drawables:d},getDrawableVertices:raw};
    const renderer={drawMeshWebGL(){}},app={renderer:{gl:{createVertexArray(){}}},canvas:new EventTarget()};
    const avatar={model:{internalModel:{coreModel:core,renderer}},app,releaseCanvas(){}};
    assert.throws(()=>attachFooting(avatar,{naturalWidth:100,naturalHeight:100}),/尺寸/);
    assert.equal(core.getDrawableVertices,raw);
    const control=attachFooting(avatar,{naturalWidth:1128,naturalHeight:1394});
    const previous=footingParts(d);
    for(const [i,part] of previous){
        control.enable(false);
        assert.deepEqual(core.getDrawableVertices(i),part.project(raw(i)));
        control.enable(true);
        const next=core.getDrawableVertices(i);
        if(part.kind==='Sock'){
            assert.deepEqual(next.slice(0,14*16),raw(i).slice(0,14*16));
            assert.notDeepEqual(next,raw(i));
        }else if(part.kind==='Ruffle')assert.deepEqual(next,part.project(raw(i)));
    }
    control.dispose();
    assert.equal(core.getDrawableVertices,raw);
    assert.deepEqual(d,source);
});
