import { validPerformance, paintedHand, sizeGain } from '../../electron/r12-performance.mjs';
import { reachScores, switchArt } from './r12-reach.js';
import { speechArm, wristKey } from './r12-spoken-arms.js';
import { gathering } from './r12-shy-stories.js';
import { compileBoard } from './r12-touch-boards.js';
import { joinArms } from './r12-joined-arms.js';

// Only borrow the registered wrist path, palm art and its contact deformers.
// No expression, head, body, leg or timing decision comes from a tap story.
const pairs = {
    捂脸:'C2', 捧脸:'E2', 比心:'B4', 捏裙角:'B2', 猫爪:'C1',
    张开双臂:'H1', 指脸颊:'H2', 理领结:'A4', 举拳欢呼:'H4'
};
const singles = {
    招手:'H3', 摊掌:'F3', 举拳:'H4', 托腮:'E2',
    轻掩嘴:'G2', 竖指:'E3', 伸手:'H1', 揉脸:'G1'
};
const styleMap = {
    // roll, vertical head bias, weight shift, flourish, speed
    矜持:[-2,-4,.22,-.14,.94], 俏皮:[4,1,.46,.31,1.11],
    优雅:[-3,-1,.28,.03,.87], 慌张:[2,-2,.36,.46,1.17],
    慵懒:[5,-3,.51,-.22,.82], 傲娇:[-4,4,.58,.16,1.03]
};
const clamp = (x,lo=-1,hi=1)=>Math.max(lo,Math.min(hi,x));
function smooth(v){const x=clamp(v,0,1);return x*x*(3-2*x);}
const pulse = (t,at,w)=>smooth(1-Math.abs(t-at)/w);
const ramp = (t,inAt,up,down,out)=>smooth((t-inAt)/(up-inAt))*smooth((out-t)/(out-down));
const times = (keys,k)=>keys.map((v,i)=>i%2?v:v*k);

function buildArms(p) {
    const both = pairs[p.hands];
    const folded = p.hands==='抱臂';
    if(p.hands==='捏裙角'){
        // The smaller grip has space for independent knees and a shallow bow.
        const {arms,hem}=gathering();
        return {seconds:3.84,peak:1.47,...arms,body:{TouchHem:hem,TouchTip:[.31,.17,.78,0,1.41,-.08,2.46,.08,3.16,0],
            SkirtFollow:[.65,0,1.34,-.05,2.47,.05,3.17,0]}};
    }
    const base = both && reachScores[both];
    const seconds = base?.seconds ?? (folded ? 5.8 : p.hands===paintedHand ? 3.1 : 3.2);
    const spec = {seconds, peak:base?.peak ?? seconds*.47, folded, hands:{}, body:{}};
    for(const side of ['L','R']){
        const id = both || singles[side==='L'?p.leftHand:p.rightHand];
        if(!id)continue;
        const src = reachScores[id];
        const arm = (!both && side==='R' || both && p.side==='右') && src.right || src;
        if(!both){
            const leadSide=p.side==='右'?'R':'L';
            const offset=p.leftHand && p.rightHand ? (side===leadSide ? -.045 : .17) : 0;
            speechArm(spec,side,id,arm,offset);
            continue;
        }
        const k=seconds/arm.seconds;
        spec[side]=arm[side].map(key=>wristKey(id,key[0]*k,key));
        spec.hands[side]=arm.hands[side].map(([kind,on,off])=>[kind,on*k,off*k]);
        for(const id of ['TouchCup'+side,'TouchPresent'+side,'TouchKnot','TouchHeartFit','TouchHem','TouchPuff']){
            if(arm.body[id])spec.body[id]=times(arm.body[id],k);
        }
    }
    if(p.hands==='交叠裙前'){
        spec.body.GatherHands=[.22,0,1.16,1,2.21,1,3.06,0];
        for(const s of ['L','R'])spec.body['ArmFront'+s]=[.26,0,.28,1,2.96,1,2.98,0];
    }
    return spec;
}

