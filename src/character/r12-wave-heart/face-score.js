// Face direction for the two registered beats only. The arm clock advances
// faster while gathering, so use its phase rather than a second wall clock.
const ease=x=>x<0?0:x>1?1:x*x*(3-2*x);
const channels=['EyeLOpen','EyeROpen','EyeBallX','EyeBallY','BrowLY','BrowRY','MouthForm','MouthOpenY'];
// Each drawing in output/imagegen/r12-face-study-20261216 is a target,
// NOT an overlay. 1/2 are wave phases. 3–6 are heart phases, not seconds:
// the first third of that gesture runs faster while the fingers gather.
// Each key: phase, anatomical eye L/R, gaze X/Y, brow L/R, smile, jaw,
// cheek colour. Angular offsets and hand timing stay with the original rig.
const softJoin=[.87,.88,0,-.45,.08,.08,.32,0,.13];
const winkJoin=[.84,.86,0,-.36,.14,.13,.36,0,.17];
const shyJoin=[.74,.76,-.67,-.42,.18,.16,.25,0,.57];
const takes={
    playful:[
        [[0,1,1,0,0,0,0,.18,0,0],
         [.12,.97,.98,.14,.03,.19,.17,.18,.09,.04],
         [.178,.96,.97,.18,.02,.22,.2,.22,.15,.05],
         [.265,.97,.97,.08,0,.21,.23,.4,.19,.09],
         [.36,.92,.95,0,0,.18,.2,.55,.37,.14],
         [.398,.62,.94,0,.02,.09,.19,.58,.42,.18],
         [.435,0,.92,0,.02,.04,.17,.63,.48,.21],
         [.486,0,.94,0,.02,.09,.18,.65,.5,.23],
         [.523,.58,.95,0,.01,.12,.19,.63,.41,.23],
         [.566,.96,.97,0,0,.18,.2,.6,.33,.23],
         [.615,.97,.98,0,-.3,.24,.26,.52,.21,.19],
         [.659,...winkJoin]],
        [[0,...winkJoin],[.14,.6,.62,0,-.73,.14,.14,.46,0,.13], // 3
         [.217,.59,.6,0,-.7,.15,.14,.43,0,.13],
         [.365,.74,.75,0,.02,.3,.24,.29,.58,.16], // 4
         [.465,.93,.93,0,.05,.32,.3,.4,.73,.19],
         [.505,.92,.92,0,.02,.28,.27,.44,.89,.21],
         [.57,0,0,0,0,.17,.17,.56,.6,.26], // 5 · laughing
         [.635,0,0,0,0,.1,.11,.63,.55,.24],
         [.73,.93,.92,0,.02,.19,.17,.71,.47,.21],
         [.816,.95,.95,0,.01,.1,.08,.56,0,.13], // 6
         [.947,.98,.98,0,0,.11,.13,.43,0,.04]]
    ],
    tender:[
        [[0,1,1,0,0,0,0,.1,0,0],
         [.12,1,1,0,.07,.35,.33,-.56,0,.03],
         [.212,.99,1,0,.04,.22,.21,.03,0,.05],
         [.326,.98,.98,0,0,.17,.16,.3,.36,.09],
         [.45,1,1,0,.04,.22,.2,.25,.53,.16],
         [.534,.99,.99,0,.04,.22,.2,.25,.51,.16],
         [.6,.98,.99,0,-.33,.16,.11,.32,.25,.14],
         [.663,...softJoin]],
        [[0,...softJoin],[.145,.58,.58,.02,-.73,.07,.05,.38,0,.15],
         [.225,.55,.55,.01,-.8,.04,.04,.45,0,.16],
         [.365,.33,.33,0,-.89,-.13,-.11,.51,0,.19],
         [.4,.35,.35,0,-.85,-.13,-.1,.5,0,.18],
         [.469,.77,.78,0,.06,.13,.14,.47,.14,.16],
         [.539,1,1,0,.09,.34,.33,.36,.56,.15],
         [.638,1,1,0,.06,.28,.27,.41,.6,.17],
         [.724,.91,.91,0,.03,.13,.15,.45,.33,.14],
         [.818,.82,.82,0,0,.04,.06,.49,0,.11],
         [.943,.96,.96,0,0,.06,.05,.4,0,.03]]
    ],
    bashful:[
        [[0,1,1,0,0,0,0,.1,0,0],
         [.12,1,1,0,.09,.81,.78,-.76,.39,.12],
         [.186,1,1,0,.05,.74,.71,-.74,.38,.14],
         [.28,.97,.96,-.17,-.07,.51,.5,.09,0,.25],
         [.345,.94,.95,-.98,-.17,.31,.25,.17,0,.31],
         [.453,.89,.9,-1,-.16,.24,.22,.24,0,.49],
         [.548,.9,.91,-.91,-.18,.27,.23,.21,0,.53],
         [.655,...shyJoin]],
        [[0,...shyJoin],[.064,.47,.48,-.35,-.72,.06,.05,.32,0,.59],
         [.139,0,0,0,-.55,.03,.03,.43,0,.64],
         [.245,0,0,.36,-.25,.05,.04,.44,0,.71],
         [.363,.44,.45,.95,-.13,.21,.17,.28,0,.82],
         [.446,.48,.49,.96,-.06,.28,.23,.28,0,.88],
         [.505,.77,.76,.1,.23,.51,.52,.32,0,.91],
         [.579,1,1,0,.17,.69,.71,.49,0,.88],
         [.669,.99,1,0,.12,.61,.62,.51,0,.84],
         [.738,.87,.85,-.45,-.61,.17,.18,.41,0,.82],
         [.818,.43,.44,-.52,-.74,.08,.09,.39,0,.71],
         [.859,.44,.45,-.49,-.67,.08,.09,.39,0,.63],
         [.958,.95,.94,0,.01,.08,.08,.41,0,.28]]
    ]
};

