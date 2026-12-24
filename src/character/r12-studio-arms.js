import {anchors as A,bindIllustratedArms} from './r12-illustrated-arms.js';
import {compileBoard} from './r12-touch-boards.js';

// The named holds share shoulder and elbow registration with the approved
// 15 takes. Keys are in the moving bow/face basis, not canvas positions.
const pose=(base,x=base[0],y=base[1],spin=base[2],palm=base[3])=>[x,y,spin,palm,...base.slice(4)];
const shift=(base,x,y,r=0)=>pose(base,base[0]+x,base[1]+y,base[2]+r);
const knot=pose(A.half,-48,61,32,'gather');
const fist=pose(A.arc,-104,41,8,'fist');
const paw=pose(A.half,-77,70,14,'paw');
const palm=pose(A.half,-94,111,24,'offer');
const offer=pose(A.pass,-80,140,47,'offer');
const point=pose(A.arc,-109,24,7,'point');
const temple=pose(A.cheek,-87,-35,5);
const tip=pose(A.jaw,-75,15,9,'point');
const cover=pose(A.jaw,-52,3,29);
const wide=[-195,94,-34,'wave',0,28,41,-80,36,.09,.19];
const glide=[-198,208,178,'rest',0,14,18,89,29,0,.08];
const hover=pose(A.apron,-114,230,147);
const loose=pose(A.down,-154,258,160);
const sides={
    '比心':'heart','捂脸':'hide','捧脸':'cup','猫爪':'paw','张开双臂':'wide','指脸颊':'tip',
    '理领结':'knot','举拳欢呼':'cheer','招手':'wave','摊掌':'palm','举拳':'fist','托腮':'cup',
    '轻掩嘴':'cover','竖指':'point','伸手':'offer','揉脸':'rub'
};
// Stage-left and stage-right roles for the original interaction story.
// No selection, emotion or spoken timing is inferred from dialogue.
const touches={
    D1:'temple',E1:'please',F1:['bunny','bunny'],G1:'rub',H1:['wide','wide'],
    D2:'wave',E2:['cup','cup'],F2:'hush',G2:'cover',H2:['tip','tip'],
    A2:['tip','rest'],C2:['hide','peek'],C4:['hip','hip'],
    boop:'tip',winkCode:'wink',noNo:'no',faceFrame:['cheek','cheek'],sideEye:'jaw',
    caught:['shy','shy'],cheek:'cheek',pout:['paw','jaw'],squint:'rub',giggle:['rest','laugh'],
    peekAway:['hide','rest'],D3:'offer',E3:'no',F3:'palm',G3:'paper',H3:'wave',
    B1:['rest','high'],B4:['heart','heart'],C3:['promise','rest'],snatch:'snatch',airCircle:'circle',
    palmBeat:'tap',afterYou:'present',baton:'baton',thankYou:'thanks',catchPalm:'catch',
    ripple:'ripple',offer:'offer',clasp:['knot','knot'],wave:'wave',highFive:'high',
    D4:'snatch',E4:['plane','plane'],F4:'toe',H4:['cheer','cheer'],
    B3:['swing','balance'],footFlick:'swing',windUp:['run','swing'],
    quietFeet:'hover',balance:'balance',tickle:'paw',peek:['hover','look'],toe:'toe',
    hemCheck:'hem',fanSkirt:'fan',frillShake:'shake',teaTray:['tray','tray'],spotlight:'present',
    tidy:'hem',taDa:'wide',flourish:['fan','fan'],showSkirt:['fan','fan'],A3:'temple',bounce:'wink',
    sparkle:'please',A4:['knot','knot']
};
const builtin={
    Think:['rest','jaw'],Welcome:['wide','wide'],Present:['rest','present'],Cheer:['cheer','cheer'],
    Surprise:['shy','shy'],Curious:['look','rest'],Thanks:['thanks','rest'],FarewellWave:['rest','wave'],
    CompareSides:['first','second'],WarmThanks:['knot','knot'],SoftCheer:['paw','fist'],Yawn:['rest','yawn'],
    FormalBow:['hem','hem'],stretch:['bunny','bunny'],rhythm:['run','run']
};

