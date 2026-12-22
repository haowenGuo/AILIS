// The left-side tap is the authored take. bilateral() mirrors gaze, roll and limbs.
// beats: seconds, weight, shoulder roll, knee dip, wrist spread, hand lift, shrug, torso lean.
// face: seconds, eyelids, gaze X/Y, yaw, pitch, tilt, brows, smile, mouth opening.
// fingers: seconds, curl, cup. Let the fingers finish AFTER the wrists land.
const takes = {
    // Draw in, hide a smile, unwind. The head settles into the pat for two sways.
    D1: {seconds:4.12,peak:1.32,tilt:15,offset:6,lag:.107,
        beats:[[.74,.17,-.31,.43,131,8,.41,-1.4],[1.08,.88,-.88,.54,99,20,.52,-2.5],
               [1.34,.95,-.93,.45,89,22,.39,-2.8],[1.90,-.82,.79,.23,92,14,.25,1.7],
               [2.31,.67,-.71,.42,93,18,.39,-1.9],[2.95,-.49,.36,.21,109,7,.18,.82],
               [3.27,.12,-.12,.14,129,3,.12,-.5]],
        face:[[.2,.97,-.62,.58,-4,2,-1.6,.44,-.2,.13],[.46,.86,.21,-.52,0,-4,-2.5,.05,-.19,0],
              [.79,.02,.35,-.63,3,-13,-4.6,-.17,.21,0],[1.3,.01,.1,-.44,2,-16,-5.3,-.13,.59,0],
              [1.99,.01,.12,-.4,-2,-11,2.3,.04,.7,.035],[2.43,.02,0,-.24,-4,-13,-2.6,.12,.65,0],
              [2.72,.87,-.62,.54,-5,-9,-3,.23,.39,0],[3.01,.98,-.49,.49,-6,-5,1,.17,.36,0],
              [3.33,.84,.25,-.54,1,-8,1.7,-.04,.4,0],[3.58,.05,.17,-.34,1,-6,1,.03,.58,0],[3.78,.9,-.22,.18,-1,-2,.4,.12,.31,0]],
        fingers:[[.71,.1,0],[1.42,.78,.24],[1.8,.44,.19],[2.45,.67,.3],[3.29,.12,.03]]},
    // Freeze on one side. Look up first; when caught looking, dart away and dip.
    E1: {seconds:4.48,peak:2.48,tilt:12,offset:14,lag:.084,
        beats:[[.76,-.22,.19,.24,131,6,.28,.55],[1.23,.91,-.94,.46,109,12,.38,-2.5],
               [1.72,.95,-.85,.38,108,13,.29,-2.1],[2.04,.90,-.68,.28,110,11,.23,-1.85],
               [2.54,-.91,.92,.62,93,19,.51,2.8],[3.07,.55,-.46,.3,101,10,.24,-1.1],
               [3.61,-.17,.21,.16,125,2,.1,.6]],
        face:[[.25,.98,-.48,.63,-2,2,0,.62,-.12,.15],[.62,.83,.63,-.51,5,-7,2,.12,-.16,0],
              [1.06,.03,.57,-.47,7,-12,-1.5,-.04,.18,0],[1.32,.08,.41,-.49,7,-12,-2,-.1,.19,0],
              [1.58,.97,-.85,.75,4,-11,-3,.26,.21,0],[1.93,.99,-.7,.68,-5,-5,-5,.43,.05,.13],
              [2.09,.95,.73,-.64,-4,-5,-4,.24,-.11,0],[2.32,.01,.71,-.62,6,-13,1,-.22,.13,0],
              [2.68,.01,.6,-.55,8,-17,4.6,-.24,.54,0],[3.08,.01,.47,-.47,6,-13,.1,-.08,.28,0],
              [3.58,.92,-.46,.27,-3,-4,2,.18,.36,0]],
        fingers:[[.75,.2,0],[1.35,.42,.1],[1.96,.24,.06],[2.58,.84,.31],[3.48,.14,.02]]},
    // Two stifled giggles with a small recovery breath between them.
    F1: {seconds:4.09,peak:1.81,tilt:16,offset:-3,lag:.075,
        beats:[[.71,.19,-.21,.3,124,8,.27,-.72],[1.06,.78,-.65,.52,99,20,.46,-1.8],
               [1.46,-.73,.62,.23,95,11,.18,1.25],[1.82,.71,-.72,.46,91,18,.45,-1.56],
               [2.05,.63,-.55,.24,93,14,.24,-1.36],[2.50,-.81,.76,.5,94,23,.42,2.1],
               [2.94,.43,-.39,.22,105,11,.2,-.65],[3.22,-.06,.09,.12,125,2,.12,.24]],
        face:[[.25,.91,-.51,.46,-2,.9,-1,.33,.13,.06],[.59,.53,.31,-.64,2,-8,-2,-.11,.33,0],
              [.94,0,.23,-.59,2,-14,-4.8,.05,.71,.15],[1.38,.01,-.18,-.4,-1,-8,1,.1,.76,.02],
              [1.74,.02,-.1,-.34,1,-14,-3.1,0,.75,.16],[1.92,.03,-.25,.29,2,-9,-3,.14,.64,0],
              [2.12,.87,-.44,.43,0,-7,-3,.19,.5,.01],[2.43,.01,-.43,.13,-2,-13,.9,.08,.75,.17],
              [2.77,.02,-.2,-.28,1,-11,2.3,.08,.72,.04],[3.26,.89,-.4,.34,-3,-4,-2,.12,.55,0]],
        fingers:[[.72,.14,.04],[1.14,.71,.22],[1.44,.39,.09],[1.87,.74,.29],
                 [2.18,.3,.11],[2.58,.73,.26],[3.25,.15,.03]]},
    // Stay tilted toward the hand even as the weight moves to the other foot.
    G1: {seconds:4.63,peak:1.74,tilt:14,offset:-10,lag:.126,
        beats:[[.79,.16,-.36,.22,145,2,.24,-1.6],[1.31,-.54,-.64,.29,126,11,.33,-2.1],
               [1.72,-.64,-.39,.38,113,15,.35,-1.3],[2.43,.92,-.94,.41,97,12,.38,-2.7],
               [2.71,.86,-.79,.3,105,11,.28,-2.35],[3.32,-.65,.67,.23,114,5,.21,.8],
               [3.78,.14,-.16,.09,136,0,.08,-.36]],
        face:[[.27,.89,-.47,.55,-4,1,-2,.32,.11,0],[.66,.65,-.16,-.46,-4,-7,-3,.05,.16,0],
              [1.09,.03,-.24,-.54,-5,-11,-5.7,-.08,.43,0],[1.59,.01,-.3,-.47,-8,-6,-5.9,.01,.56,0],
              [2.09,.03,-.22,-.32,-5,-13,-4,.02,.59,.05],[2.53,.02,-.3,-.41,-7,-9,-5,.13,.65,.01],
              [2.99,.05,-.72,.46,-7,-8,-5,.1,.54,0],[3.31,.86,-.58,.47,-6,-5,-2,.2,.39,0],
              [3.81,.87,-.25,.17,-3,-4,-1,.17,.4,0]],
        fingers:[[.78,.14,0],[1.88,.61,.26],[2.32,.43,.18],[2.75,.65,.28],[3.71,.1,.03]]},
    // Almost compose herself. The hands are still on the apron when the
    // eyes meet the viewer and she starts a smaller second pair of sways.
    H1: {seconds:4.99,peak:3.05,tilt:15,offset:6,lag:.098,
        beats:[[.74,.14,-.13,.31,134,3,.31,-.95],[1.17,.89,-.81,.44,103,15,.37,-1.92],
               [1.71,-.8,.75,.34,105,11,.26,1.74],[2.19,.08,-.08,.1,128,0,.12,-.33],
               [2.62,.04,-.04,.07,138,0,.1,-.14],[3.09,.94,-.96,.6,88,23,.52,-2.65],
               [3.5,-.71,.66,.38,93,13,.31,1.2],[3.87,.5,-.43,.29,102,12,.24,-1.21],
               [4.14,-.09,.13,.12,122,2,.12,.17]],
        face:[[.26,.97,-.57,.53,-2,1.4,0,.41,-.14,.14],[.67,.51,.43,-.54,2,-7,-2,-.04,.09,0],
              [.97,.02,.37,-.61,5,-13,-4,-.14,.31,0],[1.65,.03,.19,-.46,3,-11,1,-.08,.51,0],
              [2.02,.79,.27,-.54,2,-6,1,.02,.23,0],[2.36,1,-.2,.32,0,-1,0,.27,.12,0],
              [2.57,1,-.35,.43,-1,-2,0,.51,-.13,.16],[2.76,.8,.69,-.61,2,-6,-1.7,.02,-.13,0],
              [3.07,.01,.39,-.62,6,-16,-5,-.21,.43,0],[3.62,.02,.32,-.51,5,-13,2,-.04,.61,0],
              [4.18,.86,-.36,.33,-2,-5,-1,.15,.39,0]],
        fingers:[[.76,.14,.01],[1.37,.67,.28],[1.97,.39,.13],[2.46,.08,0],[2.78,.35,.13],
                 [3.18,.84,.26],[3.55,.55,.19],[3.9,.65,.24],[4.17,.14,.04]]}
};

