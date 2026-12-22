import {sampleOutline} from './palms.js';

// R12 texture_00: the hand left on screen is ApproachFingers (a rotated
// strip); the right is RaisedHandR. Each path goes from the inside of the
// wrist around the four projected tips and back along the trailing edge.
// The tucked thumb lies across the first span, not on a separate layer.
const leftHand=sampleOutline([
    [189,40,173,64,152,76,125,84,106,92,94,103,89,116,83,121],
    [83,121,81,117,81,104],
    [81,104,73,105,66,117,58,126,51,128],
    [51,128,56,114,58,101],
    [58,101,49,112,38,125,30,128,23,128],
    [23,128,35,106,43,89,52,78],
    [52,78,34,89,18,96,7,97,2,95],
    [2,95,19,82,42,63,67,48],
    [67,48,82,38,113,31],
    [113,31,140,19,159,10,169,3]
]);
const rightHand=sampleOutline([
    [15,42,30,65,52,80,79,90,101,106,107,121,113,126],
    [113,126,115,120,115,109],
    [115,109,123,110,130,124,137,131,142,132],
    [142,132,140,116,138,108],
    [138,108,145,119,156,132,163,134,166,133],
    [166,133,155,108,148,89],
    [148,89,164,100,176,105,185,102],
    [185,102,163,82,144,61,121,48],
    [121,48,109,39,81,29],
    [81,29,56,16,37,3]
]);

// Cross sections from the alpha contour, at 1/18 of the forearm length.
const sides=[
    [[21,21,23,24,25,27,30,31,33,36,37,39,40,41,42,42,40,39,36],
     [22,24,23,23,25,25,27,28,30,32,33,35,37,37,38,37,35,34,34]],
    [[18,19,20,21,23,25,27,28,31,32,33,36,37,37,38,38,37,36,33],
     [23,24,24,24,25,26,26,27,30,31,32,34,36,37,37,37,36,34,32]]
];
const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
const blend=(a,b,t)=>a+(b-a)*t;

// Keep the outgoing rest pose on its actual deformed skeleton. Both
// paintings use one polygon, so even isolated fingers have one outline.
export function handoff(t,left,native,pinW,pin){
    const weight=1-smooth((t-.074)/.055)*smooth((.941-t)/.055);
    if(!weight || native?.length!==(left?4410:308))return;
    const contour=(left?leftHand:rightHand).map(([x,y])=>{
        const dx=x-184,dy=y-19;
        const [X,Y]=left
            ?pin(native,62,34,(60-.8660254*dx+.5*dy)/310,(85-.5*dx-.8660254*dy)/170)
            :pin(native,13,10,x/186,y/136);
        return {x:X-pinW[0],y:Y-pinW[1],s:((left?1805:1607)+x)/2048,t:(1721+y)/4096};
    });
    return {weight,contour};
}

export function matchPalm(hand,pose){
    const {x,y,sign,spin,elbow,entry:{weight,contour}}=pose;
    const delta=spin-Math.atan2(sign*(x-elbow[0]),elbow[1]-y);
    const c=Math.cos(delta),s=sign*Math.sin(delta);
    const ax=sign*Math.cos(spin),ay=Math.sin(spin);
    for(let i=0;i<hand.length;i++){
        const p=hand[i],a=contour[i];
        // Preserve longitudinal spacing as the wrist connects. Blending
        // several samples into the pin itself makes a kink at the heel.
        const distance=Math.min(i,hand.length-1-i);
        const wrist=1-smooth(distance/5);
        const edge=i<hand.length/2?-21.6:21.6;
        const run=distance*10;
        const dx=blend(a.x*c-a.y*s,ax*edge+sign*ay*run,wrist);
        const dy=blend(a.x*s+a.y*c,ay*edge-sign*ax*run,wrist);
        p.x=blend(p.x,x+dx,weight);
        p.y=blend(p.y,y+dy,weight);
        p.homeU=a.s;p.homeV=a.t;
    }
}

export function matchSection(a,b,row,sign,weight,dx,dy){
    const left=sign===1,profile=sides[left?0:1];
    // The first section is already shared with the two wrist points.
    const cx=(a.x+b.x)/2,cy=(a.y+b.y)/2;
    const z=row/18,ax=left?148:-126,ay=left?-201:-199,len=Math.hypot(ax,ay);
    for(let edge=0;edge<2;edge++){
        const p=edge?b:a,r=(edge?1:-1)*blend(21.6,profile[edge][row],smooth(row/4));
        if(row>0){
            p.x=blend(p.x,cx+dx*r,weight);
            p.y=blend(p.y,cy+dy*r,weight);
        }
        p.homeU=((left?251:626)+ax*z+sign*ay*r*.92/len)/2048;
        p.homeV=((left?1662:1659)+ay*z-sign*ax*r*.92/len)/4096;
    }
}
