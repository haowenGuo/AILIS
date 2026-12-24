// Acting targets: output/imagegen/r12-maid-245-20261221/face.png, in reading order.
// Lid L/R, pupils X/Y, brow L/R, lips, jaw, head yaw/pitch/roll, blush, lid arc.
const studies={
  406:[.43,.44,-.27,-.74,.69,.68,-1,.05,-6,-17,-2,.43,.02],
  407:[.78,.77,.03,.12,-1,-1,-1,.08,2,-13,1,.53,0],
  408:[1,1,0,.1,.98,.97,-.75,.79,0,9,-2,.18,0],
  409:[.62,.69,-.94,-.1,-.63,-.36,-.83,.19,23,7,5,.92,0],
  410:[.47,.47,-.83,-.2,-.23,-.19,-.88,.03,-13,5,-3,.07,0],
  411:[.87,.88,0,.03,-.67,-.65,-.86,0,0,-10,0,.04,0],
  412:[.61,.89,.8,.16,-.84,.92,-.79,.24,12,-5,6,.12,0],
  413:[.94,0,.38,.12,.44,.23,.95,.77,-15,12,-6,.65,.96],
  416:[.98,.96,-.94,-.17,.94,.56,-.98,.62,-10,-7,3,.42,.01],
  417:[.26,.24,.23,-.62,-.32,-.23,-.52,.49,9,-18,6,.25,0],
  418:[.91,.95,.63,.31,-.14,.52,-.61,.07,13,9,-5,.19,.08],
  419:[.74,.76,.01,.29,-.68,-.64,-.59,.2,0,-20,0,.04,0]
};
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const ease=v=>clamp(v)**2*(3-2*clamp(v));
const bell=(t,at,width)=>ease(1-Math.abs(t-at)/width);
const hold=(t,start,peak,last,end)=>ease((t-start)/(peak-start))*ease((end-t)/(end-last));
const mix=(a,b,t)=>a+(b-a)*t;
const faceNames=['EyeLOpen','EyeROpen','EyeBallX','EyeBallY','BrowLY','BrowRY','MouthForm','MouthOpenY','AilisAngleX','AilisAngleY','AilisAngleZ'];
const limit={EyeLOpen:[0,1],EyeROpen:[0,1],MouthOpenY:[0,1],AilisAngleX:[-30,30],AilisAngleY:[-25,20],AilisAngleZ:[-6,6],
  Lean:[-6,6],FormalBow:[0,1],KneeL:[0,1],KneeR:[0,1],AnkleL:[-6,6],AnkleR:[-6,6],
  TouchDip:[0,1],TouchLift:[0,1],TouchSkip:[0,1],TouchPuff:[0,1],TouchSweep:[0,1],TouchBackStep:[0,1],TouchHem:[0,1]};
