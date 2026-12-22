import {paintedHand} from '../../electron/r12-performance.mjs';

// R12 spoken gestures. Local bearings are mirrored at the shoulder, not in
// screen space. The unit of time is one phrase. Keys are: phase, elevation,
// upper depth, forearm bearing/depth, wrist flex, tuck, shrug, palm turn.
// The hand stays welded to the forearm; only the finger drawing changes.
function draw(spec,side,keys,art,delay=0) {
    const time=u=>spec.seconds*(u+delay*Math.sin(u*Math.PI));
    spec[side]=keys.map(([u,a,z,b,d,w,k=0,h=0,r=0])=>[time(u),a,h,z,b,d,w,0,r,k]);
    spec.hands[side]=[];
    spec.ink[side]=art.map(([u,n])=>[time(u),n]);
}
const loose=[.09,1,23,113,39,8,0,.02,.08];
const rest=[.92,1,23,114,39,7,0,.02,.08];
// Face the palm edge-on coming through the waist. Keep the elbows close
// without crossing the hands while the forearm points toward the camera.
const lift=[loose,[.158,3,29,66,58,5,.03,.06,.37],[.222,5,35,10,68,-6,.06,.1,.48]];
const lower=[[.78,5,33,6,66,-10,.06,.11,.41],[.852,3,28,67,57,-9,.02,.05,.35],rest];
const release=[[.76,1],[.829,9],[.91,0]];
const soft=[[.112,9],[.191,1]];

// R12 draws L over R. Turn the supporting palm first; only the fingers
// overlap. Release the covering hand before uncupping the lower one.
export function nestHands(spec) {
    draw(spec,'R',[loose,[.16,-4,24,92,35,2],[.242,-7,24,69,32,-9],
        [.328,-10,25,57,32,-21],[.393,-10,25,54,31,-31],
        [.51,-10,25,54,31,-31],[.674,-10,25,54,31,-31],
        [.744,-9,26,59,32,-21],[.82,-6,26,77,37,-4],rest],
        [[.11,9],[.193,11],[.833,9],[.906,0]]);
    draw(spec,'L',[loose,[.198,-4,26,94,39,3],[.286,-8,31,65,44,-6],
        [.37,-10,33,44,46,-14],[.439,-11,29,49,40,-23],
        [.51,-11,26,50,40,-27],[.637,-11,26,50,40,-27],
        [.706,-9,31,51,45,-14],[.81,-5,25,76,42,-5],rest],
        [[.117,9],[.29,16],[.775,9],[.9,0]]);
}

export function brushApron(spec) {
    draw(spec,'L',[loose,[.179,-4,27,91,43,4],[.287,-9,32,57,42,-8],
        [.397,-13,35,34,36,-7],[.465,-13,32,36,33,-8],
        [.583,-11,27,49,38,-11],[.713,-8,25,65,43,-9],
        [.809,-5,24,83,41,-1],rest],[[.12,9],[.293,16],[.727,9],[.905,0]]);
    // Let the free hand relax alongside the skirt, not point outwards.
    draw(spec,'R',[loose,[.25,-3,23,103,36,6],[.43,-4,25,97,35,3],
        [.615,-4,24,99,36,4],[.777,-2,23,106,37,5],rest],
        [[.137,9],[.265,1],[.766,9],[.889,0]]);
}

export function touchCheek(spec,side) {
    spec.peak=spec.seconds*.5;
    draw(spec,side,[...lift,[.278,-2,42,-41,47,-7,.17,.14],
        [.35,-7,53,-65,32,-11,.55,.28],[.437,-11,62,-74,22,-15,.87,.39],
        [.52,-12,64,-75,21,-16,.9,.41],[.634,-11,62,-74,22,-16,.88,.38],
        [.706,-6,52,-59,31,-10,.52,.23],...lower],
        [...soft,[.292,10],[.367,3],[.42,4],[.644,3],[.697,10],...release]);
    support(spec,side==='L'?'R':'L',false);
}