const rad=Math.PI/180;
const round=x=>Math.round(x*1000)/1000;

// Solve in the shoulder's local frame on the R12 drawing. Changing the
// shoulder projection, not the scale of the hand, suggests the turn in depth.
function restingArm(spec, sign) {
    const {seconds:end,beats,tilt,offset}=spec;
    // The nearer arm arrives first and leaves last. Avoid turning both
    // palms edge-on together during either transition.
    const delay=sign>0?0:spec.lag, release=sign>0?spec.lag*.52:0;
    const on=.403+delay, off=end-.47+release;
    const held=beats.map(([time,hip,roll,,width,lift,shrugBase,lean])=>{
        const turn=sign*roll, near=sign*hip;
        const raise=-13.6+3.6*near+.066*(width-100);
        const shrug=shrugBase+.095*turn;
        const depth=26-5*near, tuck=.15-.055*near;
        const a=4.6*turn*rad, b=a+raise*rad;
        const ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b);
        const scale=Math.cos(depth*rad)/.94;
        // Offset from the midpoint of the two cuff anchors to the elbow.
        const x=-47-78*scale, y=149+211*scale;
        const ex=-166*ca+314*sa+x*cb-y*sb+63*tuck+11*shrug;
        const ey=890-166*sa-314*ca+x*sb+y*cb-61*tuck-54*shrug;
        // Lean deforms from the unposed rest wrist, not the new elbow.
        // Undo the rest-wrist displacement relative to the apron before
        // solving this forearm, so the hands do not seesaw with the shoulders.
        const leanAngle=sign*lean*rad;
        const dx=-width+13*near-13*turn+237*Math.sin(leanAngle)-ex;
        const dy=1102-lift+sign*offset-5*turn-2*near+430*Math.sin(leanAngle)-ey;
        const bearing=Math.atan2(dy,dx)/rad-a/rad;
        const pitch=Math.acos(Math.min(1,Math.hypot(dx,dy)/292))/rad;
        const wrist=90-tilt-bearing-3*near+sign*1.4;
        return [time+.08,raise,shrug,depth,bearing,pitch,wrist,.14,.055+.03*near,tuck].map(round);
    });
    return {
        keys:[[.235+delay,-.2,.11,23,120,35,14,.1,.15],
              [on,-4,.22,29,96,38,5,.33,1,.04],
              [.575+delay,-9,.24,30,73,39,1,.29,.33,.11],
              ...held,
              [end-.641+release,-9,.12,30,76,38,4,.28,.34,.09],
              [off,-4,.06,27,98,38,5,.36,1,.04],
              [end-.265+release,-.7,.02,22,122,34,14,.12,.16]],
        palm:[['Drape',on,off]]
    };
}

