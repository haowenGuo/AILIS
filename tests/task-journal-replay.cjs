// Synthetic cold replay, no existing user files or model access.
// node --expose-gc tests/task-journal-replay.cjs
const {AILISTaskInteraction} = require('../electron/ailis-task-interaction.cjs');
const {EventEmitter} = require('node:events');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ailis-journal-replay-'));
const catalog='__task_interaction_sessions_v1__';
const file=id=>path.join(dir, createHash('sha256').update(id).digest('hex')+'.jsonl');
const list=[];
const totals={};
const host=()=>new AILISTaskInteraction({rootDir:dir,gateway:new EventEmitter()});
function seed(id, count){
    let bytes=0;
    const text='消息和结果。'.repeat(160);
    const fd=fs.openSync(file(id),'wx');
    try {
        for(let i=0;i<count;i++){
            const line=JSON.stringify({type:'run.add',sessionId:id,seq:i+1,
                run:{id:'r'+i,startedAt:i+1,status:'completed',items:[
                    {id:'q',kind:'user',text:'问题'+i},{id:'a',kind:'assistant',text}]}})+'\n';
            fs.writeFileSync(fd,line);bytes+=Buffer.byteLength(line);
        }
    } finally {fs.closeSync(fd);}
    list.push(JSON.stringify({type:'session.select',sessionId:catalog,seq:list.length+1,targetSessionId:id}));
    return bytes;
}
async function measure(key,fn){
    global.gc?.();
    let last=performance.now(), gap=0;
    const start=last;
    const beat=()=>{const now=performance.now();gap=Math.max(gap,now-last);last=now;};
    const timer=setInterval(beat,2);
    try { await fn(); } finally {clearInterval(timer);}
    beat();
    (totals[key]??=[]).push([last-start,gap]);
}
async function compare(){
    let bytes=seed('long',4000);
    for(let i=0;i<10;i++) bytes+=seed('s'+i,500);
    fs.writeFileSync(file(catalog),list.join('\n')+'\n');
    console.log('journal bytes',bytes);
    let reference;
    for(const sync of [true,false,false,true,true,false]){
        const h=host();
        try {
            await measure(sync?'openSync':'openAsync',async()=>{
                if(!sync) await h.prepare('long');
                assert.equal(h.snapshotForIPC('long').runs.length,4000);
            });
            await measure(sync?'listSync':'listAsync',async()=>{
                const result=sync?h.sessionList():await h.sessionListForIPC();
                reference??=result;
                assert.deepEqual(result,reference);
                if(!sync) assert.equal(h.sessions.size,2);
            });
        } finally { h.dispose(); }
    }
    for (const [key,rows] of Object.entries(totals)){
        console.log(key,'elapsed/maxGap ms',rows.map(row=>row.map(v=>+v.toFixed(2))));
    }
}
compare().finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
