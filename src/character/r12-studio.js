// Rehearsal compiler: a finite, explicitly selected catalog entry, not an
// alternate director. Keep the spoken model, touch selection and clips intact.
import {composePerformance} from './r12-performance-composer.js';
import {compileIllustrated,illustratedIds,expression,removePinchInserts} from './r12-illustrated.js';
import {switchArt} from './r12-reach.js';
import {contactWindows} from './r12-wave-heart/contact-morph.js';
import {petCurves} from './r12-pet-poses.js';
import {petAccent} from './r12-pet-performance.js';
import {roles,stageArms} from './r12-studio-arms.js';
import {polish} from './r12-polish.js';
import {polishNumbers} from './r12-polish-catalog.js';
import {compileBoard} from './r12-touch-boards.js';
import {fitFootwork} from './r12-footwork.js';
import {choreographSteps} from './r12-step-phrases.js';
import {gathering} from './r12-shy-stories.js';

// Eye opening, brow, lip corners, aperture, warmth, lower-lid arc, glance,
// anticipation (in phrase fractions). Warmth is material, not a costume tint.
const moods={
    neutral:[1,0,.08,0,0,0,0,.26],happy:[.93,.36,.94,.33,.49,.82,.12,.27],
    shy:[.81,.12,.61,.12,.88,.61,-.39,.34],love:[.89,.24,.88,.21,.89,.76,.14,.36],
    surprised:[1.08,.81,-.32,.64,.34,.03,.19,.18],sad:[.72,-.43,-.74,.07,.35,.12,-.42,.39],
    angry:[.88,-.75,-.83,.21,.49,0,.05,.19],jealous:[.76,-.48,-.62,.08,.51,.04,-.16,.31],
    victory:[.86,.37,.85,.17,.51,.8,.24,.25],thinking:[.88,-.11,-.11,.04,.09,.09,.37,.39],
    serious:[.92,-.41,-.24,.06,.05,.05,0,.27],focused:[1,.13,.04,.11,.11,.19,.18,.27],
    suspicious:[.81,-.25,-.31,.08,.1,.13,.21,.29],anxious:[.98,.32,-.46,.26,.5,.11,-.16,.23],
    comforting:[.89,.15,.7,.13,.42,.76,.06,.37],relaxed:[.83,.03,.55,.09,.28,.62,-.07,.39],
    tired:[.62,-.22,-.16,.11,.3,.16,-.36,.41],sleep:[.04,-.08,.16,.05,.24,.34,-.51,.46],
    bored:[.67,-.28,-.25,.04,.07,.18,-.21,.44]
};
const clipMood={Smile:'happy',Welcome:'happy',Cheer:'happy',Think:'thinking',Curious:'focused',
    Wink:'victory',Surprise:'surprised',Sleepy:'tired',Yawn:'tired',Thanks:'comforting',
    WarmThanks:'love',FarewellWave:'happy',SoftCheer:'victory',FormalBow:'comforting'};
const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n));
const ease=x=>clamp(x)**2*(3-2*clamp(x));
const mix=(a,b,k)=>a+(b-a)*k;
const bell=(u,c,w)=>ease(1-Math.abs((u-c)/w));
// StageOffer/Near are *also* arm deformers. Applying them underneath the
// new trajectory moves the elbow again. Keep the skirt, feet and puff.
const armId=/^Param(?:Arc|ArmFront|Elbow|Shoulder|Wrist|Fold|Curl|GatherHands|ShelfLoad|Palm|Grip|Spread|Cheek|YawnReach|Stage|Touch(?!Dip|Tip|Sweep|Skip|Step|Lift|Puff|Hem|BackStep|Knot))/;
const eye=/^ParamEye[LR]Open$/;
const armOff=new Set(['Idle','B2']);

