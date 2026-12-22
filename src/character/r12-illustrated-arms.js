// R12 illustrated takes. All L/R labels here are screen directions.
// [knot-local x (mirrored), y, wrist roll, hand painting, face attachment,
//  shoulder raise, upper depth, bearing, fore depth, tuck, shrug].
// Each stop keeps the native shoulder and a single elbow-to-fingertips mesh.
// Nose-relative targets are expressed at the neutral nose (0,-75).
const down=[-159,277,162,'rest',0,0,22,110,38,0,.01];
const apron=[-65,243,130,'rest',0,-10,27,54,38,.1,.03];
const waist=[-78,174,110,'rest',0,6,24,10,61,0,.05];
const pass=[-87,123,66,'gather',0,7,31,-22,64,.02,.11];
const collar=[-77,78,41,'gather',.13,-9,45,-52,52,.42,.19];
const cheek=[-56,2,13,'rest',1,-10,60,-77,20,.72,.33];
const cup=[-22,-12,-11,'cup',1,-14,67,-79,18,.94,.41];
const jaw=[-64,5,16,'gather',1,-12,62,-74,21,.85,.39];
const hide=[-36,-39,4,'rest',1,-14,73,-80,11,.99,.5];
const shy=[-21,5,3,'rest',1,-14,66,-75,17,.94,.42];
const secret=[-49,-2,24,'curl',1,-14,66,-75,17,.94,.42];
const half=[-83,89,27,'gather',0,-7,41,-49,41,.28,.16];
const heart=[-63.45,85,15.069,'heart',0,-10,43,-55,31,.36,.18];
const arc=[-134,49,18,'rest',.17,5,48,-76,46,.16,.2];
const wave=(x,y,r)=>[x,y,r,'wave',.22,3,62,-94,22,.13,.35];
const aside=(p,x,y,r=p[2])=>[x,y,r,...p.slice(3)];
const free=[[.24,aside(apron,-84,238)],[.46,apron],[.71,aside(apron,-70,249)]];
const lower=[[.804,pass],[.879,aside(waist,-118,217,125)]];
const lift=[[.134,aside(waist,-93,213,129)],[.19,pass]];
const back=[[.768,collar],...lower];

function greet(id) {
    const speed=[0,0,.024,-.018,.007][id],reach=[0,-157,-139,-131,-149][id];
    return {
        L:[[.22,aside(apron,-78,239)],[.35,apron],[.443+speed,waist],[.52+speed,pass],
            [.585+speed,half],[.645,heart],[.78,heart],[.823,half],[.885,waist]],
        R:[...lift,[.242,arc],[.29,wave(reach,-6,-12)],[.351+speed,wave(reach+15,1,10)],
            [.407+speed,wave(reach,-2,-9)],[.477,aside(arc,-112,29,13)],[.537,aside(half,-85,64,29)],
            [.593,aside(half,-78,84,27)],[.645,heart],[.78,heart],[.831,half],[.886,waist]]
    };
}

function paths(id) {
    switch(id){
        case 1:case 2:case 3:case 4:return greet(id);
        case 5:return {
            L:[...lift,[.25,half],[.31,heart],[.433,heart],[.497,aside(half,-79,71)],
                [.557,aside(jaw,-68,36,24)],[.632,shy],[.72,aside(shy,-21,4)],...back],
            R:[...lift,[.24,half],[.31,heart],[.433,heart],[.469,aside(half,-78,72)],
                [.525,aside(jaw,-60,31,23)],[.591,shy],[.716,aside(shy,-22,6)],[.78,collar],...lower]
        };
        case 9:return {
            L:[[.19,waist],[.274,pass],[.343,collar],[.436,cheek],[.5,aside(cheek,-56,1)],
                [.552,aside(cheek,-86,1,1)],[.632,wave(-143,-10,-9)],[.693,wave(-124,-4,12)],
                [.749,wave(-149,-4,-9)],[.788,arc],[.83,pass],[.883,aside(waist,-106,205,126)]],R:free
        };
        case 10:return {
            L:[...lift,[.26,aside(cup,-18,-12)],[.327,aside(cup,-17,-13)],[.397,aside(cheek,-98,3)],
                [.452,wave(-144,-12,-10)],[.51,wave(-128,-3,11)],[.56,wave(-145,-6,-8)],
                [.606,aside(arc,-117,27,12)],[.667,half],[.717,heart],[.793,heart],[.842,half],[.89,waist]],
            R:[...lift,[.25,aside(cup,-26,-10)],[.33,aside(cup,-27,-11)],[.397,aside(jaw,-68,28,22)],
                [.468,half],[.549,aside(heart,-79,88,18)],[.666,aside(heart,-74,85)],
                [.717,heart],[.793,heart],[.84,half],[.89,waist]]
        };
        case 12:return {L:free,R:[[.208,waist],[.307,pass],[.384,collar],[.47,aside(jaw,-65,26,28)],
            [.548,aside(jaw,-53,5,32)],[.618,aside(jaw,-51,1,29)],[.681,aside(jaw,-52,4,29)],
            [.715,aside(jaw,-54,2,31)],...back]};
        case 13:return {L:free,R:[[.186,waist],[.268,pass],[.384,collar],[.505,aside(cheek,-78,8)],
            [.58,cheek],[.688,aside(cheek,-54,0,9)],...back]};
        case 14:return {
            L:[...lift,[.269,collar],[.358,shy],[.43,hide],[.561,aside(hide,-35,-38)],
                [.702,aside(hide,-40,-34)],[.764,shy],[.813,collar],[.88,waist]],
            R:[...lift,[.256,collar],[.347,shy],[.414,hide],[.526,hide],
                [.598,aside(hide,-59,-29,-4)],[.663,cheek],[.728,aside(cheek,-55,1)],...back]
        };
        case 18:return {L:[...lift,[.274,collar],[.353,aside(collar,-87,62,53)],
            [.452,aside(cup,-69,30,-17)],[.55,aside(cup,-51,14,-16)],
            [.628,aside(cup,-19,-10,-11)],[.709,aside(cup,-20,-11,-10)],...back],R:free};
        case 23:return {L:[...lift,[.276,collar],[.389,aside(jaw,-57,31,25)],
            [.49,aside(jaw,-48,14,29)],[.559,secret],
            [.695,aside(secret,-45,-6,19)],...back],R:free};
        default:throw RangeError('Unknown illustrated take: '+id);
    }
}

export function illustrateArms(spec,id){
    return bindIllustratedArms(spec,paths(id));
}

export const anchors={down,apron,waist,pass,collar,cheek,cup,jaw,hide,shy,secret,half,heart,arc,wave};
export function bindIllustratedArms(spec,arms){
    const s=spec.seconds;
    const wrists={};
    for(const side of ['L','R']){
        if(!arms[side])continue;
        const keys=[[.076,down],...arms[side],[.936,down]];
        spec[side]=keys.map(([u,[,,,,,a,z,b,d,tuck,shrug]])=>[s*u,a,shrug,z,b,d,0,0,0,tuck]);
        // One constant replacement slot. Never interpolate an atlas index.
        spec.ink[side]=[[.071*s,9],[.943*s,0]];
        wrists[side]={points:keys.map(([u,[x,y,spin,,lock]])=>[u,x,y,spin,lock]),
            shapes:keys.map(([,p])=>p[3])};
    }
    return wrists;
}
