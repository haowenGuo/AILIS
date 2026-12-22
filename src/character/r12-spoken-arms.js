// Independent speech gestures, in reachArm's mirrored shoulder basis.
// t, elevation, shrug, upper depth, forearm bearing/depth, wrist, curl, roll, tuck.
// Turn edge-on at .53 / 2.73 to swap the painted palm. The elbow stays below
// the sleeve and the forearm comes toward the viewer before bending up.
const lift = [
    [.32,2,.03,23,107,43,14,.17,.28],
    [.53,7,.11,30,57,61,-3,.52,1],
    [.73,11,.18,37,-4,64,-21,.54,.43],
];
const lower = [
    [2.52,10,.14,34,-1,62,-10,.44,.33],
    [2.73,6,.08,28,61,59,10,.54,1],
    [2.94,1,.02,22,110,40,21,.14,.19],
];

const phrases = {
    // Keep an open palm just above the waist, not at the collar.
    F3:[
        [.94,12,.14,33,-23,54,15,.16,.12],
        [1.22,13,.16,32,-27,51,22,.03,.04],
        [1.53,12,.12,30,-21,49,18,.05,.05],
        [1.81,14,.17,32,-29,50,23,.02,.03],
        [2.16,12,.13,30,-22,53,18,.11,.1],
        [2.36,10,.12,31,-16,58,7,.25,.17],
    ],
    // Small follow-through after the fist reaches the shoulder.
    H4:[
        [.95,8,.26,39,-56,41,-9,.78,.16,.05],
        [1.18,4,.36,41,-74,29,6,.88,.08,.1],
        [1.43,5,.29,37,-69,34,5,.77,.09,.09],
        [1.73,4,.37,42,-76,27,3,.9,.05,.12],
        [2.04,5,.28,38,-71,32,8,.81,.09,.09],
        [2.29,7,.21,34,-51,44,9,.65,.16,.04],
    ],
    // The forearm sets the direction, the fingers finish each oscillation.
    H3:[
        [.94,17,.29,43,-56,39,-13,.24,.15,.07],
        [1.13,22,.4,47,-79,26,8,.05,.03,.14],
        [1.37,24,.43,48,-98,22,-13,0,.04,.14],
        [1.44,24,.43,48,-97,22,-21,0,.05,.14],
        [1.66,22,.39,47,-78,25,10,.06,.03,.14],
        [1.73,22,.39,47,-79,25,17,.04,.03,.14],
        [1.95,23,.4,46,-94,24,-16,0,.04,.13],
        [2.15,20,.35,44,-80,30,7,.09,.06,.1],
        [2.33,16,.25,40,-54,43,5,.23,.15,.06],
    ],
    // Point with a stable elbow. No pumping the arm along the depth axis.
    E3:[
        [.96,13,.28,45,-57,41,-14,.36,.18,.06],
        [1.18,15,.42,52,-81,27,5,.12,.05,.14],
        [1.42,15,.4,51,-86,29,-7,.08,.05,.15],
        [1.72,14,.38,50,-80,30,6,.11,.06,.14],
        [1.98,15,.41,52,-84,28,-4,.07,.05,.15],
        [2.15,14,.35,49,-77,31,4,.14,.09,.13],
        [2.34,12,.24,41,-49,46,3,.31,.16,.05],
    ]
};

// A cupped palm already turns in the painting. Share the remaining turn
// with the forearm, instead of asking the wrist alone to fold 60+ degrees.
export function wristKey(id,t,key) {
    const row=key.slice();
    if(id==='E2' || id==='G2' || id==='C2'){
        const flex=row[6];
        row[6]=33*Math.tanh(flex/33);
        row[4]+=(flex-row[6])*.33;
    }
    if(id==='E3' || id==='F3'){
        // The drawn heel on Point/Offer is oblique to the fingers.
        const lift=Math.max(0,Math.min(1,(t-.31)/.28,(2.94-t)/.28));
        const heel=id==='F3'?24:19;
        row[6]+=lift*Math.max(0,heel-row[6])*.78;
    }
    row[0]=t;
    return row;
}

export function speechArm(spec,side,id,arm,lead) {
    // Stagger independent gestures only. Shift the painted hand and its
    // deformer on the same clock as the wrist; leave the rest keys anchored.
    const phrase=phrases[id], scale=spec.seconds/arm.seconds;
    const time=t=>t+lead*Math.min(1,(t-.16)/.55,(spec.seconds-.12-t)/.55);
    const keys=phrase ? [...lift,...phrase,...lower] : arm[side];
    spec[side]=keys.map(key=>wristKey(id,time(phrase?key[0]:key[0]*scale),key));
    spec.hands[side]=arm.hands[side].map(([kind,on,off])=>
        [kind,time(phrase ? .53 : on*scale),time(phrase ? 2.73 : off*scale)]);
    for(const key of ['TouchCup'+side,'TouchPresent'+side]){
        if(!arm.body[key])continue;
        const values=id==='E3'?[.84,0,1.2,.28,1.65,.18,1.98,.24,2.42,0]:null;
        spec.body[key]=(values||arm.body[key]).map((v,i)=>i%2?v:time(values?v:v*scale));
    }
}
