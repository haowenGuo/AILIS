import {paintedHand} from '../../electron/r12-performance.mjs';
import {directHand, nestHands, brushApron, touchCheek} from './r12-hand-acting.js';

// Atlas numbers are native ArtMeshes, not a sprite player. A single mesh extends
// from elbow to fingertips, with depth applied only proximal to the carpus.
const soft=9, profile=11, half=12, fist=6, point=7;
const shapes={
    摊掌:[profile,half,8],
    举拳:[12,13,fist], 竖指:[12,13,point],
    揉脸:[1,2,13],
    指脸颊:[soft,1,15]
};
function shapeSequence(set,lo,hi) {
    const [enter,turn,hold]=set;
    const d=Math.min(.145,(hi-lo)*.095);
    return [[lo,enter],[lo+d,turn],[lo+2*d,hold],[hi-2*d,turn],[hi-d,enter],[hi,0]];
}
export function joinArms(spec,p,previous,armDetail) {
    spec.acting={pair:p.hands,L:p.leftHand,R:p.rightHand};
    spec.ink={};
    if(armDetail==='apron' && !p.hands && !p.leftHand && !p.rightHand){
        spec.acting.L='apron';
        return brushApron(spec);
    }
    if(p.hands===paintedHand)return touchCheek(spec,p.side==='右'?'R':'L');
    if(p.hands==='交叠裙前'){
        delete spec.body.GatherHands;
        return nestHands(spec);
    }
    for(const side of ['L','R']){
        const label=p.hands||p[side==='L'?'leftHand':'rightHand'];
        if(directHand(spec,side,label,p,previous))continue;
        if(!spec[side]?.length || !label)continue;
        const contact=spec.hands[side]?.[0];
        if(!contact)continue;
        const [,lo,hi]=contact;
        if(label==='捏裙角'){
            // Preserve the registered two-finger grip through physical contact.
            // Let the drawn palm approach the grip and uncurl after release.
            spec.ink[side]=[[lo-.12,soft],[lo-.045,1],[lo,0],[hi,1],[hi+.06,soft],[hi+.14,0]];
            continue;
        }
        const set=shapes[label];
        if(!set)continue;
        spec.hands[side]=[];
        spec.ink[side]=shapeSequence(set,lo-.11,hi+.10);
        // Painted grips already include finger curl and thumb opposition.
        // Spread the remaining angular correction along the carpal lattice.
        const bias=({摊掌:-28,竖指:-9,指脸颊:-2,
            揉脸:-6})[label]??0;
        spec[side]=spec[side].map(([t,a,b,c,f,z,flex,...tail])=>{
            const gain=Math.max(0,Math.min(1,(t-lo)/.32,(hi-t)/.32));
            const k=flex+bias*gain;
            // The new fingertips extend farther than the old cutouts. Move
            // the elbow in depth, not the eye or the size of the hand.
            const near=Math.max(0,Math.min(1,(-f-30)/35))*gain;
            if(label==='揉脸'){
                c-=near*3;z+=near*6;f+=near*4;
            }else if(label==='指脸颊'){
                f+=near*6;z-=near*4;
            }
            // Let the upper arm rest closer to the rib cage on the way
            // up. Preserve the registered endpoint of the cheek tap.
            const lift=a>0 ? a*(.56+.44*near) : a;
            return [t,lift,b,c,f,z,32*Math.tanh(k/32),...tail];
        });
    }
}
