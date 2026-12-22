'use strict';
const {AILISMemoryRuntime}=require('./ailis-memory-store.cjs');

// Opt-in for a dedicated fictional archive. No writes to the user's profile.
// Project at *read* time: reopening a blank block otherwise restores the default,
// and a curated relationship or affinity can also be appended separately.
class StorySession extends AILISMemoryRuntime {
    constructor({sessionId,roleCard,workspaceRoot,rootDir}){
        if(!sessionId?.trim()||!roleCard?.trim()||!workspaceRoot||!rootDir)throw Error('Missing story scope');
        super({workspaceRoot,rootDir,rsiRetrievalEnabled:true});
        this.storySession=sessionId;
        this.roleCard=roleCard;
        this.assertScope(sessionId);
    }
    assertScope(sessionId){
        if(!this.loaded||sessionId!==this.storySession||this.state.blocks.persona.value!==this.roleCard||
            this.state.events.some(e=>e.sessionId!==sessionId))throw Error('Story archive mismatch');
    }
    buildTurnEvent(turn){
        this.assertScope(turn?.sessionId);
        return super.buildTurnEvent(turn);
    }
    getContextSources(params={}){
        this.assertScope(params.sessionId);
        const base=super.getContextSources(params);
        return {...base,userText:'',userRefs:[],projectText:'',projectRefs:[],secretIndexText:'',secretRefs:[],
            relationshipText:'',relationshipRefs:[],affinityText:'',hierarchyText:''};
    }
}
module.exports={StorySession};