export function roles(p,accent,motion,side){
    if(p){
        if(p.hands==='轻轻贴脸')return p.side==='右'?['rest','cheek']:['cheek','rest'];
        return ['leftHand','rightHand'].map(k=>sides[p.hands||p[k]]||'rest');
    }
    const route=touches[accent]||builtin[accent]||builtin[motion];
    if(!route)return ['rest','rest'];
    if(Array.isArray(route))return route;
    return side==='L'?[route,'rest']:['rest',route];
}

// Anticipation, focal hold and secondary accent. Returning via an open
// intermediate prevents a sudden reversal when a fingertip changes side.
function phrase(name,right){
    const mirror=right?1:-1, w=A.wave(-143,-5,-8);
    switch(name){
    case 'hover':return [hover,shift(hover,16,-17),shift(hover,3,-2)];
    case 'heart':return [A.half,A.heart,A.heart];
    case 'knot':return [A.half,knot,shift(knot,2,4,-4)];
    case 'thanks':return [A.half,pose(knot,-38,89,38),pose(knot,-36,86,34)];
    case 'hide':return [A.shy,A.hide,shift(A.hide,-6,4,-4)];
    case 'peek':return [A.shy,A.hide,shift(A.cheek,-5,0,3)];
    case 'cup':return [A.collar,A.cup,shift(A.cup,-3,1,1)];
    case 'cheek':return [A.collar,A.cheek,shift(A.cheek,2,-3,-4)];
    case 'jaw':return [A.half,A.jaw,shift(A.jaw,2,-3)];
    case 'tip':return [A.collar,tip,shift(tip,-4,2,-6)];
    case 'rub':return [A.collar,pose(A.cheek,-71,3,8,'paw'),pose(A.cheek,-67,-11,1,'paw')];
    case 'shy':return [A.collar,A.shy,shift(A.shy,-6,4,5)];
    case 'cover':case 'laugh':return [A.collar,cover,shift(cover,3,name==='laugh'?-7:-2,3)];
    case 'yawn':return [A.collar,shift(cover,0,-7),shift(cover,2,-11,-1)];
    case 'hush':return [A.collar,pose(tip,-29,31,15),pose(tip,-26,25,15)];
    case 'temple':return [A.jaw,temple,shift(temple,-13,14,-11)];
    case 'please':return [A.arc,pose(point,-103,1,11),pose(point,-101,-6,12)];
    case 'bunny':return [A.arc,pose(w,-108,-14,9),pose(w,-122,-4,-4,'paw')];
    case 'wink':return [A.arc,pose(w,-119,-18,7),pose(w,-127,-3,-6,'paw')];
    case 'cheer':return [paw,pose(fist,-116,1,-4),shift(fist,-4,-19,-7)];
    case 'fist':return [paw,fist,shift(fist,6,-13,4)];
    case 'paw':return [A.half,shift(paw,0,-14),shift(paw,3,-5,6)];
    case 'point':return [A.half,point,shift(point,3,-7,3)];
    case 'no':return [A.half,shift(point,-5,0,-13),shift(point,13,1,15)];
    case 'circle':return [shift(point,-11,26,-10),shift(point,6,-6,3),shift(point,27,20,14)];
    case 'baton':return [A.half,point,shift(point,18,39,23)];
    case 'paper':return [fist,shift(fist,-6,-7),w];
    case 'promise':return [A.half,pose(point,-78,59,19,'curl'),pose(point,-75,56,22,'curl')];

    case 'wave':return [w,A.wave(-125,0,13),shift(w,-5,2,-3)];
    case 'high':return [A.arc,pose(w,-136,-27,2),pose(w,-141,-16,-3)];
    case 'wide':return [A.arc,wide,shift(wide,5,6,1)];
    case 'palm':return [A.half,palm,shift(palm,4,-8,-7)];
    case 'offer':return [A.pass,offer,shift(offer,12,-4,6)];
    case 'catch':return [offer,shift(offer,12,6),pose(A.half,-77,109,23,'paw')];
    case 'snatch':return [offer,shift(offer,5,4),paw];
    case 'present':return [A.half,palm,pose(wide,-179,98,-32,'offer')];
    case 'tap':return [palm,shift(palm,12,22,12),shift(palm,0,-7)];
    case 'ripple':return [offer,palm,pose(A.half,-114,47,1,'rest')];
    case 'first':return [A.half,palm,shift(palm,-1,34,12)];
    case 'second':return [A.pass,shift(palm,0,34,12),palm];
    case 'tray':return [A.pass,pose(palm,-106,135,1),pose(palm,-105,131,3)];
    case 'toe':return [hover,pose(hover,-108,239,147,'point'),pose(hover,-100,249,141,'point')];
    case 'plane':return [glide,shift(glide,-63,-49,28),shift(glide,-48,-38+mirror*9,21)];
    case 'balance':return [glide,shift(glide,-47,-27,23),shift(glide,-28,4,8)];
    case 'run':return [A.waist,paw,shift(paw,-24,68,53)];
    case 'swing':return [glide,shift(glide,-16,-12),hover];
    case 'hip':return [hover,[-126,144,62,'paw',0,21,34,1,55,0,.06],
        [-123,138,59,'paw',0,22,34,1,55,0,.08]];
    case 'look':return [hover,shift(hover,14,1),shift(hover,-5,-8)];
    case 'hem':return [hover,shift(A.apron,-17,1,11),shift(A.apron,-65,4,20)];
    case 'fan':return [hover,glide,shift(glide,-16,3,9)];
    case 'shake':return [hover,shift(hover,-47,-2),shift(hover,-36,-21,-4)];
    default:throw Error('No R12 gesture: '+name);
    }
}