export function sampleFace(take,beat,t) {
    if(!Object.hasOwn(takes,take)||!Number.isFinite(t))return;
    const keys=takes[take][beat];
    if(!keys)return;
    const weight=beat===0?ease(t/.081)*(1-ease((t-.735)/.18)):1-ease((t-.89)/.11);
    if(!weight)return;
    let i=1;
    while(i<keys.length-1 && keys[i][0]<t)i++;
    const a=keys[i-1],b=keys[i],k=ease((t-a[0])/(b[0]-a[0]));
    const values=a.slice(1).map((v,j)=>v+(b[j+1]-v)*k);
    const warmth=values.pop();
    const lowerLid=take==='playful'?(beat===0?ease((t-.55)/.09):1-ease((t-.33)/.13)):1;
    return {weight,values,warmth,lowerLid};
}

export function paintFace(avatar,take,beat) {
    const rig=avatar.performanceRig,score=rig.directed;
    if(!score)return;
    const sample=sampleFace(take,beat,rig.t/score.seconds);
    if(!sample)return;
    const {values,minimumValues,maximumValues}=avatar.core._model.parameters;
    // Keep both mouth channels and their mesh under the voice player's
    // control, including RMS=0, gaps between clips and the closed tail.
    sample.audioMouth=!!(avatar.isSpeaking || rig.closed || avatar.resetMouth);
    for(let j=0;j<(sample.audioMouth ? 6 : channels.length);j++){
        const index=avatar.parameters.get('Param'+channels[j]);
        if(index===undefined)continue;
        const v=values[index]+sample.weight*(sample.values[j]-values[index]);
        values[index]=Math.max(minimumValues[index],Math.min(maximumValues[index],v));
    }
    const pitch=avatar.parameters.get('ParamAilisAngleY');
    if(pitch!==undefined){
        const down=Math.max(0,-sample.values[3]);
        values[pitch]=Math.max(minimumValues[pitch],values[pitch]-down*5.2*sample.weight);
    }
    return sample;
}