function phrases(clips,{beats,story,clip,face,side}){
    const parts=(beats||story||[{motion:clip||'Listen',face}]).map(b=>{
        const {performance:p,motion,accent}=b;
        const emotion=b.emotion||b.face||clipMood[motion]||'neutral';
        const directed=p && composePerformance(clips,p,.8,true,emotion,undefined,undefined,b.armDetail);
        const source=directed||clips.get(motion);
        const pet=accent && petCurves(source,accent,side);
        const bank=new Map((pet||source.curves).map(c=>[c.Id,c]));
        const arms=roles(p,accent,motion,side);
        const contact=directed?.folded||directed?.grip||directed?.palmHold||armOff.has(accent||motion);
        const length=b.until||source.seconds||source.duration;
        const hands=arms.some(x=>x!=='rest');
        const span=beats?.length>1?b.armSpan||2.65:face?3.9:story?.length>1?Math.max(2.85,length):
            hands&&!contact?Math.max(length,accent?3.92:4.36):length;
        const duration=Math.round(span*60);
        return {bank,duration,frames:Math.round(length*60),p,motion,accent,emotion,arms,contact,hands,
            accentOnly:accent&&!pet,grip:directed?.grip,side:side|| (p?.side==='左'?'L':'R'),face};
    });
    const frames=parts.reduce((sum,p)=>sum+p.duration,0);
    let start=0;
    for(const part of parts){
        part.offset=start;part.start=start/frames;
        start+=part.duration;part.end=start/frames;
    }
    return {parts,frames};
}

function motionValue(part,Id,frame){
    const local=clamp(frame-part.offset,0,part.duration);
    const u=local/part.duration;
    // The isolated studies have no scripted face/arm beat to hide the
    // synchronous stops. Lead with the pupils, settle the hair and hem
    // after the head or knee. Preserve the exact endpoints and planted feet.
    const study=part.emotion==='neutral' && part.p && !part.hands && !part.contact;
    const offset=study ? lead[Id]||0 : 0;
    const t=part.frames*clamp(u+offset*60/part.duration*Math.sin(Math.PI*u));
    const track=part.bank.get(Id)?.samples;
    let v=eye.test(Id)?1:0;
    if(track){
        const i=Math.min(Math.floor(t),track.length-1);
        v=switchArt(Id)?track[i]:mix(track[i],track[Math.min(i+1,track.length-1)],t-i);
        if(part.accentOnly)v=petAccent(part.accent,t/60,Id,v);
    }
    if(part.motion==='Idle'){
        // Keep the complete 50s fold/unwrap and seam timing. Offset the
        // eyes slightly ahead of two existing changes of attention.
        if(Id==='ParamEyeBallX')v+=.18*(bell(u,.167,.022)-bell(u,.77,.026));
        if(Id==='ParamMouthForm')v+=.24*bell(u,.781,.035);
        return v;
    }
    const {emotion,p,face}=part;
    const [open,brow,mouth,gap,,,gaze,at]=moods[emotion];
    const facing=part.side==='L'?-1:1;
    const rise=ease((u-.04)/at)*ease((.965-u)/.27);
    const look=bell(u,at,.18);
    const follow=bell(u,.65,.16);
    const pure=!!p && emotion==='neutral';
    const blink=bell(u,part.motion==='Yawn' ? .44:.742,Math.min(.084,7/part.duration));
    const eyes=p?.eyes || part.motion==='Wink';
    if(study){
        const settle=bell(u,.645,.165)-.44*bell(u,.81,.12);
        if(Id==='ParamBrowLY'||Id==='ParamBrowRY'){
            const lift=p.eyes==='睁大'||p.gaze==='抬眼' ? .24:p.eyes==='闭眼'?-.16:.086;
            v+=lift*bell(u,.362,.20)*(Id==='ParamBrowLY'?1:.82);
        }
        if(Id==='ParamMouthForm')v+=(p.eyes==='单眼眨'||p.eyes==='眯眼' ? .42:.15)*settle;
        if(Id==='ParamEyeBallY' && p.legs)v-=.24*bell(u,.291,.17);
        if(Id==='ParamAilisAngleZ' && (p.body||p.legs))v+=1.18*settle;
        if(Id==='ParamAilisAngleY' && (p.gaze||p.legs))v+=(p.gaze==='抬眼'?2.3:-1.94)*bell(u,.42,.24);
    }
    switch(Id){
        case 'ParamEyeLOpen':case 'ParamEyeROpen':
            if(!eyes && !pure && v>.2)v*=mix(1,open,rise);
            if(!eyes && (face||part.duration>237) && !pure)v*=1-blink;
            return clamp(v,0,1.15);
        case 'ParamEyeBallY':return clamp(v+(p?.gaze||pure?0:gaze*(.75*look+.23*rise)),-1,1);
        case 'ParamEyeBallX':return clamp(v+(p?.gaze||pure?0:facing*.17*(look-.38*follow)),-1,1);
        case 'ParamBrowLY':case 'ParamBrowRY':
            return clamp(v+brow*rise*(Id==='ParamBrowLY' ? .78:.65)+(emotion==='suspicious'&&Id==='ParamBrowLY' ? .51*rise:0),-1,1);
        case 'ParamMouthForm':return pure?v:clamp(mix(v,mouth,rise*.83),-1,1);
        case 'ParamMouthOpenY':
            return part.motion==='Speak'||part.motion==='Yawn'?v:Math.max(v,gap*(.67*bell(u,at+.096,.15)+.49*follow));
        case 'ParamAilisAngleZ':return v+(pure||p?.head?0:facing*(face?3.1:1.42)*(rise-.79*follow));
        case 'ParamAilisAngleY':return v+(pure||p?.head?0:gaze*(face?8:3.5)*rise);
        case 'ParamWeight':return v+(pure||p?.body||part.contact?0:facing*.09*(look-follow));
        default:return v;
    }
}