// Key-pose plates contact.png, open.png and weight.png. Do not mirror the
// drawing itself: screen coordinates are resolved by illustratedWrist.
function stagedPhrase(name,right,id){
    const at=(...list)=>list.includes(id);
    const reach=(x,y,r=-27,hand='offer')=>pose(wide,x,y,r,hand);
    // Keep a straight line through the wrist. The open-palm painting
    // follows that axis, whereas the 'offer' drawing curls back inward.
    const present=reach(-208,73,-65,'wave');
    const ask=reach(-193,114,-59,'wave');
    const wait=pose(A.half,-120,124,-4,'rest');
    const lifted=pose(A.arc,-134,2,-6,'rest');
    const touch=(x,y,r,p='rest')=>pose(A.jaw,x,y,r,p);
    const frame=pose(A.collar,-89,47,14,'rest');
    const down=pose(A.apron,-74,207,155);
    const pair=at(59,144,150,331);
    switch(name){
    case 'listen':return [frame,touch(-67,-25,7,'cup'),touch(-55,-19,9,'cup')];
    case 'cough':return [frame,touch(-24,-21,16,'fist'),touch(-21,-25,14,'fist')];
    case 'knot':
        if(id===88)return right?[frame,pose(A.half,-74,77,39),pose(A.collar,-55,38,36)]:
            [A.half,pose(A.collar,-49,31,28),pose(A.half,-67,86,33)];
        return right?
        [A.half,pose(A.half,-61,86,32),pose(A.half,-68,98,42)]:
        [frame,pose(A.collar,-63,39,44,'curl'),pose(A.collar,-58,35,47,'curl')];
    case 'bow':return [pose(down,-79,199,139),pose(down,-33,225,150),pose(down,-36,225,153)];
    case 'downcast':return [down,pose(down,-91,237,165),pose(down,-93,238,163)];
    case 'release':return [glide,shift(glide,-16,-16,13),shift(glide,9,11,1)];
    case 'stop':return [A.arc,A.wave(-144,28,-8),A.wave(-154,33,-13)];
    case 'paw':return [frame,pose(A.collar,-67,34,26,'paw'),pose(A.collar,-53,23,27,'paw')];
    case 'cover':case 'laugh':
        return [frame,touch(-38,-8,31,'gather'),touch(-32,-13,27,'gather')];
    case 'tip':return [frame,touch(-71,1,25,'point'),touch(-65,-5,22,'point')];
    case 'hush':return [frame,touch(-15,11,13,'point'),touch(-14,10,13,'point')];
    case 'cheek':return [frame,touch(-51,-1,4,'cup'),touch(-41,-6,2,'cup')];
    case 'temple':return id===301?
        [lifted,[-102,-74,15,'point',.91,22,58,-84,25,.42,.53],[-97,-78,19,'point',.91,22,55,-84,25,.46,.51]]:
        [lifted,touch(-89,-71,15),touch(-83,-79,16)];
    case 'rub':return at(107,207,208)?
        [frame,touch(-70,-67,18,'paw'),touch(-62,-60,18,'paw')]:
        [frame,touch(-58,-10,10,'paw'),touch(-55,1,14,'paw')];
    case 'bunny':return [lifted,[-104,-143,6,'rest',.45,77,60,-89,22,.32,.54],
        [-91,-151,12,'rest',.51,83,65,-86,22,.35,.5]];
    case 'stretch':return [A.arc,[-203,-139,-9,'rest',.1,81,24,-102,21,.19,.64],
        [-242,-158,-25,'rest',.1,95,25,-119,22,.13,.61]];
    case 'wide':
        if(id===110)return [A.arc,A.wave(-161,-43,-19),A.wave(-184,-36,-25)];
        if(at(40,95,179,180,352))return [
            reach(-181,134,-31,'rest'),reach(-242,114,-48,'rest'),
            id===352?reach(-237,90,-52,'rest'):pose(A.half,right?-66:-77,right?93:126,53,'gather')
        ];
        return [lifted,reach(-202,33,-35,'wave'),reach(-210,13,-40,'wave')];
    case 'cheer':case 'fist':return [paw,pose(fist,-128,17,2),pose(fist,-138,-14,-4)];
    case 'point':return [A.arc,pose(point,-128,-6,-5),pose(point,-136,6,-13)];
    case 'no':return [A.arc,pose(point,-138,12,-16),pose(point,-111,10,13)];
    case 'palm':
        if(pair)return [wait,right?ask:present,right?present:ask];
        if(at(47,148))return [wait,present,reach(-224,47,-61,id===148?'point':'wave')];
        return [wait,ask,shift(ask,-24,-19,-11)];
    case 'offer':
        if(id===114)return [wait,present,pose(A.half,-122,77,9,'cup')];
        return [wait,reach(-213,156,-62,'wave'),reach(-201,123,-69,'wave')];
    case 'first':return [wait,present,ask];
    case 'second':return [wait,ask,present];
    case 'catch':return [wait,reach(-181,100,-19,'wave'),pose(A.half,-124,90,5,'paw')];
    case 'present':return [wait,present,reach(-224,45,-59,id===148?'point':'wave')];
    case 'tray':return phrase(name,right);
    case 'clasp':return [A.pass,pose(A.pass,-49,right?168:145,63,'rest'),pose(A.pass,-48,right?155:133,65,'rest')];
    case 'hesitate':return [A.half,pose(A.collar,-63,78,28,'fist'),pose(A.collar,-73,69,20,'fist')];
    case 'circle':return [pose(point,-95,43,16),pose(point,-139,-8,-8),pose(point,-171,58,-24)];
    case 'baton':return [lifted,pose(point,-162,-24,-12),pose(point,-89,91,54)];
    case 'tap':return [wait,shift(ask,-7,27,-6),shift(ask,1,-42,9)];
    case 'ripple':return [ask,reach(-191,68,-30,'wave'),reach(-210,118,-72,'wave')];
    case 'high':return id===222?[A.arc,[-122,-73,2,'wave',.1,22,49,-94,21,.21,.37],A.wave(-126,-22,5)]:
        [A.arc,A.wave(-144,-38,-3),A.wave(-130,-45,8)];
    case 'snatch':return [ask,reach(-169,115,-19),pose(paw,-88,61,4)];
    case 'plane':case 'balance':{
        const open=[-278,157,237,'rest',0,right?36:30,16,124,32,0,.08];
        return [shift(glide,-14,4,18),shift(open,0,right?-13:14),shift(open,2,right?13:-12)];
    }
    case 'toe':return [hover,pose(hover,-133,249,158,'point'),pose(hover,-111,272,163,'point')];
    case 'fan':return [hover,pose(hover,-143,265,167),pose(glide,-201,253,179)];
    case 'hem':return [hover,pose(A.apron,-85,213,146),pose(hover,-154,266,159)];
    default:return phrase(name,right);
    }
}
const low=new Set(['downcast','bow','release','hover','swing','plane','balance','hip','toe','look','hem','fan','shake']);
function linkPalms(route){
    const keys=[];
    for(const [u,p] of route){
        const prev=keys.at(-1);
        if(prev){
            const [t,q]=prev;
            // Don't turn a closed thumb through an extended index finger.
            if((q[3]==='wave' && ['gather','fist'].includes(p[3])) ||
               (p[3]==='wave' && ['gather','fist'].includes(q[3]))){
                keys.push([(t+u)/2,p.map((v,i)=>i===3?'rest':(q[i]+v)/2)]);
            }
        }
        keys.push([u,p]);
    }
    return keys;
}