const range=[-1,1];
function study(id,t,put){
    const targets=studies[id],snap=id===408||id===407, late=id===406||id===417;
    const on=hold(t,.05,snap?.25:late?.46:.36,.69,.956);
    const glance=hold(t,.028,snap?.18:.236,.664,.9);
    for(let j=0;j<faceNames.length;j++){
        let v=targets[j],k=j===2||j===3?glance:on;
        if(j<2){
            k=hold(t,.04,id===413?.39:snap?.225:.37,id===413?.59:.72,.95);
            if(id===408||id===407)v-=.66*bell(t,.135,.092);
            if(id===413&&j===1)k=hold(t,.31,.397,.551,.642);
            if(id===417)v*=1-bell(t,.63,.1);
            if(id===406)v*=1-bell(t,.485,.086);
        }
        if(j===2&&id===416)v+=1.8*hold(t,.42,.49,.65,.79);
        if(j===2&&id===409)v+=.53*bell(t,.655,.109);
        if(j===7)v*=.86+.14*bell(t,.39,.18)-.38*bell(t,.69,.13);
        put(faceNames[j],v,k);
    }
    if(id===419){
        put('FormalBow',.52,on);
        put('EyeBallX',-.65,bell(t,.209,.149));
        put('AilisAngleX',-10,bell(t,.246,.18));
    }
    if(id===411)put('AilisAngleY',-15,bell(t,.437,.138));
    if(id===406){
        put('FormalBow',.41,on);
        put('EyeLOpen',.58,on);put('EyeROpen',.59,on);
        put('BrowLY',1,on);put('BrowRY',1,on);put('MouthOpenY',0,on);
        put('AilisAngleZ',-5,on);
        put('EyeBallX',.62,hold(t,.55,.65,.74,.9));
        put('MouthOpenY',.22,bell(t,.68,.134));
    }
    if(id===411){
        put('EyeLOpen',.67,on);put('EyeROpen',.67,on);
        put('BrowLY',-.93,on);put('BrowRY',-.94,on);
        put('AilisAngleY',-17,on);put('MouthForm',-1,on);
    }
    if(id===409)put('AilisAngleX',-7,bell(t,.325,.183));
    if(id===408)put('TouchDip',.39,bell(t,.24,.154));
    if(id===409||id===412||id===413||id===417||id===418)put('Lean',targets[10]*.54,on);
}
// The staging sheet chooses a beat explicitly, never from prompts, labels or ratings.
const beats={
    shy:[9,11,13,15,16,19,25,66,69,71,157,211],
    purr:[20,43,171,172,175,176,177,178,181,182,189,190,191,207,208,301,351,353,363,371],
    poise:[6,21,22,67,88,128,139,168,243,304,354],
    giggle:[4,7,27,28,48,63,169,235,236,244,245,309,318,320,340,360,368],
    cheer:[30,31,32,50,64,98,99,222,246,247,289,290,294,295,302,303,355,358,366],
    listen:[36,51,55,91,101,102,111,146,151,156,299,316,324,377,389],
    invitation:[37,40,53,92,93,94,95,104,114,179,180,212,213,216,217,237,238,241,242,352,357,362,365,370],
    proud:[42,46,47,133,148,153,341,385,392],
    ponder:[54,56,58,59,70,84,135,138,141,142,144,145,150,161,163,164,201,202,227,228,229,230,233,234,239,240,287,288,313,329,331],
    alarm:[61,81,82,85,86,89,225,226,248,376,391,393],
    nod:[96,121,126,127,130,131,291,325,384,386],
    refuse:[76,77,87,116,136,198,199,206,326,387,388],
    sleepy:[106,107,110,166,167,170,307,312,315,372,378,382],
    steps:[250,251,252,253,258,261,268,269,270,271,277,281,282,283,284,292,293,297,298,311,394,395,396,397,399,400,401,402],
    study:Object.keys(studies).map(Number)
};
export const actingPlan=new Map(Object.entries(beats).flatMap(([k,a])=>a.map(n=>[n,k])));

