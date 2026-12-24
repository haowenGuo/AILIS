import {compileBoard} from './r12-touch-boards.js';

// Key times are fractions of the phrase. fitFootwork calibrates each shoe rig.
const steps = {
    F4:{
        lift:[.21,0,.326,.27,.42,.14,.57,.12,.71,0],
        reach:[.215,0,.395,103,.57,106,.742,0],
        roll:[.225,0,.394,4.6,.575,3.2,.708,0],
        dip:[.08,0,.235,.28,.398,.08,.636,.11,.733,.23,.913,0],
        sway:[.08,0,.23,-.65,.54,-.56,.764,.09,.932,0]
    },
    footFlick: {
        lift: [.27,0,.38,.47,.49,1.12,.56,.94,.71,0],
        reach: [.35,0,.5,104,.63,63,.71,0],
        roll: [.26,0,.39,-2,.5,4.3,.63,1,.72,0],
        dip: [.12,0,.23,.29,.41,0,.66,0,.73,.19,.88,0]
    },
    tickle: {
        lift: [.2,0,.314,1,.44,.84,.54,.96,.73,0],
        roll: [.2,0,.32,-4,.44,1,.55,-3,.7,0],
        dip: [.1,0,.215,.24,.31,0,.66,0,.748,.22,.85,0]
    },
    toe: {
        // The second phrase is the smile after the foot has landed.
        lift: [.12,0,.21,.43,.28,0,.305,0,.369,.32,.445,0],
        roll: [.105,0,.23,-3.3,.295,-1.6,.38,-3,.47,0],
        dip: [.21,0,.288,.16,.36,0,.454,.21,.55,0]
    },
};

export function choreographSteps(score,item) {
    const {zone,story,side}=item.play;
    const step=zone==='shoes' && steps[story[0].accent];
    if(!step)return score;
    const left=side==='L', direction=left?-1:1;
    const keys=(points,fn=x=>x)=>points.map((x,i)=>i%2 ? fn(x) : score.seconds*x);
    const lift=step.lift;
    const body={
        TouchSkip:keys(lift,h=>.78*Math.max(0,left?h:-h)),
        TouchLift:keys(lift,h=>.52*Math.max(0,left?-h:h)),
        TouchDip:keys(step.dip),
        KneeL:keys(step.dip,h=>h*.62),KneeR:keys(step.dip,h=>h*.62),
        AnkleL:[0,0],AnkleR:[0,0]
    };
    // TouchStep is asymmetric. Give the painted shoe a lateral destination
    // independent of the native left Skip / right Lift arc.
    for(const s of ['L','R']){
        const lead=(s==='L')===left;
        const outward=s==='L'?-1:1;
        body['TouchTravel'+s]=lead && step.reach ? keys(step.reach,x=>direction*x)
            : keys(lift,h=>Math.max(0,lead?h:-h)*outward*32);
    }
    if(step.roll)body[left?'AnkleL':'AnkleR']=keys(step.roll,r=>-direction*r);
    if(step.sway)body.Weight=keys(step.sway,v=>direction*v);
    const tracks=new Map(score.curves.map(c=>[c.Id,c]));
    const curves=compileBoard({duration:score.seconds,curves:[]},{seconds:score.seconds,hands:{},body});
    for(const c of curves){
        if(Object.hasOwn(body,c.Id.slice(5)))tracks.set(c.Id,c);
    }
    return {...score,curves:[...tracks.values()]};
}