// #109: carry the open hand past the outside of the bodice. Turn the
// fingers into the cheek only after the elbow has come under the wrist.
function supportCheek(){
    const low=pose(A.waist,-123,206,118);
    const rise=pose(A.pass,-117,147,59,'rest');
    const turn=pose(A.collar,-99,77,18,'cup');
    const near=pose(A.jaw,-56,28,6,'cup');
    return [
        [.138,low],[.199,rise],[.32,turn],[.435,near],
        [.522,A.cup],[.684,shift(A.cup,-3,1,1)],
        [.747,shift(near,-4,3)],[.802,shift(turn,-3,1,2)],
        [.848,shift(rise,-5,1,3)],[.885,shift(low,-6,5,6)]
    ];
}

function authoredRoute(id,right,part){
    if(part.accent==='airCircle'){
        // A single closed loop outside the cheek; carry the elbow with
        // the wrist so the fingertip traces a circle rather than pivoting.
        const ring=Array.from({length:13},(_,i)=>{
            const a=i*Math.PI/6;
            return [.31+i/30,pose(point,-156+46*Math.cos(a),44-48*Math.sin(a),-4+9*Math.cos(a))];
        });
        return [[.13,pose(A.waist,-111,217,132)],[.219,A.pass],[.273,pose(A.half,-102,81,28,'point')],
            ...ring,[.771,pose(A.half,-98,94,37,'rest')],[.824,A.pass],[.889,pose(A.waist,-117,214,128)]];
    }
    if(part.accent==='F4'){
        const aim=pose(hover,-107,238,161,'point');
        return [[.14,loose],[.238,pose(hover,-121,185,119)],[.33,pose(hover,-119,213,149,'point')],
            [.425,aim],[.51,shift(aim,-3,-9,-4)],[.574,shift(aim,0,1)],
            [.702,pose(hover,-135,224,152,'rest')],[.845,loose]];
    }
    if(part.accent==='spotlight'){
        const high=A.wave(-198,-71,-25);
        return [[.12,pose(A.waist,-114,220,126)],[.195,A.pass],[.275,knot],
            [.362,pose(A.arc,-139,32,-6)],[.468,high],[.554,shift(high,-9,6,-12)],
            [.654,shift(high,5,16,4)],[.764,pose(A.arc,-168,52,9)],[.824,A.pass],
            [.885,pose(A.waist,-119,217,127)]];
    }
    if(id===109 && right)return supportCheek();
    if(id===193){
        // Lead from the lower sleeve. Rest the open hand on the waist
        // rather than hauling a closed fist straight up under the shoulder.
        const hip=[-131,164,93,'rest',0,14,18,23,39,0,.06];
        const low=pose(A.waist,-156,214,150,'rest');
        const lag=right?.029:0;
        return [[.14,low],[.27+lag,shift(hip,-21,36,28)],[.4+lag,hip],
            [.54,shift(hip,7,3,-6)],[.68,shift(hip,1,0)],[.803,shift(hip,-18,34,29)],[.88,low]];
    }
    if(id===194 || id===195){
        // Lock to the moving nose as the index straightens.
        const low=pose(A.waist,-119,209,128),up=pose(A.collar,-90,68,29,'point');
        const near=pose(A.jaw,-57,18,12,'point'),nose=pose(A.jaw,-23,-2,14,'point');
        return [[.136,low],[.21,A.pass],[.289,up],[.382,near],[.484,nose],
            [.577,shift(nose,0,1)],[.693,near],[.763,up],[.826,A.pass],[.88,low]];
    }
    if(id===224){
        const low=pose(A.waist,-120,213,137);
        const hook=pose(A.arc,-131,32,-4,'pinky');
        return [[.14,low],[.216,A.pass],[.32,pose(A.half,-116,92,23,'fist')],
            [.46,hook],[.558,shift(hook,13,7,18)],[.674,shift(hook,-2,-3,1)],
            [.757,pose(A.half,-119,89,23,'fist')],[.817,A.pass],[.885,low]];
    }
    if(id===231 || id===232 || id===321){
        const low=pose(A.waist,-146,216,145);
        const arc=[-229,190,225,'rest',0,15,23,-38,37,.02,.09];
        const open=[-257,97,290,'wave',0,24,25,-62,28,.04,.1];
        const give=id===321?shift(open,16,-20,8):shift(open,-9,16,-7);
        return [[.135,low],[.24,arc],[.415,give],[.56,shift(give,-8,-10,4)],
            [.69,shift(give,3,-2)],[.807,arc],[.881,low]];
    }
    const start=[[.138,pose(A.waist,-93,213,129)],[.21,A.pass],[.268,A.half]];
    const end=[[.765,A.arc],[.821,A.pass],[.88,pose(A.waist,-121,217,125)]];
    if(id===6)return [...start,[.333,knot],[.408,shift(knot,1,3)],[.494,A.half],
        [.563,A.arc],[.646,wide],[.708,shift(wide,3,6)],...end];
    // #007: meet the other hand during the first beat, then wave alone.
    // The left hand uses the ordinary heart release, not a second pose.
    if(id===7 && right)return [[.118,start[0][1]],[.163,A.pass],[.201,A.half],
        [.249,A.heart],[.315,A.heart],[.38,A.half],
        [.565,A.arc],[.618,A.wave(-144,-4,-11)],[.674,A.wave(-124,0,12)],
        [.72,A.wave(-144,-4,-11)],...end];
}
function armPath(parts,s){
    const id=parts[0].retake;
    if([287,288].includes(id)){
        const low=pose(A.waist,-102,222,129);
        const prepare=pose(A.waist,-87,186,87,'rest');
        const shelf=[-122,143,48,'offer',0,24,19,-20,33,.02,.04];
        // Lift both hands under the imaginary tray in the same plane.
        return linkPalms([[.132,low],[.222,prepare],[.317,shift(shelf,9,33,6)],
            [.456,shelf],[.58,shift(shelf,0,-7)],[.704,shift(shelf,1,-3)],
            [.801,prepare],[.88,low]]);
    }
    if([40,95,179,180].includes(id)){
        // A hug is directed towards the viewer. Hold on the inward sweep
        // with the elbows wider than the palms, not with palms touching.
        const low=pose(A.down,-157,259,165);
        // Unwrap the angle at 180°: rise on the outside of the elbow.
        const arc=[-231,192,237,'rest',0,14,26,-47,38,.02,.12];
        const open=[-251,107,297,'wave',0,24,28,-64,33,.04,.11];
        const close=[-123,s?98:113,72,'gather',0,24,30,-42,28,.07,.13];
        const lag=s===Number(id===180)?.021:0;
        const near=[-180,76,-5,'rest',0,24,34,-73,28,.06,.12];
        const upper=s===Number(id===40||id===179);
        const fold=[3,upper?59:117,upper?57:82,'rest',0,-4,42,-48,43,.32,.21];
        const settle=[[.504+lag,near],[.569+lag,close],[.672+lag,fold],[.724+lag,shift(fold,4,3,1)]];
        // stageArms unwraps the final rest key in the same revolution.
        const lower=pose(A.waist,-121,215,126);
        return linkPalms([[.133,low],[.214,arc],[.327,open],[.438+lag,shift(open,8,-12,8)],
            ...settle.map(([t,p])=>[t,shift(p,0,0,360)]),
            [.803,shift(A.pass,0,0,360)],[.884,shift(lower,0,0,360)]]);
    }
    if(id===261){
        const prime=pose(A.pass,-106,134,56,'fist'),low=pose(A.waist,-119,204,122);
        const launch=s?pose(A.collar,-91,51,17,'fist'):pose(A.arc,-142,-39,-7,'fist');
        return linkPalms([[.135,low],[.216,A.pass],[.314,prime],[.487,shift(prime,-14,20,7)],
            [.573,pose(A.half,-112,75,20,'fist')],[.654,launch],[.72,shift(launch,8,10,3)],
            [.807,A.pass],[.881,low]]);
    }
    if(id===299&&s){
        const low=pose(A.waist,-96,209,131),near=pose(A.collar,-85,51,36,'gather');
        return linkPalms([[.139,low],[.218,A.pass],[.341,near],[.464,A.jaw],
            [.558,near],[.651,pose(fist,-121,13,9)],[.72,pose(fist,-121,31,3)],[.808,A.pass],[.88,low]]);
    }
    const route=[];
    for(let index=0;index<parts.length;index++){
        const part=parts[index];
        const role=part.arms[s];
        const [a,b,c]=part.retake?stagedPhrase(role,s,part.retake):phrase(role,s);
        const first=index===0,last=index===parts.length-1;
        // The opposite hand starts slightly later unless both hands meet.
        const lag=(s && part.arms[0]!==role) ? .018:0;
        const at=(t,p)=>{
            const u=part.start+(part.end-part.start)*t;
            route.push([parts.length>1 ? .074+u*.845 : u,p]);
        };
        const ground=low.has(role);
        const quick=part.p?.tempo==='轻快'||part.p?.tempo==='先快后慢';
        if(first){
            at(parts.length>1 ? .225:.135,ground?shift(hover,-36,16,11):pose(A.waist,-93,213,129));
            if(!ground)at(parts.length>1 ? .324:.207,A.pass);
        }else at(.11,ground?hover:A.half);
        const contact=role==='heart';
        at((first&&parts.length>1 ? .49:quick ? .314:.36)+lag,
            first && parts.length>1 && role==='hide'?A.collar:a);
        at((first&&parts.length>1 ? .62:quick ? .452:.504)+lag,b);
        if(last && parts.length===1 && ['wave','rub','paw','run','cheer','no','baton','shake','tap'].includes(role)){
            at(.597+lag,c);at(.689+lag,b);
        }else at((last?(contact ? .70:.666):.811)+lag,c);
        if(last){
            if(!ground)at(parts.length>1 ? .745:.758,contact?A.half:role==='wide'?A.arc:role==='tray'?A.pass:A.collar);
            at(parts.length>1 ? .85:.813,ground?shift(hover,-22,8):A.pass);
            if(parts.length===1)at(.884,ground?loose:pose(A.waist,-115,213,127));
        }else at(.945,ground?hover:A.half);
    }
    if(parts.length>1){
        route.at(-1)[0]=Math.min(.868,route.at(-1)[0]);
        route.push([.884,low.has(parts.at(-1).arms[s])?loose:pose(A.waist,-115,213,127)]);
    }
    return linkPalms(route);
}

