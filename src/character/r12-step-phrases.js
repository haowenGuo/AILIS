import {compileBoard} from './r12-touch-boards.js';

// Keys are fractions of the phrase, not playback speeds. Positive clearance
// belongs to the leading foot, negative to the other. Leave a double-support
// interval between steps; fitFootwork calibrates the two different shoe rigs.
const steps = {
    footFlick: {
        lift: [.27,0,.38,.47,.49,1.12,.56,.94,.71,0],
        reach: [.35,0,.5,104,.63,63,.71,0],
        roll: [.26,0,.39,-2,.5,4.3,.63,1,.72,0],
        dip: [.12,0,.23,.29,.41,0,.66,0,.73,.19,.88,0]
    },
    tapRush: {
        lift: [.2,0,.267,.52,.34,0,.36,0,.43,-.55,.5,0,.52,0,.585,.65,.66,0],
        dip: [.12,0,.19,.19,.27,.03,.35,.23,.43,.04,.51,.26,.59,.02,.69,.3,.81,0]
    },
    skate: {
        lift: [.18,0,.29,.31,.45,.07,.52,0,.58,0,.68,-.34,.81,0],
        reach: [.18,0,.35,98,.45,120,.53,113,.71,32,.82,0],
        dip: [.08,0,.19,.34,.35,.08,.51,.33,.7,.11,.9,0],
        sway: [.1,0,.22,-.59,.47,.75,.62,.84,.85,0]
    },
    heelFreeze: {
        lift: [.22,0,.36,.68,.445,.36,.51,0],
        reach: [.28,0,.45,107,.53,112,.66,112,.82,0],
        roll: [.22,0,.35,-2,.465,5.5,.56,3.7,.66,3.7,.8,0],
        dip: [.09,0,.22,.21,.38,0,.52,.43,.61,.28,.69,.28,.88,0]
    },
    doubleDip: {
        dip: [.13,0,.31,.73,.47,.06,.63,.87,.83,0]
    },
    tickle: {
        lift: [.2,0,.314,1,.44,.84,.54,.96,.73,0],
        roll: [.2,0,.32,-4,.44,1,.55,-3,.7,0],
        dip: [.1,0,.215,.24,.31,0,.66,0,.748,.22,.85,0]
    },
    shuffle: {
        lift: [.19,0,.29,.42,.4,0,.46,0,.565,-.47,.69,0],
        reach: [.19,0,.32,90,.44,90,.6,18,.69,0],
        dip: [.1,0,.21,.19,.315,.08,.436,.27,.58,.07,.715,.18,.84,0]
    },
    toe: {
        // The second phrase is the smile after the foot has landed.
        lift: [.12,0,.21,.43,.28,0,.305,0,.369,.32,.445,0],
        roll: [.105,0,.23,-3.3,.295,-1.6,.38,-3,.47,0],
        dip: [.21,0,.288,.16,.36,0,.454,.21,.55,0]
    },
    retreat: {
        lift: [.18,0,.32,.62,.48,0,.62,0,.735,.39,.85,0],
        // Keep a gap between the painted heels when the trailing shoe lands.
        reach: [.18,0,.34,-22,.465,-29,.64,-29,.755,-14,.85,0],
        dip: [.12,0,.25,.12,.43,.35,.64,.31,.835,.08,.96,0],
        sway: [.05,0,.22,-.64,.5,.69,.62,.69,.74,-.48,.92,0]
    }
};

export function choreographSteps(score,item) {
    const {zone,story,side}=item.play;
    const retreat=item.id==='intent-委婉拒绝-退后半步';
    const step=retreat ? steps.retreat : zone==='shoes' && steps[story[0].accent];
    if(!step)return score;
    const left=retreat || side==='L', direction=left?-1:1;
    const keys=(points,fn=x=>x)=>points.map((x,i)=>i%2 ? fn(x) : score.seconds*x);
    const lift=step.lift??[0,0];
    const body={
        TouchSkip:keys(lift,h=>.78*Math.max(0,left?h:-h)),
        TouchLift:keys(lift,h=>.52*Math.max(0,left?-h:h)),
        TouchDip:keys(step.dip),
        KneeL:keys(step.dip,h=>h*.62),KneeR:keys(step.dip,h=>h*.62),
        AnkleL:[0,0],AnkleR:[0,0]
    };
    // TouchStep is asymmetric. Give the painted shoe a lateral destination
    // independent of the native left Skip / right Lift arc.
    if(step.lift){
        for(const s of ['L','R']){
            const lead=(s==='L')===left;
            const outward=s==='L'?-1:1;
            body['TouchTravel'+s]=lead && step.reach ? keys(step.reach,x=>outward*x)
                : keys(lift,h=>Math.max(0,lead?h:-h)*outward*32);
        }
    }
    if(step.roll)body[left?'AnkleL':'AnkleR']=keys(step.roll,r=>-direction*r);
    if(step.sway)body.Weight=keys(step.sway,v=>direction*v);
    const tracks=new Map(score.curves.map(c=>[c.Id,c]));
    for(const c of compileBoard({duration:score.seconds,curves:[]},{seconds:score.seconds,hands:{},body})){
        if(Object.hasOwn(body,c.Id.slice(5)))tracks.set(c.Id,c);
    }
    return {...score,curves:[...tracks.values()]};
}