// This section of R12's LivingIdle is the approved two-arm fold, including
// its in-betweens. Keep the two arms together; leave its idle face and body out.
function foldArms(tracks,idle,joined) {
    const bank=new Map(idle.curves.map(c=>[c.Id,c.samples]));
    for(const {Id,samples} of tracks){
        if(!/^Param(Arc|Fold|Curl|ArmFront)/.test(Id))continue;
        const source=bank.get(Id).subarray(24*60,24*60+349);
        if(!joined){samples.set(source);continue;}
        // Roll the supporting elbow in first, then bring the other forearm
        // across. Keep the painted finger wrap and both contact pins locked
        // from frame 90 through 248. Release in reverse order.
        const lead=Id.endsWith('R')?1:-1;
        for(let i=0;i<source.length;i++){
            const f=i+lead*(7*pulse(i,49,39)-8*pulse(i,284,36));
            const j=Math.floor(f);
            samples[i]=source[j]+(source[Math.min(348,j+1)]-source[j])*(f-j);
        }
    }
}

// Directing is compositional: shoulders lead, the eyes arrive early and
// the loose hair/skirt settle later. All inputs are validated semantic labels.
function choreograph(spec,p,intensity,joined) {
    const {seconds,body}=spec, dir=p.side==='左'?-1:1;
    const [roll,pitch,weight,flair,speed]=styleMap[p.style] || [0,0,.12,0,1];
    const gain=(sizeGain[p.size]??1)*(.78+.35*intensity);
    const side=dir*gain, faceClose=['捧脸','捂脸','指脸颊','猫爪'].includes(p.hands) ||
        [p.leftHand,p.rightHand].some(v=>['揉脸','轻掩嘴','托腮'].includes(v));
    const bodyLimit=faceClose ? .65:1;
    // Keep contact and hand artwork at full scale, including at low intensity.
    const contact = {捏裙角:'B2',比心:'B4'}[p.hands];
    body.MouthOpenY=[seconds,0];
    if(contact==='B4'){
        body.TouchTip=reachScores.B4.body.TouchTip;
        body.Weight=reachScores.B4.body.Weight;
    }

    const key=(id,t,v)=>(body[id]??=[]).push(t*seconds,v);
    const held=t=>ramp(t,.02,.34,.65,.945);
    const look=t=>ramp(t,.01,.17,.62,.89);
    const beat=t=>{
        switch(p.rhythm){
            case '轻摆':return Math.sin(2*Math.PI*(t-.12))*.7;
            case '扭动':return Math.sin(4*Math.PI*(t-.05));
            case '轻颤':return Math.sin(14*Math.PI*t)*.16;
            case '弹一下':return pulse(t,.39,.16)-.4*pulse(t,.58,.1);
            case '双拍':return pulse(t,.31,.1)+.83*pulse(t,.55,.12);
            default:return 0;
        }
    };
    const sway=t=>held(t)*beat(t);
    const loose=['弹一下','双拍'].includes(p.rhythm);
    const tilt=t=>side*held(t)*(weight+(p.body==='侧倾' ? .54:0)+
        .75*(loose?0:beat(t))+.48*flair*Math.sin(5*Math.PI*t));
    const nod=t=>pulse(t,.4,.135)-.2*pulse(t,.57,.1);
    const lookBack=p.ending==='回望', finish=p.ending==='轻点头';
    const cheek=joined && !p.head ? Number(p.leftHand==='托腮')-Number(p.rightHand==='托腮') : 0;
    const giggle=joined && (!p.eyes || p.eyes==='轻眨' || p.eyes==='眯眼') &&
        (p.leftHand==='轻掩嘴'||p.rightHand==='轻掩嘴');
    const giggleSide=p.leftHand==='轻掩嘴'?1:-1;
    const headRoll=t=>cheek*4.4*ramp(t,.27,.47,.64,.83)+side*bodyLimit*((roll+(p.head==='歪头'?7:0))*held(t)
        -2.7*sway(t-.028)*smooth((.94-t)/.16)+flair*5*pulse(t,.3,.15));
    const gaze={注视:[0,0],低垂:[.05,-.68],望向一旁:[.85,.11],抬眼:[.14,.73]}[p.gaze]||[0,0];
    for(let i=1;i<=72;i++){
        const t=i/72,h=held(t),r=sway(t),b=tilt(t);
        const glance=lookBack?pulse(t,.78,.2):0;
        const tip=(p.head==='点头'?-12*nod(t):0)+(p.head==='低头'?-11:p.head==='微抬'?6:0)*h;
        const turn=p.head==='摇头'?9*Math.sin(5*Math.PI*t)*h:p.head==='侧看'?10*h:0;
        const depth=p.body==='前倾'?1:p.body==='后缩'?-.8:p.body==='挺身'?-.66:0;
        const bounce=loose ? .33*r:Math.abs(r)*.12;
        key('AilisAngleY',t,clamp(gain*bodyLimit*(pitch*h+tip-depth*5*h-4*r-
            (finish?8*pulse(t,.796,.118):0)),-15,8));
        key('AilisAngleX',t,clamp(side*bodyLimit*(turn+3.2*r-5*glance),-12,12));
        const laugh=giggle ? pulse(t,.482,.133)+.42*pulse(t,.607,.098) : 0;
        key('AilisAngleZ',t,clamp(headRoll(t)+(p.head?0:giggleSide*2.4*laugh),-6,6));
        if(giggle)key('MouthForm',t,.37*pulse(t,.52,.32));
        if(contact!=='B4')key('Weight',t,clamp(b+(p.legs==='换重心' ? .55*side*held(t-.025):0)));
        if(!contact)key('Lean',t,clamp(b*1.9,-3,3));
        if(!contact)key('TouchTip',t,clamp(.71*b+.15*side*r));
        const dip=(p.legs==='屈膝' ? .42:p.legs==='并膝' ? .2:0)+
            (p.body==='前倾' ? .36:p.body==='缩肩' ? .24:p.body==='后缩' ? .15:0);
        key('TouchDip',t,clamp(gain*(h*dip+bounce+.15*flair*pulse(t,.2,.15)),0,.72));
        if(!contact&&p.body==='前倾')key('FormalBow',t,.24*h*bodyLimit);
        if(p.legs==='抬脚')key(dir>0?'TouchLift':'TouchSkip',t,(dir>0 ? .52:.78)*held(t-.035));
        // Weight moves the pelvis. TouchStep is a travelling foot, not a hip control.
        if(p.legs==='换重心')key(dir>0?'KneeL':'KneeR',t,.35*held(t-.03));
        if(p.legs==='并膝'||p.legs==='屈膝'){
            key('KneeL',t,.36*h+.08*r);key('KneeR',t,.36*h-.08*r);
        }
        key('HairFollow',t,clamp(headRoll(t-.051)*.104));
        key('FringeFollow',t,clamp(-headRoll(t-.024)*.08));
        key('LockFollowL',t,clamp(headRoll(t-.043)*.076));
        key('LockFollowR',t,clamp(headRoll(t-.054)*.089));
        if(contact!=='B2')key('SkirtFollow',t,clamp(tilt(t-.052)*.52));

        let [x,y]=gaze;
        if(joined && !p.gaze && !p.head && !p.eyes){
            if(p.hands==='理领结')y=-.51*ramp(t,.18,.36,.53,.76);
            if(p.hands==='比心')y=-.32*pulse(t,.32,.18);
            if(p.hands==='捂脸')x=.49*ramp(t,.17,.34,.52,.74);
        }
        if(p.gaze==='躲闪'){
            x=.74-1.35*smooth((t-.31)/.14);y=-.42;
        } else if(p.gaze==='偷看'){
            const peek=pulse(t,.52,.19);
            x=.78-.93*peek;y=-.51+.83*peek;
        }
        key('EyeBallX',t,clamp(dir*(look(t)*x*(1-glance)-.4*glance)));
        key('EyeBallY',t,clamp(look(t)*y+.28*glance));
        for(const s of ['L','R']){
            const blink=pulse(t-(s==='L' ? .008:0),.285,.053);
            const close=p.eyes==='闭眼'?ramp(t,.17,.31,.59,.72):
                p.eyes==='眯眼' ? (giggle ? .28 : .54)*h:p.eyes==='睁大'?0:
                p.eyes==='单眼眨'?(s===(dir>0?'L':'R')?pulse(t,.41,.145):0):blink;
            // Eye IDs are anatomical, hand IDs screen-relative. Open the
            // eye on the side where the palm has already slipped away.
            const peek=joined && !p.eyes && p.hands==='捂脸'
                ? (s===(p.side==='右'?'R':'L') ? ramp(t,.38,.51,.558,.642) : ramp(t,.38,.51,.697,.79)) : 0;
            const smile=(p.eyes==='眯眼' ? .47 : .95)*laugh;
            key('Eye'+s+'Open',t,1-Math.max(close,peek,smile));
            key('Brow'+s+'Y',t,(p.eyes==='睁大' ? .54:flair*.58)*h+.18*laugh);
            if(p.body==='缩肩'&&!spec[s]&&!spec.folded)key('TouchShrug'+s,t,.38*h);
        }
    }
    return speed;
}