// Only contiguous performing beats share an arm clock. Rest has no route,
// no replacement painting and no front layer. A hand that joins later uses
// its own normal entry and release, even halfway through a longer sequence.
function activeRuns(parts,s){
    const runs=[];
    for(let i=0;i<parts.length;){
        if(parts[i].arms[s]==='rest'){i++;continue;}
        const begin=i;
        while(i<parts.length && parts[i].arms[s]!=='rest')i++;
        const offset=parts[begin].offset,tail=parts[i-1];
        const frames=tail.offset+tail.duration-offset;
        const beats=parts.slice(begin,i).map(p=>({...p,
            start:(p.offset-offset)/frames,end:(p.offset-offset+p.duration)/frames}));
        const keys=armPath(beats,s);
        // On a joined phrase, leave at least 13 frames for the final
        // open hand to travel from the chest past the waist.
        if(beats.length>1){
            const pass=keys.at(-2),waist=keys.at(-1);
            pass[0]=Math.max(keys.at(-3)[0]+.01,Math.min(pass[0],waist[0]-13/frames));
        }
        runs.push({offset,frames,keys});
    }
    return runs;
}

// A short gesture inside a sequence still needs time to match the native
// palm. Give the first/last 17.5% up to 0.70 s each, inside the active beat.
// Change key times only: no resampling or interpolation of atlas indices.
function retimeSpan(spec,side,path){
    const scale=Math.min(1.5,Math.max(1,4/spec.seconds));
    if(scale===1)return scale;
    const at=u=>u+(scale-1)*(u<.175?u:u>.825?u-1:.175*(.5-u)/.325);
    for(const keys of [spec[side],spec.ink[side]]){
        for(const k of keys)k[0]=spec.seconds*at(k[0]/spec.seconds);
    }
    for(const p of path.points)p[0]=at(p[0]);
    return scale;
}

