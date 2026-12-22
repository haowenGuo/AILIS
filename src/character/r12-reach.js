import {reachScores as originalScores} from './r12-reach-scores.js';
import {pettingScores} from './r12-petting-scores.js';

import {shyStories} from './r12-shy-stories.js';
import {variations} from './r12-petting-variations.js';

// Five distinct side-sensitive reactions precede the legacy rotation.
export const reachScores = {...pettingScores, ...variations, ...originalScores,...shyStories};

// All touch scores use shoulder elevation, two depth angles and wrist
// flexion. No elbow-to-wrist stretch keys. X is measured toward screen right;
// the right arm uses the mirrored angle basis. See Reach.java for the matching
// clavicle and pinned sleeve deformation.
const rad=Math.PI/180;
const clamp=v=>Math.max(0,Math.min(1,v));
const smooth=v=>{const x=clamp(v);return x*x*(3-2*x);};
export const usesReach = id => Object.hasOwn(reachScores,id);
export const reachIds = ['L','R'].flatMap(s=>['Raise','Sleeve','Shrug','Tuck','Cuff','Near','DepthX','DepthY',
    'BicepX','BicepY','EdgeX','EdgeY','Curl','Hinge','Carpal'].map(k=>'ParamTouch'+k+s));

// In R12 the elbow is 220/229 units from the cuff. The rest forearms
// already point slightly towards the viewer. The upper arm can turn toward
// camera under the puff but its proximal end remains attached to the sleeve.
export function reachArm(side,keys,seconds,spline,tip){
    const left=side==='L',sign=left?1:-1;
    const upper=Math.atan2(left?206:215,-78)/rad;
    const fore=Math.atan2(left?201:199,left?-148:-126)/rad;
    const radius=Math.hypot(left?148:126,left?201:199);
    const neutral=[0,0,Math.acos(.94)/rad,fore,Math.acos(radius/292)/rad,150-fore,0,0];
    const path=[[.16,...neutral,0],...keys.map(k=>k.length===9?[...k,0]:k),[seconds-.12,...neutral,0]];
    return (t,set)=>{
        const [raise,shrug,depthU,bearing,depthF,flex,curl,roll]=neutral.map((_,i)=>spline(path,t,i+1));
        const lengthU=Math.cos(depthU*rad)/.94;
        const lengthF=292*Math.cos(depthF*rad)/radius;
        // Rotate each chain in the torso basis. The cap already inherits
        // the chest rotation, so its local elevation does not include tip.
        const composed=sign*4.6*spline(tip,t,1);
        const put=(id,v)=>set('Touch'+id+side,Math.abs(v)<1e-10?0:v);
        put('Raise',(raise+composed)/120);
        put('Sleeve',raise/120);
        put('Shrug',shrug);
        const tuck=spline(path,t,9);
        put('Tuck',tuck);
        put('Cuff',tuck);
        // Finish the depth handoff before the elbow crosses the side seam.
        put('Near',smooth((tuck-.08)/.36));
        put('Curl',curl);
        const active=smooth((t-.16)/.29)*smooth((seconds-.12-t)/.29);
        put('Hinge',active*Math.sin((bearing-upper-raise)*rad)*Math.min(1,lengthU*1.35));
        put('Carpal',active*Math.min(1,Math.max(-1,flex/40)));
        // Longitudinal foreshortening and transverse volume are separate.
        // A turning palm narrows across its back, never along the fingers.
        function frame(k,degrees,ratio,width,transverse){
            const a=sign*degrees*rad,c=Math.cos(a),s=Math.sin(a);
            set('Arc'+k+'C'+side,(c-1)/2);
            set('Arc'+k+'S'+side,s);
            if(k!=='H'){
                set('Arc'+k+'K'+side,(ratio-1)*c);
                set('Arc'+k+'T'+side,(ratio-1)*s);
            }
            const b=a+(left?transverse:180-transverse)*rad;
            const key=k==='U'?'Bicep':k==='F'?'Depth':'Edge';
            put(key+'X',-Math.sin(b)*width);
            put(key+'Y', Math.cos(b)*width);
        }
        frame('U',raise+composed,lengthU,.20*(1-lengthU),upper);
        frame('F',bearing-fore+composed,lengthF,.22*(1-lengthF),fore);
        frame('H',bearing+flex-150+composed,1,-.34*roll,150);
    };
}

// Register hand paintings at the narrowest face of a rolling wrist.
// Sample just one silhouette, including on subframes and interrupted returns.
export const switchPalm = id => /^ParamTouch(Hide|Joined|Ink|Heart|Drape|Fist|Open|Pinky|Point|Offer|Cover|Pinch)[LR]$/.test(id);
export const switchArt = id => switchPalm(id) || id === 'ParamTouchBackStep' || id === 'ParamTouchRearPalm';