export function polish(score,item) {
    const id=Number(item.number),type=actingPlan.get(id);
    if(!type)return score;
    const count=Math.round(score.seconds*60), curves=new Map();
    const tracks=score.curves.map(c=>{
        const name=c.Id.slice(5);
        const track={...c,samples:c.samples.slice()};
        curves.set(name,track.samples);
        return track;
    });
    let f=0;
    const put=(name,v,k=1,add=false)=>{
        if(!k)return;
        let samples=curves.get(name);
        if(!samples){
            samples=new Float32Array(count+1);
            curves.set(name,samples);
            tracks.push({Id:'Param'+name,samples,lag:0,span:.2});
        }
        const [lo,hi]=limit[name]||range;
        samples[f]=clamp(add?samples[f]+v*k:mix(samples[f],v,k),lo,hi);
    };
    const side=item.play.side==='L'?-1:item.play.side==='R'?1:
        item.play.beats?.[0]?.performance?.leftHand?-1:1;
    const extra=(key,delta)=>put(key,delta,1,true);
    for(f=1;f<count;f++){
        const t=f/count;
        if(type==='study')study(id,t,put);
        else direct(id,type,t,side,put,extra);
    }
    const previous=score.illustrated.expression;
    const expression=(rig,avatar)=>{
        const face=previous(rig,avatar),t=rig.t/score.seconds;
        if(studies[id]){
            const k=hold(t,.05,.34,.65,.95);
            face.warmth=k*studies[id][11];face.lowerLid=k*studies[id][12];
            face.acting=k;
            face.lidTilt=({406:-5,407:10,409:4,410:1,411:4,412:3,416:-6,419:6})[id]||0;
            face.round=id===408?1:id===416?.4:0;
            face.oralWidth=id===416?.46:id===408?.23:.09;
        }
        if(['purr','giggle','cheer','invitation'].includes(type)){
            const k=hold(t,.08,.35,.66,.92);
            face.warmth=Math.max(face.warmth,.46*k);
            face.lowerLid=Math.max(face.lowerLid,.93*k);
        }
        if([61,81,86,156,161,201,202,376,411,406,190,206].includes(id)){
            const peak=hold(t,.076,.303,.625,.937);
            face.acting=peak;
            if([61,81,86,156,376].includes(id))face.round=id===376?1:.74;
            if(id===411)face.lidTilt=8;
            if(id===406)face.lidTilt=-8;
            if([190,206,86].includes(id)){face.oralWidth=.16;face.lowerLid=0}
            if(id===206||id===190)face.pout=peak;
            if(id===406){
                face.sad=1.25*peak;
                face.warmth=.03*peak;face.oralWidth=.35;
                face.lidTilt=-12;
            }
        }
        if(['study','refuse','poise','alarm'].includes(type))face.contour=true;
        if(id===382){
            face.acting=hold(t,.118,.32,.644,.877);
            face.round=.87;
        }
        if([389,391,393,394,395].includes(id)){
            face.posture=id;
            face.pressure=id===391?hold(t,.12,.276,.432,.774):
                id===393?hold(t,.211,.363,.576,.905):hold(t,.097,.407,.6,.944);
        }
        return face;
    };
    return {...score,curves:tracks,illustrated:{...score.illustrated,expression}};
}