const lead={ParamEyeBallX:.074,ParamEyeBallY:.056,ParamBrowLY:.035,ParamBrowRY:.026,
    ParamHairFollow:-.053,ParamFringeFollow:-.031,ParamSkirtFollow:-.057,
    ParamLockFollowL:-.046,ParamLockFollowR:-.065,ParamWeight:.043};

export function compileStudio(clips,item){
    if(item.play.refine&&!polishNumbers.has(Number(item.number)))
        item={...item,play:{...item.play,refine:false}};
    const score=compileTake(clips,item);
    // Fit the final footfall track, including retakes with authored upper-body acting.
    return fitFootwork(choreographSteps(item.play.refine?polish(score,item):score,item));
}
function compileTake(clips,item){
    const id=Number(item.number);
    if(illustratedIds.includes(id))return compileIllustrated(clips,id);
    if(item.group==='旧版对照')throw Error('Retired R12 rehearsal');
    const {parts,frames}=phrases(clips,item.play);
    if(item.play.refine){
        const route=retakeRoles[id];
        for(const [i,part] of parts.entries()){
            part.retake=id;
            const stage=retakeStories[id]?.[i]??route;
            if(stage){
                part.arms=stage;
                part.hands=stage.some(arm=>arm!=='rest');
            }
        }
    }
    const main=parts[0], seconds=frames/60;
    const cloth=item.play.zone==='dress' && clothPhrase(main.accent,main.side,seconds);
    const stage=!cloth && !parts.some(p=>p.contact) && parts.some(p=>p.hands);
    const tracks=new Map();
    const ids=new Set(parts.flatMap(p=>Array.from(p.bank.keys())));
    for(const Id of ids){
        if((stage || cloth) && armId.test(Id))continue;
        const samples=new Float32Array(frames+1);
        const neutral=eye.test(Id)?1:0;
        for(const p of parts){
            const offset=p.offset;
            const from=samples[Math.max(0,offset-1)];
            for(let j=0;j<=p.duration;j++){
                let v=motionValue(p,Id,offset+j);
                if(!switchArt(Id) && parts.length>1){
                    if(offset)v=mix(from,v,ease(j/Math.min(19,p.duration*.28)));
                    v=mix(neutral,v,ease((frames-offset-j)/17));
                }
                samples[offset+j]=v;
            }
        }
        tracks.set(Id,{Id,samples,lag:0,span:.2});
    }
    let wrists;
    if(cloth)for(const c of cloth)tracks.set(c.Id,c);
    if(stage){
        const listen=clips.get('Listen');
        const clip={duration:seconds,curves:listen.curves};
        const staged=stageArms(clip,parts,id);
        wrists=staged.wrists;
        for(const c of staged.curves){
            if(!armId.test(c.Id))continue;
            // The desktop loader adds neutral hand channels to Listen.
            // compileBoard passes unused channels through by reference;
            // a longer sequence must not sample past their seven seconds.
            if(c.samples.length<=frames){
                const samples=new Float32Array(frames+1);
                samples.set(c.samples);
                samples.fill(c.samples.at(-1),c.samples.length);
                tracks.set(c.Id,{...c,samples});
            }else tracks.set(c.Id,c);
        }
    }
    const score={seconds,curves:[...tracks.values()],peak:seconds*.51,directed:true,wrists:true};
    if(main.grip)removePinchInserts(score);
    if(item.play.refine&&main.grip&&[19,77,87].includes(id))gatherApron(score,id);
    const windows=main.p?.hands==='交叠裙前'?contactWindows(score.curves):null;
    const keys=parts.flatMap(p=>{
        const [,,,,blush,lid]=moods[p.emotion];
        return [[0,0],[.41,.93],[.61,1],[.98,0]].map(([u,k])=>{
            const row=[p.start+(p.end-p.start)*u];
            row[13]=blush*k;row[14]=lid*k;
            return row;
        });
    });
    return {...score,illustrated:{id,wrists,windows,nativePalms:!!wrists,expression:expression(keys,seconds)}};
}