function giggle(spec,side) {
    draw(spec,side,[...lift,[.285,-4,41,-45,43,-5,.22,.12],
        [.355,-10,53,-61,27,-11,.55,.22],[.444,-14,65,-67,17,-14,.85,.31],
        [.526,-14,66,-68,17,-14,.86,.32],[.624,-13,63,-67,18,-12,.82,.29],
        [.689,-9,52,-59,32,-8,.48,.18],[.734,-5,40,-37,48,-6,.18,.09],...lower],
        [...soft,[.256,10],[.337,13],[.392,6],[.66,13],[.704,10],...release]);
}

function wave(spec,side,late,goodbye,fromCheek) {
    const start=fromCheek ? [loose,[.16,-12,56,-79,26,-14,.74,.34],
        [.24,-9,49,-84,26,-11,.54,.24],[.3,-7,43,-87,24,-7,.36,.18]]
        : goodbye ? [loose,[.17,-10,32,-62,22,17,.08,.18],[.245,-6,37,-73,23,9,.18,.25]]
        : late ? [loose,[.17,-4,27,75,42,2],[.285,-8,30,51,52,-15,.05,.06],
            [.34,-2,33,16,66,-12,.09,.1,.34],[.395,2,37,-43,48,-6,.18,.19,.22]]
        : [...lift,[.297,1,37,-56,44,-9,.16,.19,.22]];
    const lead=late ? .475 : .37;
    const path=[...start,
        [lead,-7,40,-89,22,-5,.32,.32,.14],
        [lead+.061,-9,41,-97,16,-10,.35,.37,.04],
        [late? .589:.514,-9,40,-90,17,4,.34,.35,.10],
        [late? .656:.601,-8,39,-97,18,-7,.31,.32,.05],
        [late? .703:.677,-7,38,-91,23,-2,.28,.28,.12],
        [late? .744:.732,-1,35,-54,49,6,.14,.18,.32],...lower];
    if(!late && !goodbye){
        // Let the forearm do the greeting, not a second shoulder wave.
        for(let j=0;j<path.length;j++){
            const [u,a,z,b,d,w,k=0,h=0,r=0]=path[j];
            const held=u>=lead && u<=.677;
            path[j]=[u,held?-7:a,held?39:z,b,d,w,held ? .265 : k*.80,held ? .16 : h*.48,r];
        }
    }
    draw(spec,side,path,
        [[.114,9],[late? .345:.21,1],[lead-.065,12],[lead,5],[.71,12],...release]);
}

function support(spec,side,chest) {
    const near=chest ? [[.16,-9,33,-58,27,17,.08,.15],[.31,-10,34,-53,32,20,.11,.13],
        [.49,-11,33,-51,34,18,.12,.12],[.68,-10,33,-50,34,17,.1,.1],
        [.768,-7,34,-31,55,4,.08,.08],[.821,-5,32,4,64,-11,.06,.06],
        [.874,-4,29,56,55,-14,.05,.04],[.934,0,24,111,39,5,0,.02]] :
        [[.206,-6,27,78,45,2],[.34,-11,27,55,46,-15,.08,.04],
         [.49,-12,27,51,47,-17,.11,.05],[.68,-11,25,53,47,-14,.09,.04]];
    draw(spec,side,[loose,...near,...(chest?[]:[[.807,-7,24,71,44,-9],rest])],
        [[.129,9],[chest? .922:.892,0]]);
}

function heart(spec,side,previous) {
    // Keep both original contact pins and keys including their immediate
    // neighbours: tangents on these keys affect the fingertip tolerance.
    const grip=spec[side].filter(([t])=>t>=1.2 && t<=2.31);
    const high=previous?.[side]==='招手';
    const gather=high ? [loose,[.155,-5,38,-86,21,-3,.23,.24],[.23,-6,37,-75,27,8,.16,.23],
        [.325,-5,36,-59,34,18,.06,.19]] :
        [...lift,[.285,3,34,-24,56,2,.04,.12,.23],[.34,1,32,-45,43,13,0,.15,.07]];
    const last=spec.hands[side];
    draw(spec,side,[...gather,[.772,6,34,-6,63,6,.03,.09,.29],
        [.84,4,30,56,60,8,.02,.05,.38],rest],
        [...soft,[.382,0],[.695,1],[.812,9],[.912,0]]);
    spec[side].splice(gather.length,0,...grip);
    spec.hands[side]=last;
}