// One monotone clock drives the skeleton, contact constraints and discrete art.
// A pause stretches the performance, not the audio or the next scheduled beat.
function scoreClock(spec,p,speed,armSpan) {
    const pace=({舒缓:.85,轻快:1.2,迟疑:.95,先快后慢:1.08}[p.tempo]||1)*speed;
    const seconds=clamp((spec.folded?3.84:spec.seconds*.86)/pace+
        (p.ending==='多停一拍' ? .52:0),spec.folded?3.5:2.22,5.5);
    // With a known successor, land on the outward arc of the current pose
    // at the cut. Spend extra time around the gesture, not dragging the
    // wrists slowly up from rest. Never separate a grip from its contact keys.
    const linked=(spec.L || spec.R) && !spec.folded && Number.isFinite(armSpan) && armSpan>0;
    // Keep the fingertips together until the cut, before the heart's
    // authored release starts carrying both hands back down to the waist.
    const cut=p.hands==='比心' ? .626 : .68;
    const scale=linked ? clamp(armSpan/(seconds*cut),.74,1.95) : 1;
    const stretch=scale>1 ? Math.min(.44,(scale-1)*.66) : 0;
    const count=Math.round(seconds*scale*60), map=new Float32Array(count+1);
    let peak=0;
    for(let i=0;i<=count;i++){
        const f=i/count;
        const t=f+stretch*Math.sin(2*Math.PI*f)/(2*Math.PI);
        let u=t;
        if(p.tempo==='迟疑')u-=.081*pulse(t,.245,.19);
        if(p.tempo==='先快后慢')u+=.103*Math.sin(Math.PI*t);
        if(p.ending==='多停一拍')u+=.128*Math.sin(2*Math.PI*u);
        map[i]=u*spec.seconds*60;
        if(map[i]<spec.peak*60)peak=i+1;
    }
    return {count,map,peak,linked};
}

