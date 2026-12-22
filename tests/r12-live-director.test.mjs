import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {direct} from '../scripts/r12-touch-rig/director/direction.mjs';
import {makeLiveHandler} from '../scripts/r12-touch-rig/director/live.mjs';

const beat=(text,performance)=>({text,emotion:'shy',motion:'none',intensity:.6,performance});
const plan=[beat('前半句。',{leftHand:'招手'}),beat('后半句。',{hands:'比心'})];
const settings=async()=>({provider:'deepseek'});
const mockPlan=beats=>({ok:true,content:JSON.stringify({beats})});
test('chat sends only the completed assistant line to the existing speech path',async()=>{
    const calls=[];
    const controller=new AbortController();
    const result=await direct({mode:'chat',text:'这是测试问题。'},controller.signal,{settings,invoke:async(_,req)=>{
        calls.push(req);
        return calls.length===1?{ok:true,content:'前半句。后半句。'}:mockPlan(plan);
    }});
    assert.equal(calls.length,2);
    assert.deepEqual(calls[0].messages[1],{role:'user',content:'这是测试问题。'});
    assert.deepEqual(calls[1].messages[1],{role:'assistant',content:result.answer});
    assert.ok(!JSON.stringify(calls[1].messages).includes('这是测试问题。'));
    assert.match(calls[1].messages[0].content,/轻轻贴脸/);
    for(const req of calls){
        assert.deepEqual(req.tools,[]);assert.equal(req.abortSignal,controller.signal);
        assert.equal(req.recordMemory,false);assert.equal(req.includeAilisMemory,false);
    }
    assert.deepEqual(result.beats,plan);
});
test('one speech call for supplied text; invalid combinations are reported, not reinterpreted',async()=>{
    let calls=0;
    const result=await direct({mode:'line',text:'一。二。'},new AbortController().signal,{
        settings,invoke:async()=>{
            calls++;
            return mockPlan([beat('一。',{hands:'比心',rightHand:'招手'}),beat('二。',{hands:'轻轻贴脸'})]);
        }
    });
    assert.equal(calls,1);assert.deepEqual(result.warnings,[{beat:0,reason:'hand_conflict'}]);
    assert.equal(result.beats[0].performance,undefined);
    assert.deepEqual(result.beats[1].performance,{hands:'轻轻贴脸'});
});
test('errors do not echo provider details; invalid or cancelled input does not call it',async()=>{
    const ctrl=new AbortController();
    let calls=0;
    const deps={settings,invoke:async()=>{calls++;return {ok:false,status:401,error:'sensitive'}}};
    await assert.rejects(direct({mode:'line',text:'台词'},ctrl.signal,deps),e=>e.status===502&&!e.message.includes('sensitive'));
    await assert.rejects(direct({mode:'other',text:'台词'},ctrl.signal,deps));
    await assert.rejects(direct({mode:'line',text:'a'.repeat(801)},ctrl.signal,deps));
    ctrl.abort();
    await assert.rejects(direct({mode:'line',text:'台词'},ctrl.signal,deps),{name:'AbortError'});
    assert.equal(calls,1);
});
test('trial route requires same origin, no configuration fields, synthesizes text only',async t=>{
    const server=createServer();
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    t.after(()=>server.close());
    const host='127.0.0.1:'+server.address().port,url='http://'+host;
    const headers={'content-type':'application/json','x-ailis-trial':'1',origin:url,'sec-fetch-site':'same-origin'};
    let calls=0,received;
    server.on('request',makeLiveHandler(host,{generate:async()=>{calls++;return {beats:plan}},voice:async lines=>{received=lines;return ['a','b']}}));
    const post=(h,data)=>fetch(url,{method:'POST',headers:h,body:JSON.stringify(data)});
    assert.equal((await post({...headers,origin:'https://example.com'},{})).status,403);
    assert.equal((await post(headers,{mode:'chat',text:'一',baseUrl:'https://example.com'})).status,400);
    assert.equal((await post(headers,{mode:'line',text:'前半句。后半句。'})).status,200);
    assert.equal(calls,1);assert.deepEqual(received,['前半句。','后半句。']);
});