// The B2 grip keys are registered against the native hem at 0, .17 and .58.
// Drive fingers and lace with the same track; the bow follows the gathering.
function clothPhrase(accent,side,seconds){
    let hem,body;
    if(accent==='flourish'){
        // Gather before the turn. The lighter return swing trails the hips.
        const d=side==='L'?-1:1;
        hem=[.8,0,1.04,.18,1.48,.58,1.93,.31,2.34,.49,2.63,.35,3.12,0];
        body={Weight:[.38,0,.83,-.26*d,1.4,.78*d,2.24,-.57*d,2.97,.12*d,3.54,0],
            Lean:[.54,0,1.46,3.7*d,2.31,-2.9*d,3.18,0],
            SkirtFollow:[.74,0,1.61,.84*d,2.46,-.67*d,3.1,.15*d,3.63,0],
            TouchDip:[.46,0,.92,.24,1.52,.03,1.98,.19,2.39,.04,2.94,.18,3.56,0],
            AilisAngleY:[.22,0,.87,-13,1.62,5,2.64,2,3.5,0]};
    }else if(accent==='frillShake'){
        const sign=side==='L'?-1:1;
        hem=[.8,0,1.16,.49,1.44,.15,1.72,.58,2.02,.18,2.32,.46,2.67,.22,3.12,0];
        body={Weight:[.46,0,1.29,.43*sign,2.14,.28*sign,2.86,0],
            SkirtFollow:[.7,0,1.24,.49*sign,1.56,-.33*sign,1.86,.42*sign,2.16,-.26*sign,2.44,.29*sign,3.1,0]};
    }else if(accent==='curtsy'){
        hem=[.8,0,1.25,.49,1.74,.58,2.23,.55,2.68,.4,3.12,0];
        const knee=[.9,0,1.53,.41,1.96,.61,2.21,.57,2.93,0];
        body={TouchDip:[.87,0,1.47,.48,1.95,.93,2.14,.88,2.98,0],KneeL:knee,KneeR:knee,
            FormalBow:[.93,0,1.98,.79,2.31,.64,3.06,0],AilisAngleY:[.82,0,1.94,-19,2.31,-14,3.12,0]};
    }else if(accent==='showSkirt'){
        hem=[.8,0,1.16,.42,1.52,.58,2.07,.55,2.51,.57,3.12,0];
        body={TouchTip:[.41,0,1.33,-.23,2.27,.22,3.05,0],Weight:[.5,0,1.36,-.57,2.35,.53,3.1,0],
            TouchDip:[2.44,0,2.93,.23,3.45,0],FormalBow:[2.45,0,3.03,.37,3.58,0]};
    }else return;
    const {arms}=gathering(hem);
    const scale=seconds/3.84;
    for(const s of ['L','R']){
        arms[s]=arms[s].map(([t,...pose])=>[t*scale,...pose]);
        arms.hands[s]=arms.hands[s].map(([kind,on,off])=>[kind,on*scale,off*scale]);
    }
    const timed=Object.fromEntries(Object.entries({...body,TouchHem:hem}).map(([key,values])=>
        [key,values.map((v,i)=>i%2?v:v*scale)]));
    return compileBoard({duration:seconds,curves:[]},{...arms,seconds,body:timed})
        .filter(c=>armId.test(c.Id)||Object.hasOwn(timed,c.Id.slice(5)));
}
// Authoring directions are screen sides; a rest side retains the native drawing.
// Pinch the apron or a single skirt edge instead of reusing a full curtsy.
// Route the elbows and the native pinch drawing together; no ink overlay.
function gatherApron(score,id){
    const seconds=score.seconds,spec={seconds,hands:{},body:{}};
    const apron=id===77;
    for(const side of ['L','R']){
        const right=side==='R';
        const close=apron||id===87&&right;
        const lag=right?.038:0;
        const angle=apron?(right?48:43):close?74:110;
        const reach=apron?41:close?46:37;
        const flex=close?14:-6;
        const key=(u,a,h,z,b,depth,f,c,r)=>[(u+lag)*seconds,a,h,z,b,depth,f,c,r];
        spec[side]=[
            key(.102,1,.02,24,122,32,9,.06,.3),
            key(.163,-3,.05,26,104,37,2,.25,.7),
            key(.25,-6,.05,22,(angle+97)/2,reach-4,flex*.7,.5,.26),
            key(.36,-5,.08,27,angle+4,reach,flex,.91,.09),
            key(.477,-6,.13,30,angle-3,reach+1,flex,1,.09),
            key(.56,-5,.08,27,angle+1,reach,flex,.89,.08),
            key(.644,-6,.11,29,angle,reach,flex,1,.09),
            key(.716,-5,.07,26,angle+5,reach,flex,.86,.1),
            key(.79,-4,.05,25,(angle+105)/2,reach,3,.47,.32),
            key(.86,0,.03,25,112,34,5,.14,.62)
        ];
        spec.hands[side]=[['Pinch',(.163+lag)*seconds,(.855+lag)*seconds]];
    }
    if(id===19){delete spec.R;delete spec.hands.R}
    const curves=compileBoard({duration:seconds,curves:[]},spec);
    score.curves=score.curves.filter(c=>!armId.test(c.Id)&&c.Id!=='ParamTouchHem');
    score.curves.push(...curves.filter(c=>armId.test(c.Id)));
}