// Estimate time to the main gesture using the playback clock, without
// compiling five full sets of model curves on the audio-start path.
export function directedPeak(p) {
    const spec=buildArms(p);
    if(p.hands===paintedHand)spec.peak=spec.seconds*.5;
    if(p.hands==='张开双臂')spec.peak=spec.seconds*.47;
    return scoreClock(spec,p,styleMap[p.style]?.[4]??1).peak/60;
}

// Express a pin displacement in ArmArc's projected limb basis. Only the
// longitudinal lattice changes; palm scale, roll and finger art stay intact.
function pinOffset(bank,side,limb,dx,dy) {
    const k=bank.get('ParamArc'+limb+'K'+side),t=bank.get('ParamArc'+limb+'T'+side);
    const l2=dx*dx+dy*dy;
    return (i,x,y)=>{
        k[i]+=(x*dx+y*dy)/l2;
        t[i]+=(y*dx-x*dy)/l2;
    };
}

function stabilizePair(tracks,spec) {
    const bank=new Map(tracks.map(c=>[c.Id,c.samples]));
    const lean=bank.get('ParamLean'),tip=bank.get('ParamTouchTip');
    for(const side of ['L','R']){
        const left=side==='L',sign=left?1:-1;
        if(spec.acting.pair==='比心'){
            // Take the second sharp shrug out of the puff sleeve without
            // moving either elbow or disturbing the heart contact points.
            const offset=pinOffset(bank,side,'U',left?-78:78,left?206:215);
            const shrug=bank.get('ParamTouchShrug'+side);
            for(let i=0;i<shrug.length;i++){
                const difference=Math.max(0,shrug[i]-(left ? .18 : .24))*.91;
                shrug[i]-=difference;
                offset(i,sign*11*difference,-54*difference);
            }
        }else{
            // The shoulder sockets inherit Lean, while TouchTip also turns
            // the lower limbs. Share the resulting palm drift between the
            // two forearms, fading out before the lower palm unrolls.
            const offset=pinOffset(bank,side,'F',left?-148:126,left?201:199);
            const end=spec.seconds*60;
            for(let i=0;i<end;i++){
                const w=sign*ramp(i/end,.30,.47,.64,.76);
                offset(i,-4*w,(3+7*tip[i]+3*lean[i])*w);
            }
        }
    }
}

