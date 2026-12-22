'use strict';
// Opt-in memoryRuntime for a dedicated fictional continuity, never the desktop profile.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {AILISMemoryRuntime}=require('./ailis-memory-store.cjs');
const {selectContinuity,renderEvidence,validTurn,DEFAULT}=require('./ailis-continuity-retrieval.cjs');

function validateCard(card) {
    for(const field of ['character','player','persona','relationship']){
        if(typeof card?.[field]!=='string'||!card[field].trim()||/[<>\u0000]/.test(card[field])||
            card[field].length>({character:32,player:32,persona:1200,relationship:500})[field])
            throw Error('Invalid continuity field: '+field);
    }
    if(card.player.trim()===card.character.trim())throw Error('Ambiguous actor identity');
    return Object.freeze({character:card.character,player:card.player,persona:card.persona,relationship:card.relationship});
}
function describe(card) {
    return ['当前角色：'+card.character+'。对话者：'+card.player+'。',card.persona,
        '初始关系：'+card.relationship].join('\n');
}
class ContinuityMemory extends AILISMemoryRuntime {
    constructor({rootDir,workspaceRoot,card,policy=DEFAULT}) {
        const config=validateCard(card);
        const dir=path.resolve(rootDir);
        const stamp=path.join(dir,'continuity.id');
        const id=createHash('sha256').update(JSON.stringify(config)).digest('hex');
        if(!fs.existsSync(dir))fs.mkdirSync(dir,{recursive:true});
        if(fs.readdirSync(dir).length===0)fs.writeFileSync(stamp,id,{flag:'wx'});
        if(!fs.existsSync(stamp)||fs.readFileSync(stamp,'utf8')!==id)throw Error('Use a separate continuity directory');
        const {DatabaseSync}=require('node:sqlite');
        super({workspaceRoot,rootDir:dir,rsiRetrievalEnabled:true});
        if(!this.loaded)throw Error('Cannot load continuity memory');
        this.card=config;
        this.policy=Object.freeze({...policy});
        this.archive=new DatabaseSync(path.join(dir,'episodes.sqlite'));
        this.archive.exec('CREATE TABLE IF NOT EXISTS episodes (id TEXT UNIQUE NOT NULL, data TEXT NOT NULL)');
        this.insert=this.archive.prepare('INSERT OR IGNORE INTO episodes(id,data) VALUES (?,?)');
        this.drop=this.archive.prepare('DELETE FROM episodes WHERE id=?');
        this.old=this.archive.prepare('SELECT data FROM episodes ORDER BY rowid').all().map(x=>JSON.parse(x.data));
        this.oldIds=new Set(this.old.map(e=>e.id));
        this.diagnostics=null;
        if(this.state.blocks.persona.value!==describe(config))super.updateBlock('persona',describe(config));
    }
    addTurnToState(event){
        // Mirror only rows leaving the standard window. Never re-index the raw ledger:
        // it can contain previously forgotten turns. During recovery a duplicate is
        // harmless: the live window wins and forget removes both copies.
        const head=this.state.events[0];
        super.addTurnToState(event);
        if(head && head!==this.state.events[0] && validTurn(head) && !this.oldIds.has(head.id)){
            this.insert.run(head.id,JSON.stringify(head));
            this.old.push(head);
            this.oldIds.add(head.id);
        }
    }
    eventsForRecall(){
        const ids=new Set(this.state.events.map(e=>e.id));
        return this.old.filter(e=>!ids.has(e.id)).concat(this.state.events.filter(validTurn));
    }
    forgetMemory(request={}) {
        const id=String(request.id||request.key||'').trim();
        if(request.type==='block' && id==='persona')return {ok:false,status:'pinned_definition'};
        const archived=(request.type||'event')==='event' && this.oldIds.has(id);
        if(archived){
            this.drop.run(id);
            this.old=this.old.filter(e=>e.id!==id);
            this.oldIds.delete(id);
        }
        this.diagnostics=null;
        const result=super.forgetMemory(request);
        return archived?{ok:true,status:'deleted'}:result;
    }
    clearMemory(options){
        this.archive.exec('DELETE FROM episodes');
        this.old=[];
        this.oldIds.clear();
        this.diagnostics=null;
        const result=super.clearMemory(options);
        super.updateBlock('persona',describe(this.card));
        return result;
    }
    updateBlock(key,value) {
        if(String(key).trim()==='persona')return {ok:false,status:'pinned_definition'};
        return super.updateBlock(key,value);
    }
    close(){this.archive?.close();this.archive=null;}
    getContextSources(params={}){
        const base=super.getContextSources(params);
        if(params.contextMode!=='unified')return base;
        const start=performance.now();
        const events=this.eventsForRecall();
        const picked=selectContinuity(events,params.message||'',params.messageHistory||[],this.policy);
        const {text,refs}=renderEvidence(events,picked,this.card);
        this.diagnostics={strategy:'continuity-v1',corpusEventCount:events.length,
            archivedCount:this.old.length,returnedCount:refs.length,
            archivedHits:refs.filter(id=>this.oldIds.has(id)).length,elapsedMs:performance.now()-start};
        this.lastUnifiedRetrieval=this.diagnostics;
        return {...base,personaText:describe(this.card),userText:'',relationshipText:'',projectText:'',
            hierarchyText:'',affinityText:'',relevantMemoriesText:text,relevantMemoryRefs:refs,
            relevantMemoryCount:refs.length,memoryStrategy:this.diagnostics.strategy,
            memoryStrategyDiagnostics:this.diagnostics};
    }
}
module.exports={ContinuityMemory,validateCard,describe};