const retakeStories={
    6:[null,['thanks','rest']],
    211:[null,['cheek','rest']],
    244:[null,['thanks','rest']],245:[null,['rest','thanks']],
    299:[['rest','look'],['rest','cheer']],
    302:[['rest','cheer'],['rest','thanks']],303:[['rest','point'],['rest','fist']],
    307:[null,['rest','cheek'],['rest','thanks']],
    309:[['rest','look'],null,['rest','cheek']],
    311:[null,null,['thanks','rest']],312:[null,['stretch','stretch'],null],
    313:[null,['rest','listen'],['look','rest']]
};
const retakeRoles={
    36:['rest','cheek'],58:['point','palm'],63:['rest','point'],
    102:['thanks','rest'],110:['stretch','stretch'],133:['fist','rest'],
    146:['rest','point'],151:['cover','rest'],157:['bow','bow'],
    168:['thanks','rest'],170:['downcast','downcast'],324:['rest','listen'],
    167:['rest','thanks'],340:['cover','downcast'],
    21:['cough','rest'],55:['listen','rest'],
    76:['downcast','downcast'],98:['fist','rest'],121:['thanks','rest'],
    148:['rest','present'],243:['clasp','clasp'],89:['rest','hesitate'],
    31:['cheer','cheer'],64:['point','rest'],42:['hush','rest'],70:['cup','rest'],
    201:['downcast','rest'],202:['rest','downcast'],320:['thanks','rest'],
    126:['bow','bow'],127:['bow','bow'],128:['thanks','downcast'],139:['thanks','rest'],
    150:['first','second'],153:['hush','rest'],
    181:['cheek','rest'],182:['rest','cheek'],206:['paw','rest'],
    318:['rest','thanks'],
    326:['rest','stop'],329:['rest','palm']
};