function cheek(spec,side,delay=0) {
    draw(spec,side,[...lift,[.284,-3,46,-47,42,-10,.34,.27,.15],
        [.359,-12,56,-77,26,-11,.72,.57],
        [.434,-16,60,-82,21,-14,.98,.67],
        [.528,-17,61,-82,21,-15,1,.7],
        [.643,-16,60,-82,22,-14,.97,.67],
        [.704,-8,54,-74,28,-8,.65,.51],
        [.742,-2,44,-47,48,-9,.28,.23,.12],...lower],
        [...soft,[.254,10],[.324,3],[.379,4],[.707,3],[.748,10],...release],delay);
}
function restChin(spec,side) {
    // Let the palm arrive under the jaw before the head settles into it.
    // Unlike the bilateral cheek pose, the supporting wrist stays lower.
    draw(spec,side,[...lift,[.293,-6,47,-56,37,-5,.39,.20],
        [.368,-12,55,-72,24,-10,.69,.29],
        [.448,-14,62,-81,19,-13,.86,.36],
        [.54,-14,61,-81,20,-13,.85,.34],
        [.64,-13,61,-81,19,-12,.84,.35],
        [.705,-8,49,-63,33,-7,.51,.21],
        [.745,-3,43,-41,54,-8,.18,.12],...lower],
        [...soft,[.276,10],[.355,3],[.416,4],[.677,3],[.724,10],...release]);
}
function cover(spec,side,first,fromHeart) {
    // Part the fingers before coming up either side of the nose. The late
    // hand stays below its cheek rather than cutting across the other palm.
    const start=fromHeart ? [loose,[.166,-7,34,-68,37,-9,.05,.11]] : lift;
    draw(spec,side,[...start,[.285,-6,41,-64,39,-15,.21,.16],
        [.36,-8,49,-73,29,-17,.47,.23],[.436,-10,57,-78,21,-17,.74,.31],
        [.516,-12,66,-81,12,-14,.93,.43],[.566,-13,69,-81,10,-14,.97,.47],
        [.652,-12,first?68:59,first?-82:-84,first?12:23,-13,.93,first ? .44 : .29],
        [.692,-10,first?64:55,-82,23,-13,.78,.28],
        [.752,-7,49,-70,36,-12,.43,.19],[.806,-3,35,-35,58,-8,.12,.1],
        [.85,1,33,18,67,-9,.04,.08,.28],[.89,3,26,68,55,4,.02,.05,.16],rest],
        [[.115,9],[.387,16],[.752,9],[.91,0]],first?-.015:.016);
}

function ribbon(spec,side) {
    const y=side==='L'?0:2;
    draw(spec,side,[...lift,[.295,1,37,-37,48,2,.13,.16],
        [.386,-4,41,-73-y,31,9,.20,.26],[.46,-5,44,-78-y,28,13,.22,.35],
        [.521,-6,44,-76-y,29,13,.22,.3],[.587,-5,45,-78-y,28,14,.22,.35],
        [.673,-3,40,-67-y,37,9,.18,.24],[.73,1,37,-41,56,3,.08,.17],...lower],
        [...soft,[.31,10],[.696,1],[.82,9],[.905,0]],y? .031:-.025);
}

function offer(spec,side,fromRibbon) {
    const start=fromRibbon ? [loose,[.153,0,36,-36,59,2,.08,.16],
        [.225,1,32,6,70,0,.05,.09,.21],[.287,-4,30,58,70,7,.07,.06,.45]] :
        [loose,[.16,-3,27,85,52,7,0,.05,.32],[.242,-5,30,72,64,4,0,.09,.49]];
    draw(spec,side,[...start,[.343,-9,34,114,72,1,.12,.12,.31],
        [.424,-10,37,151,71,5,.17,.19,.11],[.48,-11,39,166,69,4,.2,.22,.04],
        [.582,-11,38,167,69,3,.19,.2,.04],[.671,-10,36,160,70,3,.17,.16,.12],
        [.766,-7,31,128,67,2,.09,.08,.31],[.845,-3,26,97,49,9,.03,.05,.24],rest],
        [[.108,9],[.267,11],[.299,12],[.336,5],[.748,12],[.797,11],[.826,9],[.911,0]],
        side==='L'?-.012:.012);
    spec.peak=.47*spec.seconds;
}

