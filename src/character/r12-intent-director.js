import {validIntent, validPerformance} from '../../electron/r12-performance.mjs';
import {directedPeak} from './r12-performance-composer.js';
import {takes} from './r12-intent-poses.js';

// Only semantic tags are retained. Never use the text of a reply to choose a pose.
const peakTimes = new WeakMap();
function peak(pose) {
    if(!peakTimes.has(pose))peakTimes.set(pose,directedPeak(pose));
    return peakTimes.get(pose);
}
const energy=[.18,.37,.53,.7,.9];
function signature(pose) {
    return {hands:[pose.hands,pose.leftHand,pose.rightHand].filter(Boolean),
        head:pose.head,body:pose.body,rhythm:pose.rhythm,style:pose.style};
}
const sharesHand=(a,b)=>a.hands.some(name=>b.hands.includes(name));
const fixedHands={Welcome:'招手',FarewellWave:'招手',Present:'摊掌',Cheer:'举拳欢呼',SoftCheer:'举拳'};
const fixedHead={Agree:'点头',Decline:'摇头'};

export class IntentDirector {
    constructor(random=Math.random) {
        this.random=random;
        this.history=[];
        // Global motor continuity and per-intent variety have different clocks.
        // A greeting shouldn't become "new" after eight unrelated speech cues.
        this.recentTakes=new Map();
    }
    reset() {
        this.history.length=0;
        this.recentTakes.clear();
    }
    resolve(beat,{joined=false,duration,hasNext=false,exclude}={}) {
        // The model's direct channel never goes through the sampler.
        if(!validIntent(beat.intent)||beat.performance||beat.motion!=='none')return beat;
        const previous=this.history[0], recent=this.history.slice(0,3);
        const strength=Number.isFinite(beat.intensity)?beat.intensity:.5;
        const seconds=Number.isFinite(duration)&&duration>0?duration:Infinity;
        const options=[];
        for(const [index,[name,pose,armDetail]] of takes[beat.intent].entries()){
            if(armDetail && !joined)continue;
            if(!validPerformance(pose,{painted:joined,emotion:beat.emotion}))continue;
            const key=beat.intent+'/'+name, part=signature(pose);
            if(armDetail)part.hands.push(armDetail);
            // Never rush a contact pose through a short interjection. The final
            // beat may finish after the audio, but its emphasis should still fit.
            const handoff=previous?.hands.length && part.hands.length ? .22 : 0;
            if(part.hands.length && peak(pose)+handoff>seconds+(hasNext?0:.55))continue;
            let weight=1/(1+8*(energy[index]-strength)**2);
            if(recent.some(h=>sharesHand(h,part)))weight*=.25;
            if(part.head && recent.some(h=>h.head===part.head))weight*=.4;
            if(part.body && recent.some(h=>h.body===part.body))weight*=.55;
            if(part.rhythm && recent.some(h=>h.rhythm===part.rhythm))weight*=.6;
            if(part.style && previous?.style===part.style)weight*=.65;
            if(previous && !handoff)weight*=1.2;
            options.push({pose,name,key,weight,armDetail});
        }
        if(!options.length)return beat;
        // A manual re-take avoids this segment's old choice, which need not
        // be the last gesture when the reply contains multiple segments.
        let pool=options.length>1?options.filter(o=>o.name!==exclude):options;
        if(pool.length>1)pool=pool.filter(o=>o.key!==previous?.key);
        // Only rank feasible alternatives. Prefer a take not heard in the last
        // two rotations, then favor rarer and less recent takes within the pool.
        const played=this.recentTakes.get(beat.intent);
        if(played && pool.length>1){
            const fresh=pool.filter(o=>!played.includes(o.name));
            if(fresh.length)pool=fresh;
            else for(const option of pool){
                const uses=played.filter(name=>name===option.name).length;
                const age=played.indexOf(option.name); // newest first
                option.weight*=(1+age/played.length)/(uses*uses);
            }
        }
        let draw=this.random()*pool.reduce((sum,o)=>sum+o.weight,0);
        const choice=pool.find(o=>(draw-=o.weight)<0)??pool.at(-1);
        return {...beat,variant:choice.name,performance:{...choice.pose},
            ...(choice.armDetail?{armDetail:choice.armDetail}:{})};
    }
    // Called once at a real onset, never while synthesizing or rehearsing a replay.
    remember(beat) {
        const {performance,variant,intent,motion}=beat;
        if(!performance&&(!motion||motion==='none'))return;
        const pose=performance??{hands:fixedHands[motion],head:fixedHead[motion]};
        const part=signature(pose);
        if(beat.armDetail)part.hands.push(beat.armDetail);
        this.history.unshift({...part,key:variant?intent+'/'+variant:undefined});
        if(this.history.length>8)this.history.pop();
        if(performance && validIntent(intent) && takes[intent].some(([name])=>name===variant)){
            const played=this.recentTakes.get(intent)??[];
            played.unshift(variant);
            if(played.length>takes[intent].length*2)played.pop();
            this.recentTakes.set(intent,played);
        }
    }
}
