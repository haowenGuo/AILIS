'use strict';
const {ContinuityMemory}=require('./ailis-continuity-memory.cjs');
const {redactSecretLikeText}=require('./ailis-memory-store.cjs');
// Alternative evidence projection. Never infer speakers from the words in quotes.
function attributed(events,refs,card,style){
    const byId=new Map(events.map((event,i)=>[event.id,{event,n:i+1}]));
    const quote=t=>JSON.stringify(redactSecretLikeText(t).replaceAll('<','＜').replaceAll('>','＞'));
    const {player,character}=card;
    const rows=refs.map(id=>byId.get(id));
    const forward=style==='chronological';
    if(!forward)rows.reverse();
    const parts=['当下说话者：'+character+'（你）；与你对话的人：'+player+'。历史对话按'+(forward?'从早到晚':'从晚到早')+'排列。'];
    const who='对方'+player+'说（原话中的我指'+player+'）：';
    const me='你当时的回答（原话中的我指'+character+'）：';
    for(const {n,event:e} of rows){
        parts.push('第'+n+'轮');
        if(e.userText)parts.push(who+quote(e.userText));
        if(e.assistantText)parts.push(me+quote(e.assistantText));
    }
    return parts.join('\n');
}
class AttributedMemory extends ContinuityMemory {
    getContextSources(params={}){
        const base=super.getContextSources(params);
        if(params.contextMode!=='unified'||!base.relevantMemoryRefs.length)return base;
        const text=attributed(this.eventsForRecall(),base.relevantMemoryRefs,this.card,this.policy.order);
        if(text.length<=4000)base.relevantMemoriesText=text;
        return base;
    }
}
module.exports={AttributedMemory,attributed};