function paw(spec,side,lead) {
    // A paw is a half curl and two alternating falls, not a punching fist.
    draw(spec,side,[...lift,[.30,-1,36,-51,38,7,.15,.19],
        [.38,-5,42,-75,25,12,.26,.28],[.46,-6,40,-65,33,19,.24,.25],
        [.552,-6,44,-76,24,13,.29,.33],[.641,-5,41,-67,33,19,.23,.24],
        [.72,-1,36,-46,50,10,.14,.18],...lower],
        [[.123,9],[.20,1],[.264,12],[.32,13],[.71,12],...release],lead?-.024:.025);
}

function cheer(spec,side,lead) {
    if(!lead){
        draw(spec,side,[...lift,[.32,-3,34,-36,52,5,.12,.15],
            [.43,-7,38,-54,39,8,.18,.20],[.54,-7,37,-52,43,7,.16,.16],
            [.665,-5,35,-46,45,6,.11,.12],[.733,1,33,-22,56,4,.08,.09],...lower],
            [[.115,9],[.21,12],[.29,13],[.717,12],...release]);
        return;
    }
    draw(spec,side,[...lift,[.287,1,39,-56,43,-7,.15,.19],
        [.371,3,47,-86,24,1,.28,.39],[.438,15,63,-93,12,6,.53,.62],
        [.53,11,55,-90,21,5,.41,.49],[.596,14,60,-92,16,5,.48,.57],
        [.687,3,44,-79,34,5,.26,.31],[.735,0,36,-46,48,4,.15,.16],...lower],
        [[.11,9],[.19,12],[.238,13],[.31,6],[.69,13],[.737,12],...release]);
}

function reach(spec,side) {
    draw(spec,side,[loose,[.19,-5,29,84,53,7,.02,.06,.34],
        [.265,0,33,102,63,3,.06,.11,.43],[.336,6,37,154,66,6,.09,.15,.26],
        [.436,11,43,188,60,6,.12,.22],[.51,12,45,195,58,5,.14,.25],
        [.655,10,41,187,61,4,.12,.2],[.75,5,36,153,66,3,.09,.12,.29],
        [.84,0,29,105,54,8,.04,.06,.29],rest],
        [[.11,9],[.243,11],[.302,12],[.375,5],[.725,12],[.809,11],[.862,9],[.909,0]]);
}

export function directHand(spec,side,label,p,previous) {
    const other=side==='L'?p.rightHand:p.leftHand;
    const afterHeart=previous?.pair==='比心';
    switch(label) {
        case '招手': wave(spec,side,other==='托腮',afterHeart && !other,
            !other && (previous?.pair==='捧脸'||previous?.pair===paintedHand));break;
        case '轻掩嘴': giggle(spec,side);break;
        case '托腮': (other?cheek:restChin)(spec,side); break;
        case '捧脸': cheek(spec,side,side==='L'?-.013:.013);break;
        case '猫爪': paw(spec,side,side===(p.side==='右'?'R':'L'));break;
        case '举拳欢呼': cheer(spec,side,side===(p.side==='右'?'L':'R'));break;
        case '伸手': reach(spec,side);break;
        case '比心': heart(spec,side,previous);break;
        case '捂脸': cover(spec,side,side===(p.side==='右'?'R':'L'),afterHeart);break;
        case '理领结': ribbon(spec,side);break;
        case '张开双臂': offer(spec,side,previous?.pair==='理领结');break;
        default:
            if(label || !other)return false;
            support(spec,side,afterHeart && other==='招手');
    }
    return true;
}
