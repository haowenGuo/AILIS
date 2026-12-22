'use strict';
const {memorySearchTokens}=require('./ailis-memory-lexical-retriever.cjs');
const {redactSecretLikeText}=require('./ailis-memory-store.cjs');
const DEFAULT=Object.freeze({recent:2,neighbors:1,follow:2,actorWeight:0.55,latest:0.35,slots:8});
function validTurn(e) {
    const task=[e.sessionId,e.source].some(s=>/task[-_]agent/i.test(s||''));
    return !!e.id&&!task&&(!e.resultStatus||e.resultStatus==='completed')&&!!(e.userText||e.assistantText);
}
const cache=new WeakMap();
const terms=t=>new Set(memorySearchTokens(t||''));
function entry(e){
    if(!cache.has(e)){
        const player=terms(e.userText),actor=terms(e.assistantText);
        cache.set(e,{player,actor,both:new Set([...player,...actor])});
    }
    return cache.get(e);
}
function selectContinuity(events,message,recentTurns,p=DEFAULT){
    if(!events.length)return [];
    const docs=events.map(entry);
    const freq=new Map();
    for(const {both} of docs)for(const s of both)freq.set(s,1+(freq.get(s)||0));
    const idf=t=>Math.log((docs.length+1)/(freq.get(t)||1))+0.15;
    const query=terms(message);
    const previous=terms(recentTurns.slice(-4).filter(m=>m.role==='user'&&m.content!==message)
        .map(m=>typeof m.content==='string'?m.content:'').join(' '));
    const shared=(s,d)=>{
        let n=0;
        for(const term of s)if(d.has(term))n+=idf(term);
        return n;
    };
    const ranked=docs.map((doc,i)=>{
        const w=shared(query,doc.player)+p.actorWeight*shared(query,doc.actor)+0.25*shared(previous,doc.both);
        return {i,w:w*(1+p.latest*(i+1)/docs.length)/Math.pow(doc.both.size+5,0.25)};
    }).filter(x=>x.w>0).sort((a,b)=>b.w-a.w||b.i-a.i);
    const picked=new Set();
    const add=i=>{
        if(i>=0&&i<events.length&&picked.size<p.slots)picked.add(i);
    };
    // Earlier statements, the nearby exchange, and what was said later are
    // independent evidence. No heuristic declares a fact true or superseded.
    for(const {i} of ranked.slice(0,3)) add(i);
    for(let n=1;n<=p.recent;n++)add(events.length-n);
    let linked=0;
    for(const {i} of ranked.slice(0,2)){
        if(linked>=p.follow)break;
        let best=-1,peak=0;
        for(let j=i+1;j<docs.length;j++){
            if(picked.has(j))continue;
            let w=0;
            for(const t of docs[i].both){
                if((freq.get(t)||0)>Math.max(3,docs.length*0.12))continue;
                if(docs[j].player.has(t))w+=idf(t);
            }
            w*=1+p.latest*(j+1)/docs.length;
            if(w>0&&w>=peak){peak=w;best=j;}
        }
        if(best>=0){add(best);linked++;}
    }
    for(const {i} of ranked.slice(0,p.neighbors)){
        for(const j of [i+1,i-1])if(events[j]?.sessionId===events[i].sessionId)add(j);
    }
    for(const {i} of ranked)add(i);
    return [...picked];
}
function renderEvidence(events,picked,card){
    const clean=t=>redactSecretLikeText(t).replaceAll('<','＜').replaceAll('>','＞');
    const selected=[];
    let left=2400;
    for(const i of picked){
        const e=events[i];
        const line='['+(i+1)+'] '+JSON.stringify({[card.player]:clean(e.userText),[card.character]:clean(e.assistantText)});
        if(line.length+1>left)continue;
        left-=line.length+1;
        selected.push({id:e.id,i,line});
    }
    selected.sort((a,b)=>a.i-b.i);
    const text=selected.length?['过往原话，序号由早到晚；不同人的陈述不等于双方确认的事实。',
        ...selected.map(s=>s.line)].join('\n'):'';
    return {text,refs:selected.map(s=>s.id)};
}
module.exports={DEFAULT,validTurn,selectContinuity,renderEvidence};