export function skirtSway(key) {
    const spec=takes[key], {seconds,peak,beats,face,fingers}=spec;
    const left=restingArm(spec,1),right=restingArm(spec,-1);
    const curve=(delay,fn)=>[round(.18+delay),0,...beats.flatMap(([time,...v])=>[round(time+delay),round(fn(...v))]),round(seconds-.19),0];
    const acting=(col,rest=0,delay=0,gain=1)=>[
        ...face.flatMap(row=>[round(row[0]+delay),round(row[col]*gain)]),round(seconds-.19+.72*delay),rest];
    const body={
        Weight:curve(0,h=>h),
        // Yield at the knees slightly before the transfer. Let the torso
        // travel through the beat rather than stopping on the same frame.
        TouchTip:curve(.08,(_,r)=>r),
        Lean:curve(.124,(_h,_r,_d,_w,_l,_s,lean)=>lean),
        TouchDip:curve(-.065,(_,r,d)=>d),
        KneeL:curve(.03,h=>.5*Math.max(0,-h)),
        KneeR:curve(.03,h=>.5*Math.max(0,h)),
        SkirtFollow:curve(.115,h=>h*.94),
        HairFollow:curve(.253,(_,r)=>r*.84),
        FringeFollow:acting(6,0,.13,-.067),
        LockFollowL:acting(6,0,.16,.067),
        LockFollowR:acting(6,0,.21,.081),
        AilisAngleX:acting(4), AilisAngleY:acting(5), AilisAngleZ:acting(6),
        EyeLOpen:acting(1,1), EyeROpen:acting(1,1),
        EyeBallX:acting(2), EyeBallY:acting(3),
        BrowLY:acting(7), BrowRY:acting(7,0,.04,.8),
        MouthForm:acting(8), MouthOpenY:acting(9)
    };
    if(key==='F1'){
        // Peek with the eye on the touched side. The other stays smiling
        // during the short pause; both open together as she recovers.
        body.EyeLOpen=[.25,.91,.59,.53,.94,0,2.75,.02,3.26,.89,seconds-.19,1];
        // Unweight only the free foot on the second chuckle. The matching
        // right shoe has different art and uses the back-step projection.
        body.TouchSkip=[1.56,0,1.84,.12,2.02,.09,2.24,0];
    }
    // Independent tracks override the arm's ordinary grip. Stagger the
    // knuckles without moving the pinned wrist or changing the hand art.
    for(const side of ['L','R']){
        const delay=side==='L'?0:spec.lag*.8;
        const bend=col=>fingers.flatMap(row=>[round(row[0]+delay),row[col]]);
        body['TouchCurl'+side]=[.45+delay,.33,...bend(1),seconds-.45+delay,.36,seconds-.13,0];
        body['TouchCup'+side]=[.56+delay,0,...bend(2),seconds-.5+delay,0];
    }
    return {zone:'hair',reply:true,face:'shy',seconds,peak,L:left.keys,R:right.keys,
        hands:{L:left.palm,R:right.palm},body};
}