function direct(id,type,t,side,put,extra){
    const at=(...ns)=>ns.includes(id);
    const beat=(c,w)=>bell(t,c,w);
    const main=hold(t,.105,.412,.615,.94), enter=beat(.223,.181), release=beat(.788,.145);
    const gaze=hold(t,.046,.228,.528,.77);
    const follow=beat(.629,.183);
    const d=at(11,15,21,36,48,55,69,71,76,84,116,151,161,163,167,313,388)?-1:side;
    const body=(x,y,z,lean,hip,k=main)=>{
        extra('AilisAngleX',x*k);extra('AilisAngleY',y*k);extra('AilisAngleZ',z*k);
        extra('Lean',lean*k);extra('Weight',hip*k);
        extra('HairFollow',z*.09*(beat(.48,.27)-release));
        extra('FringeFollow',-z*.068*beat(.47,.23));
        extra('SkirtFollow',hip*.66*follow);
    };
    const look=(x,y,k=gaze)=>{put('EyeBallX',x,k);put('EyeBallY',y,k)};
    const eyes=(open,k=main)=>{put('EyeLOpen',open,k);put('EyeROpen',open,k)};
    const mouth=(shape,gap,k=main)=>{put('MouthForm',shape,k);put('MouthOpenY',gap,k)};
    const brow=(l,r=l,k=main)=>{put('BrowLY',l,k);put('BrowRY',r,k)};
    const dip=k=>extra('TouchDip',k);
    const bend=k=>extra('FormalBow',k);
    if(at(297,298)){
        // Body, hands and hem are locked together in clothPhrase.
        look(.55*d,-.72,enter);look(.14*d,.04,main);
        put('AilisAngleZ',d*(-5*beat(.38,.22)+4*beat(.61,.2)));
        mouth(.88,.16);eyes(.12,beat(.593,.09));
        return;
    }
    if(at(289,290)){
        const load=beat(.258,.18),open=hold(t,.29,.46,.615,.865);
        put('TouchDip',.58*load+.14*beat(.773,.134));
        put('KneeL',.47*load);put('KneeR',.47*load);
        put('Weight',d*(.51*open-.32*load));put('Lean',d*(3.5*open-2*load));
        put('AilisAngleY',10*open-13*load);put('AilisAngleZ',-5*d*open);
        look(.6*d,.47,beat(.395,.16));look(0,0,follow);
        eyes(.03,load);eyes(.91,open);brow(.55,.55,open);mouth(.97,.39,open);
        extra('SkirtFollow',d*(.42*beat(.512,.17)-.25*release));
        return;
    }
    if(at(227,228)){
        const theta=2*Math.PI*(t-.31)/.4;
        const trace=hold(t,.225,.31,.71,.805);
        look(d*(.53-.33*Math.cos(theta)),.27*Math.sin(theta),trace);
        put('AilisAngleX',8*d,main);put('AilisAngleY',5*Math.sin(theta-.31)*trace);
        put('AilisAngleZ',d*(-4*main+2*trace*Math.cos(theta)));
        mouth(.72,.12);brow(.35);eyes(.05,release);
        return;
    }
    // Keep isolated head and gaze takes legible without a second,
    // unrelated acting beat. Leads are in fractions of a full phrase.
    const nod=beat(.468,.208),returning=beat(.736,.146);
    if(id===313){
        // Follow the eyes a fraction later; settle only after finding it.
        const left=hold(t,.052,.132,.238,.328),right=hold(t,.241,.365,.53,.675);
        const found=hold(t,.59,.732,.84,.965);
        const head=hold(t,.064,.193,.246,.41)-hold(t,.277,.432,.555,.699);
        look(-.99,-.29,left);look(.99,.35,right);look(-.43,.24,found);
        put('AilisAngleX',-28*head-8*found,hold(t,.003,.093,.89,.985));
        put('Lean',5.3*head,main);put('AilisAngleZ',-4.1*head,main);
        eyes(.02,beat(.28,.03));eyes(1,found);brow(.95,.84,found);
        mouth(-.71,.38,right);mouth(.98,.44,found);
        return;
    }
    if(at(372,376,377,378,382,384,385,386,387,388)){
        const intent=hold(t,.076,.372,.623,.93);
        if(id===372){
            const blink=hold(t,.29,.366,.396,.52);
            eyes(0,blink);mouth(.65,.03,follow);look(0,-.16,blink);
        }else if(id===376){
            eyes(.16,beat(.17,.105));eyes(1,intent);
            brow(.89,.91,intent);look(0,.14,intent);mouth(-.2,.27,intent);
        }else if(at(377,378,382)){
            const y=id===378?-1:id===382?.99:.06;
            put('AilisAngleX',0,intent);put('AilisAngleZ',0,intent);
            put('AilisAngleY',y*9,intent);
            if(id===377)look(.89,-.19,beat(.179,.12));
            if(id===382){
                put('AilisAngleY',-13,beat(.149,.121));put('AilisAngleY',11,intent);
                mouth(-.19,.12,intent);brow(.86,.88,intent);
            }
            look(0,y,hold(t,id===377?.17:.077,.31,.691,.872));
            eyes(id===378?.48:1,intent);brow(y*.4,y*.44,intent);
        }else if(id===387){
            const shake=beat(.271,.198)-beat(.514,.205)+.59*beat(.735,.153);
            put('AilisAngleX',28*shake,intent+.31*(1-intent));
            put('AilisAngleZ',-4*shake,intent);
            look(.65*shake,0,intent);eyes(.19,beat(.397,.072));mouth(-.54,0);
        }else if(id===388){
            look(.98,-.12,hold(t,.047,.184,.58,.781));
            put('AilisAngleX',28,intent);put('AilisAngleZ',3.3,intent);
            put('AilisAngleY',-4,intent);
        }else{
            const y=id===384?-24:id===385?17:6*enter-24*nod+4*returning;
            put('AilisAngleY',y,id===386?hold(t,.04,.18,.78,.96):intent);
            put('AilisAngleZ',id===385?-1.7:0,intent);
            look(.04,id===385?.57:-.62,id===386?nod:intent);
            eyes(id===384?.42:id===385?.99:.19,id===386?nod:intent);
        }
        return;
    }
    if(at(389,391,392,393)){
        const tight=hold(t,.104,.291,.47,.827);
        const slump=id===389?main:id===393?enter:0;
        put('FormalBow',.91,slump);
        put('AilisAngleY',-22,slump);eyes(.33,slump);
        if(id===391||id===393){
            for(const s of ['L','R'])put('TouchShrug'+s,.87,tight);
            put('TouchDip',.56,tight);eyes(.12,beat(.285,.085));
            put('AilisAngleY',id===391?-19:14,tight);
            put('AilisAngleZ',id===391?4:-3,tight);
            if(id===393){
                put('TouchBackStep',0);
                put('Weight',-.8,tight);put('Lean',4.4,tight);
                eyes(1,tight);brow(.79,.83,tight);mouth(-.58,.45,tight);
            }else{
                put('AilisAngleX',-9,tight);look(.8,-.6,tight);brow(.34,.73,tight);mouth(-.8,.04,tight);
            }
        }else if(id===389){
            eyes(.94,main);brow(.66,.7);look(0,.47,main);mouth(.65,.24,main);
            put('AilisAngleZ',-4.1,main);put('Lean',2.8,main);
        }else if(id===392){
            put('TouchDip',.51,enter);put('AilisAngleY',16,main);
            put('FormalBow',.4,enter);eyes(1,main);
        }
        return;
    }
    switch(type){
    case 'shy':
        body(19*d,-11,5*d,-3*d,.54*d,main-.42*follow);
        look(.91*d,-.58);look(-.48*d,.1,follow);
        eyes(.44,beat(.377,.15));brow(.52,.27);
        mouth(.47,.12,main);
        if(id===66||id===69)mouth(-.7,.41*beat(.336,.13),main);
        if(id===9){
            const glance=hold(t,.42,.518,.692,.839);
            put('AilisAngleY',-19,glance);put('AilisAngleX',21,glance);
            look(-.95,.21,glance);eyes(.6,glance);
        }
        if(id===15){put('AilisAngleX',-29,main);put('Lean',5.9,main);look(-1,-.39,main)}
        if(id===25){put('AilisAngleX',-24,follow);eyes(1,follow);look(.95,.27,follow);mouth(.74,.014,follow)}
        if(at(11,16,71)){
            put('AilisAngleX',id===71?-28:17*d,main);
            put('AilisAngleY',id===71?6:-18,main);
            look(id===71?-1:.96*d,-.2,main);
            if(id!==71)look(-.91*d,.66,beat(.626,.152));
            if(id===71){eyes(.12,beat(.395,.141));mouth(-.97,0)}
        }
        if(id===66){eyes(.39,follow);look(.86,-.53,follow);mouth(-.76,0,follow)}
        dip(.24*beat(.39,.22));
        break;
    case 'purr':
        body(d*9,-4,5.5*d,3*d,-.31*d,main-.32*follow);
        look(d*.61,.04);
        eyes(0,hold(t,.332,.445,.588,.71));
        mouth(.88,.36+.24*follow);brow(.33,.44);
        dip(.24*(beat(.426,.134)+.74*beat(.613,.108)));
        if(at(189,190,206))mouth(-.69,.2);
        if(at(191,181,182,301))put(d>0?'EyeROpen':'EyeLOpen',.99,main);
        if(id===190){mouth(-1,.29);brow(-.71,-.39);eyes(.8)}
        break;
    case 'poise':
        body(id===21?-20:5,-12,id===21?5:-3,1.9,-.28);
        look(id===21?-.95:.21,-.77);eyes(.57,main);mouth(-.45,.05);
        if(id===21||id===88){
            const cough=beat(.49,.092)+.82*beat(.627,.085);
            bend(.28*cough);eyes(0,cough);mouth(-.53,.38,cough);
        }
        if(at(128,139))brow(.78,.27);
        break;
    case 'giggle':{
        const smile=at(4,7,244,245,309,320)?.385:.54;
        body(-9*d,-8,5*d,-1.7*d,.28*d,main-.64*release);
        look(.58*d,-.23,enter);
        if(id!==320)eyes(0,beat(smile,.129));
        mouth(.96,.19+.49*beat(smile,.16)+.28*beat(.684,.08));
        brow(.28,.47);
        if(at(27,235,236,244,245))bend(.43*beat(.67,.22));
        if(id===63){eyes(1,follow);brow(.96,.96,follow);mouth(-.25,.47,follow)}
        if(id===27){bend(.48*main);put('AilisAngleY',-19,main);eyes(0,hold(t,.28,.397,.581,.73))}
        break;
    }
    case 'cheer':
        body(10*d,11,-5*d,2.9*d,-.48*d,main-.61*enter);
        eyes(0,hold(t,.357,.445,.554,.642));
        mouth(.98,.25+.61*beat(.468,.24));brow(.72,.6);
        look(.41*d,.15,enter);
        dip(.57*enter+.35*beat(.713,.145));
        if(at(31,50,246,247,302,355))extra('TouchSkip',.75*beat(.475,.206));
        if(id===30)put('TouchDip',.55*beat(.27,.17)+.31*beat(.64,.18));
        // The high five already retracts one heel in its original score.
        if(id===222)put('Lean',-4.9,main);
        break;
    case 'listen':
        body(14*d,-8,5.6*d,4.7*d,-.58*d);
        bend((at(36,55,151,389)?.46:.235)*main);
        look(-.52*d,.14,enter);look(0,.11,main);
        brow(.2,.64);mouth(at(51,156,324)?-.33:.66,.09+.13*follow);
        eyes(0,beat(.712,.069));
        if(at(51,111,156)){
            const rise=hold(t,.26,.432,.729,.941);
            put('AilisAngleY',12,rise);put('AilisAngleX',id===111?0:7,rise);
            look(0,.8,rise);eyes(1,rise);brow(.86,.74,rise);
            mouth(id===156?-.16:.92,id===111?.46:.156,rise);
        }
        break;
    case 'invitation':
        body(12*d,-5,-4*d,2.8*d,-.46*d);
        look(.65*d,-.39,beat(.305,.19));look(0,0,follow);
        mouth(.93,.36+.19*follow);brow(.23,.43);
        bend(.27*main);
        if(id===352)eyes(0,hold(t,.351,.441,.612,.71));
        if(at(40,95,179,180)){
            const welcome=hold(t,.164,.303,.427,.56);
            const nest=hold(t,.479,.633,.742,.889),side=id===95||id===179?-1:1;
            put('FormalBow',.025,welcome);put('AilisAngleY',8,welcome);
            mouth(1,id===95?.35:.71,welcome);look(0,0,welcome);
            eyes(0,nest);put('FormalBow',.53,nest);put('AilisAngleY',-19,nest);
            put('AilisAngleZ',side*6,nest);put('Lean',-3*side,nest);
            mouth(.88,.09,nest);
        }
        break;
    case 'proud':
        body(14*d,12,-5*d,-3*d,.4*d);
        look(d*.69,.16,enter);brow(.68,.21);
        mouth(.94,.43);put('EyeLOpen',0,beat(.51,.119));
        if(id===153){mouth(.01,.05);look(0,.05,main)}
        if(id===46){put('AilisAngleY',17,main);look(.31,-.9,main);eyes(.52,main);mouth(.98,0)}
        break;
    case 'ponder':{
        const pair=at(59,144,313,331),flip=pair?hold(t,.43,.61,.74,.91):0;
        const facing=pair?-main+2*flip:main;
        body(d*14,-3,-4*d,-2.3*d,d*.38,facing);
        look(d*(pair?-.86:.66),at(56,287,288)?-.79:.14);
        if(pair)look(.89,-.18,hold(t,.4,.52,.703,.88));
        else look(-.12,.07,follow);
        brow(.74,-.41);
        mouth(at(141,161,163,164,56,201,202)?-.51:.36,.18+.14*follow);
        if(at(56,141,161,163,164))eyes(.69,main);
        if(id===56){look(.11,-1,main);put('AilisAngleY',-16,main);eyes(.54)}
        if(id===141){look(-.61,.84,main);eyes(0,beat(.662,.085))}
        if(id===161){put('EyeLOpen',.44,main);put('EyeROpen',.94,main);brow(-.76,1);mouth(-.77,.28)}
        if(at(201,202)){look(-d*.98,.12,main);eyes(.51);brow(-.15,-.48)}
        if(id===164)put('AilisAngleY',-21,beat(.674,.134));
        break;
    }
    case 'alarm':{
        const shock=hold(t,.127,.293,.485,.802);
        body(-9*d,11,4.8*d,-4*d,.59*d,shock);
        dip(.53*beat(.277,.136));
        eyes(.22,beat(.133,.076));eyes(1,shock);brow(.98,.84,shock);
        look(.67*d,.17,beat(.34,.142));
        mouth(-.68,(at(86,89)?.17:.7)*shock,main);
        if(at(86,89))eyes(.66,follow);
        if(id===61){mouth(.92,.61,follow);eyes(.08,follow)}
        if(id===81){eyes(1,main);mouth(-.81,.58,main)}
        if(id===86){mouth(-1,.045,main);eyes(1,main);look(0,.073,main)}
        break;
    }
    case 'nod':{
        const bow=at(121,126,127,130,291);
        const k=bow?hold(t,.12,.434,.562,.85):beat(.408,.17)+.56*beat(.673,.14);
        body(0,-21,at(121,96)?2:0,.6,0,k);
        extra('AilisAngleY',6*enter+4*release);
        bend((bow?id===121?.49:.84:.24)*k);eyes(bow?0:.42,k);
        if(at(130,291)){dip(.56*k);put('FormalBow',1,k);put('AilisAngleY',-24,k)}
        if(!bow){
            put('AilisAngleY',12,enter);put('AilisAngleY',-24,k);
            bend(.51*k);put('TouchDip',.19,k);
            put('AilisAngleY',7,beat(.558,.084));
        }
        look(.03,-.7,k);mouth(at(126,127,130)?-.74:.83,.08);
        break;
    }
    case 'refuse':{
        const low=at(76,77,87);
        const turn=low?main:at(136,326,387)?beat(.31,.17)-beat(.516,.18)+.59*beat(.702,.153):main;
        body(23*d,low?-16:-2,4*d,3.8*d,-.51*d,turn);
        look(.93*d,low?-.81:-.1,gaze);mouth(-.94,.076);
        if(id===206){mouth(-1,.31);brow(-.7,-.85);eyes(.71)}
        if(id===136){put('AilisAngleX',29*turn,main);look(turn*.84,-.17,main)}
        if(at(77,87)){
            // Keep the authored pinch and hem on one clock.
            put('AilisAngleY',-24,main);put('FormalBow',id===77?.72:.33,main);
            put('Lean',id===77?-5:4,main);
            put('Weight',id===77?.72:-.64,main);
            if(id===87)dip(.51*beat(.4,.129)+.31*beat(.625,.103));
        }
        if(id===116){
            put('AilisAngleX',25,hold(t,.084,.28,.39,.544));look(.92,-.19,gaze);
            put('AilisAngleX',-26,follow);look(-.9,.16,follow);mouth(.5,.11,follow);
        }
        if(low){bend(.35*main);eyes(.46);brow(.56,.48)}
        else {eyes(.32,beat(.392,.133));brow(-.54,-.21)}
        break;
    }
    case 'sleepy':
        if(id===315){
            for(const [u,direction] of [[.073,-1],[.337,1],[.58,-1],[.904,1]]){
                const k=beat(u,.052);
                extra('Weight',direction*.45*k);extra('Lean',-direction*2.1*k);
                extra('AilisAngleZ',direction*3.6*k);look(direction*.64,.16,k);
                eyes(0,beat(u+.022,.007));mouth(.54,.04,k);
            }
            // Leave the native folded-arm interlude and loop seam alone.
            for(const [u,s] of [[.143,1],[.263,-1],[.674,1],[.841,-1]]){
                const k=beat(u,.058);
                look(-s*.97,.36,beat(u-.015,.043));
                put('AilisAngleX',s*22,k);put('AilisAngleZ',-s*5,k);
                put('Lean',4.6*s,k);put('Weight',-.91*s,k);extra('SkirtFollow',.65*s*beat(u+.013,.04));
                if(s===1){eyes(.06,beat(u+.012,.024));mouth(.88,.25,k)}
                else {put('FormalBow',.49,k);put('AilisAngleY',-13,k);brow(.66,.77,k)}
                put('TouchDip',.44,beat(u+.013,.027));
            }
        }else if(id===372){
            eyes(0,beat(.357,.071)+beat(.524,.066));mouth(.46,.03);
        }else if(at(378,382)){
            look(.26,id===378?-.82:.36,main);body(4,id===378?-14:11,3,1,.16);
            eyes(id===378?.53:1);brow(.42,.29);
        }else{
            const stretch=at(110,312),rest=at(166,167,170);
            body(-8*d,stretch?15:-15,5*d,2.6*d,-.4*d,main);
            eyes(0,hold(t,.258,.4,.622,.753));mouth(stretch?.87:rest?.39:-.52,stretch?.74:.32);
            dip(.38*(stretch?enter:follow));if(!stretch)bend(.27*follow);
        }
        break;
    case 'steps':{
        const feet=at(252,253,277,281,282,292,293),run=at(261,268,269,311,402),swish=at(283,284,399);
        const k=run?beat(.343,.187)-beat(.617,.176):swish?Math.sin(t*Math.PI*4)*main:main;
        body(d*10,feet?-19:-3,-4.2*d,feet?d*4.5:-d*4.6,d*.71,k);
        look(feet?.71*d:.36*d,feet?-.86:-.17,main);
        if(feet&&!at(252,253))bend(.46*main);
        if(run)dip(.38*(beat(.3,.153)+.56*beat(.587,.109)));
        if(feet)put('SkirtFollow',.22*d,main);
        if(id===400)extra('Lean',1.6*Math.sin(11*Math.PI*t)*main);
        if(at(250,251,270,271,397)){
            const support=id===397?d:-d;
            put('Weight',support*.82,main);
            put('Lean',-support*2.6,main);put('AilisAngleZ',support*3,main);
        }
        if(at(252,253,277,281,282,292,293)){
            if(at(252,253)){
                put('FormalBow',.56*hold(t,.15,.365,.576,.812));
                put('AilisAngleY',-24,hold(t,.095,.306,.603,.784));
            }else{
                if(id===277)put('TouchLift',.57,main);
                else dip(.2*main);
                put('AilisAngleY',-24,main);bend(.4*main);
            }
            look(.51*d,-1,hold(t,.16,.24,.71,.83));
        }
        if(id===402){
            const push=beat(.298,.142),land=beat(.633,.168);
            put('TouchDip',.34,push);
            put('Lean',2.6*d,push);put('Lean',-2.6*d,land);
            put('Weight',.72*d,push);put('Weight',-.72*d,land);
            put('TouchDip',.08,beat(.452,.138));
        }
        if(id===261){
            const load=hold(t,.112,.354,.482,.639),rise=beat(.68,.143);
            put('TouchDip',.59*load+.14*beat(.83,.12));put('FormalBow',.56,load);put('AilisAngleY',-17,load);
            put('KneeL',.58,load);put('KneeR',.58,load);
            put('AilisAngleY',10,rise);put('FormalBow',0,rise);
            put('Lean',-5,load);put('Lean',4,rise);
        }
        if(at(258,396)){
            put('TouchLift',.43*hold(t,.21,.41,.56,.79));put('TouchDip',.23*(enter+release));
            put('Weight',-.84,main);put('Lean',2.3,main);
        }
        if(at(283,284,399)){
            // No pinch here. The hem trails the weight shift instead of
            // rising on both sides independently of the hands.
            const sway=u=>beat(.36+u,.25)-.7*beat(.68+u,.24);
            put('Lean',2.8*d*sway(0));put('Weight',-.68*d*sway(0));
            put('SkirtFollow',.54*d*sway(.042));
        }
        if(at(394,395)){
            put('TouchDip',(id===394?.19:.55)*main);
            put('Lean',0,main);put('Weight',0,main);put('AilisAngleZ',0,main);
            put('AilisAngleX',0,main);
            for(const key of ['KneeL','KneeR'])put(key,id===394?.78:.47,main);
        }
        if(id===401)put('TouchDip',.56*beat(.26,.19)+.22*beat(.62,.15));
        if(id===400){
            const tremble=Math.sin(12*Math.PI*t);
            put('Lean',tremble*3.15,main);put('AilisAngleZ',tremble*-4.1,main);
            dip((.42+.38*tremble)*main);
            for(const key of ['TouchShrugL','TouchShrugR'])put(key,.49+.42*tremble,main);
            put('SkirtFollow',-.44*Math.sin(12*Math.PI*(t-.036)),main);
            put('HairFollow',.53*Math.sin(12*Math.PI*(t-.031)),main);
        }
        mouth(.72,feet?.09:.29);eyes(0,beat(feet?.644:.356,.083));break;
    }
    }
}