const armSpec=seconds=>({seconds,body:{},hands:{},ink:{}});
export function stageArms(clip,parts,id){
    const spec=armSpec(clip.duration),arms={},partial=[];
    for(const [s,side] of ['L','R'].entries()){
        if(parts.every(p=>p.arms[s]!=='rest')){
            const authored=parts[0].retake && id===6?null:authoredRoute(id,s,parts[0]);
            arms[side]=authored?linkPalms(authored):armPath(parts,s);
        }else{
            for(const run of activeRuns(parts,s))partial.push({...run,side});
        }
    }
    const wrists=bindIllustratedArms(spec,arms);
    if(parts[0].retake)for(const path of Object.values(wrists)){
        path.softReach=true;
        if([40,95,179,180].includes(id))path.points.at(-1)[3]+=360;
    }
    const curves=new Map(compileBoard(clip,spec).map(c=>[c.Id,c]));
    const total=Math.round(clip.duration*60);
    const overlays=new Map();
    for(const {offset,frames,keys,side} of partial){
        const duration=frames/60,local=armSpec(duration);
        const path=bindIllustratedArms(local,{[side]:keys})[side];
        const wrist=wrists[side]??={points:[],shapes:[],spans:[]};
        if(parts[0].retake)wrist.softReach=true;
        const scale=retimeSpan(local,side,path);
        wrist.spans.push([offset/total,(offset+frames)/total,scale]);
        wrist.points.push(...path.points.map(([u,...p])=>[(offset+frames*u)/total,...p]));
        wrist.shapes.push(...path.shapes);
        // Never write into a source clip's shared sample arrays.
        for(const c of compileBoard({duration,curves:[]},local)){
            if(!c.Id.endsWith(side))continue;
            if(!overlays.has(c.Id))overlays.set(c.Id,{...c,samples:new Float32Array(total+1)});
            overlays.get(c.Id).samples.set(c.samples.subarray(0,frames+1),offset);
        }
    }
    for(const [id,c] of overlays)curves.set(id,c);
    return {wrists,curves:curves.values()};
}
