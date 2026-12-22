import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import {ContinuityMemory,describe} from '../electron/ailis-continuity-memory.cjs';
import {validTurn,renderEvidence,DEFAULT,selectContinuity} from '../electron/ailis-continuity-retrieval.cjs';
import {history,roles} from '../scripts/galgame-rsi/continuity/histories.cjs';
import {evolve} from '../scripts/galgame-rsi/continuity/evolve.cjs';
function setup(t){
    const base=fs.mkdtempSync(path.join(os.tmpdir(),'ailis-continuity-'));
    const opened=[];
    t.after(()=>{
        for(const m of opened)m.close();
        fs.rmSync(base,{recursive:true,force:true});
    });
    return (card=roles[0],sub='one')=>{
        const store=new ContinuityMemory({rootDir:path.join(base,sub),workspaceRoot:base,card});
        opened.push(store);
        return store;
    };
}
const probe=(m,message)=>m.getContextSources({message,contextMode:'unified',sessionId:'new'});
test('evicted evidence reopens with attribution and stays forgotten across new sessions',async t=>{
    const boot=setup(t);
    let m=boot();
    const first=await m.recordTurnAsync({userMessage:'一号灯塔藏着海蓝色杯垫。',assistantMessage:'我猜也许是绿色。'});
    for(const r of history(0))m.addTurnToState(m.buildTurnEvent(r));
    m.persist('fixture');m.close();
    m=boot();
    assert.equal(m.state.events.length,500);
    assert.equal(m.eventsForRecall().length,561);
    const c=probe(m,'一号灯塔藏着什么？');
    assert.ok(c.relevantMemoryRefs.includes(first.event.id));
    assert.match(c.relevantMemoriesText,/陆川.*海蓝色杯垫.*林禾.*我猜/);
    assert.equal(m.forgetMemory({id:first.event.id}).ok,true);
    m.close();
    m=boot();
    assert.doesNotMatch(probe(m,'一号灯塔藏着什么？').relevantMemoriesText,/海蓝色杯垫/);
    assert.ok(!m.eventsForRecall().some(e=>e.id===first.event.id));
    m.clearMemory();m.close();
    m=boot();
    assert.equal(m.eventsForRecall().length,0);
    assert.equal(probe(m,'抽屉').relevantMemoriesText,'');
    assert.equal(probe(m,'你是谁').personaText,describe(roles[0]));
});
test('identity stays separate and cannot be overwritten by normal block updates',t=>{
    const boot=setup(t);
    const a=boot();
    assert.equal(a.updateBlock('persona','另一个人').ok,false);
    a.recordTurn({userMessage:'我猜我们是恋人。',assistantMessage:'只是朋友。'});
    assert.equal(probe(a,'你是谁').personaText,describe(roles[0]));
    a.close();
    assert.throws(()=>boot(roles[1]),/separate/);
    const b=boot(roles[1],'two');
    assert.equal(probe(b,'你是谁').relevantMemoriesText,'');
    assert.equal(probe(b,'你是谁').personaText,describe(roles[1]));
});
test('no failed/task episodes, no feedback on absent evidence, budgeted visible refs',()=>{
    const x={id:'ok',userText:'手表',assistantText:'手表',sessionId:'personal'};
    assert.equal(validTurn({...x,sessionId:'t:task-agent:id'}),false);
    assert.equal(validTurn({...x,resultStatus:'failed'}),false);
    assert.deepEqual(selectContinuity([],'未见',[],DEFAULT),[]);
    const {refs,text}=renderEvidence([x,{...x,id:'long',userText:'a'.repeat(3000)}],[0,1],roles[0]);
    assert.deepEqual(refs,['ok']);
    assert.ok(text.length<2500);
});
test('evolution accepts only per-question non-regression',()=>{
    const {start,best}=evolve(()=>{});
    assert.ok(best.trace.every((r,i)=>r.hits>=start.trace[i].hits));
    assert.ok(best.full>=start.full);
});