function retime(spec,tracks,p,speed,armSpan) {
    const {count,map,peak,linked}=scoreClock(spec,p,speed,armSpan);
    for(const track of tracks){
        const {Id,samples}=track;
        const dst=new Float32Array(count+1);
        for(let i=0;i<=count;i++){
            const f=map[i],j=Math.floor(f);
            dst[i]=switchArt(Id)?samples[j]:samples[j]+(samples[j+1]-samples[j])*(f-j);
            if(!['比心','捏裙角'].includes(p.hands)&&p.body==='缩肩'&&Id.startsWith('ParamTouchShrug')&&spec[Id.at(-1)])
                dst[i]=clamp(dst[i]+.11*ramp(i/count,.1,.31,.54,.77),0,1);
        }
        track.samples=dst;
    }
    const contact = p.hands==='捏裙角'?[48,187]:p.hands==='比心'?[90,122]:null;
    const nest=spec.acting?.pair==='交叠裙前';
    return {curves:tracks,seconds:count/60,directed:true,peak:peak/60,folded:spec.folded,
        wrists:!!(spec.L || spec.R),linked,grip:p.hands==='捏裙角',acting:spec.acting,
        // Palm-on-palm, not a prop grip: either hand can leave on a new beat.
        palmHold:nest ? [map.findIndex(f=>f>=91),map.findLastIndex(f=>f<=122)] : null,
        // Exact grip span in the retimed score, rather than a fixed percentage.
        contact:contact && [map.findIndex(f=>f>=contact[0]),map.findLastIndex(f=>f<=contact[1])]};
}

// Playback of saved poses only. New speech is validated against the current
// vocabulary before it reaches the renderer. Never reinterpret a style as size.
const legacySize = {克制:'小幅',自然:'中幅',活泼:'大幅'};
export function composePerformance(clips,performance,intensity=.5,joined=false,emotion,armSpan,previous,armDetail) {
    if(typeof performance?.size==='string' && Object.hasOwn(legacySize,performance.size))
        performance={...performance,size:legacySize[performance.size]};
    if(!validPerformance(performance,{painted:joined===true,emotion}))return null;
    const clip=clips.get('Listen'),idle=clips.get('Idle');
    if(!clip || idle?.duration!==50 || clip.duration<6)return null;
    const spec=buildArms(performance);
    const speed=choreograph(spec,performance,Number.isFinite(intensity)?clamp(intensity,0,1):.5,joined);
    if(joined)joinArms(spec,performance,previous,armDetail);
    // Unmodified base curves can alias the cached Listen clip. Never retime
    // those objects, or write the fold into the shared idle/voice samples.
    const tracks=compileBoard(clip,spec).map(c=>({...c, samples:c.samples.slice()}));
    if(joined && ['比心','交叠裙前'].includes(performance.hands))stabilizePair(tracks,spec);
    if(spec.folded)foldArms(tracks,idle,joined);
    return retime(spec,tracks,performance,speed,joined ? armSpan : undefined);
}
