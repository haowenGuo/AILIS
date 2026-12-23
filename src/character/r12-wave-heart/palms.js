// R12 WaveHeart.png. UV landmarks on the original 1536 x 1024 IMAGE
// painting, in pixels. Each span ends at the same anatomical landmark on
// every hand. Travel from the ulnar wrist around the fingertips to the thumb.
const drawings={
    rest:[
        [216,414,225,418,238,423,251,429,259,437,270,447,277,462,278,467,276,469],
        [276,469,272,466,264,453,252,441],
        [252,441,262,453,274,474,274,478,270,478],
        [270,478,265,473,258,459,244,446],
        [244,446,256,461,267,476,266,479,262,478],
        [262,478,256,473,248,463,236,453],
        [236,453,246,466,254,476,251,478,245,475],
        [245,475,239,468,230,460,222,455],
        [222,455,217,452,211,447],
        [211,447,207,442,202,432]
    ],
    wave:[
        [350,221,359,205,370,186,382.5,166,382.3,162.5,380,161.7],
        [380,161.7,376,163.8,370.2,171,361.6,185.6],
        [361.6,185.6,371,165,379,151,379,149,376.8,148.4],
        [376.8,148.4,374.7,149.4,370,155,354,181],
        [354,181,367,156,375,143.7,373.5,141.8,370.5,142],
        [370.5,142,365,146,357,157,346,176],
        [346,176,355,157,363.5,145,361,143.4,357,144.5],
        [357,144.5,352,149,346,159,339,172,330.5,186.5],
        [330.5,186.5,331,177,333,170,331.5,164,328.5,161.8],
        [328.5,161.8,326,168,323,181,319.6,193,319,204,320.5,212,323,221]
    ],
    curl:[
        [888,244,894,227,900.5,210,898,200,895,193,890,183,888,180,884,177,875,170,865,168,864,169],
        [864,169,866,174,871,176,878,178.5],
        [878,178.5,865,181,860,181,859,183.6,862,186],
        [862,186,868,186.6,878.6,185],
        [878.6,185,871.5,190,864.4,193,864,195.5,866,196],
        [866,196,873,194,879,192,889,193,890,195],
        [890,195,882,195,876,198,872.8,202,874,204],
        [874,204,883,201,889,201,888,208,878,212,870,209],
        [870,209,869,207,865,200,863,197,861,197],
        [861,197,860.4,203,859,225,861,236,864,244]
    ],
    gather:[
        [1394,270,1391,259,1382,248,1362,228,1340,219,1323,220,1315,222,1319,224],
        [1319,224,1334,226],
        [1334,226,1322,232,1312,236,1311,238,1316,239],
        [1316,239,1325,236],
        [1325,236,1316,241,1316,243,1324,243],
        [1324,243,1336,240,1349,242],
        [1349,242,1332,246,1324,250,1326,251,1336,251],
        [1336,251,1347,249,1354,251],
        [1354,251,1360,257,1367,263],
        [1367,263,1371,267,1374,271]
    ],
    heart:[
        [1213,810,1227,791,1242,768,1254,761,1269,754,1273,754,1282,761,1286,765,1288,771],
        [1288,771,1289,774],
        [1289,774,1289.6,776],
        [1289.6,776,1289.4,778],
        [1289.4,778,1288.2,779.5],
        [1288.2,779.5,1286,779.8],
        [1286,779.8,1283,779,1277,774.2,1267,772,1263,773.7],
        [1263,773.7,1262.3,782,1264.8,791,1270,798,1281,802],
        [1281,802,1286,806,1288.7,810,1289.6,815,1286,815.8],
        [1286,815.8,1276,810.6,1265,809.2,1252,813.7,1239,817]
    ]
};
const counts=[16,7,9,7,9,7,9,10,8,12];

export function sampleOutline(spans){
    const points=spans.flatMap((p,i)=>section(p,counts[i]));
    points.push(spans.at(-1).slice(-2));
    return points;
}

// Parameterize each span by arc length, not by its original vertex count.
function section(flat,n) {
    const lengths=[0];
    for(let i=2;i<flat.length;i+=2)
        lengths.push(lengths.at(-1)+Math.hypot(flat[i]-flat[i-2],flat[i+1]-flat[i-1]));
    return Array.from({length:n},(_,i)=>{
        const t=lengths.at(-1)*i/n, j=lengths.findIndex(d=>d>t);
        const k=(t-lengths[j-1])/(lengths[j]-lengths[j-1]);
        return [0,1].map(a=>flat[2*j-2+a]*(1-k)+flat[2*j+a]*k);
    });
}

function bind(spans) {
    const [x,y]=spans[0],[u,v]=spans.at(-1).slice(-2);
    const cx=(x+u)*.5,cy=(y+v)*.5,angle=Math.atan2(v-y,u-x);
    const k=Math.cos(angle),s=Math.sin(angle);
    // Right-hand samples face the other way on the sheet.
    const sign=x>u && spans!==drawings.rest ? -1 : 1;
    const points=sampleOutline(spans);
    const outline=points.map(([a,b])=>{
        const X=a-cx,Y=b-cy;
        return {x:X*k+Y*s,y:sign*(Y*k-X*s),u:a/1536,v:b/1024};
    });
    if(spans===drawings.gather)fitGather(outline);
    return outline;
}

// The painted wrist is almost vertical, but the fingers lie across the
// chest. Rotate the finger block as one piece. Twisting every vertex by
// its radius pinches the back of the palm halfway up from the wrist.
function fitGather(p){
    const end=p.length-1;
    // On this painting the finger block begins at the bend halfway
    // along span 0 and ends 60% of the way along span 7.
    const outer=Math.round(counts[0]*.5);
    const inner=end-counts[9]-counts[8]-Math.round(counts[7]*.4);
    const c=Math.cos(.64),s=Math.sin(.64);
    for(let i=outer;i<=inner;i++){
        const {x,y}=p[i];
        p[i].x=c*x+s*y;
        p[i].y=c*y-s*x;
    }

    // Fit the two edges in wrist space. Use the painted distance,
    // keeping both sides of the wrist seam fixed.
    function edge(wrist,knuckle,a,b){
        const start=p[wrist],stop=p[knuckle];
        const distance=q=>Math.hypot((q.u-start.u)*1536,(q.v-start.v)*1024);
        const length=distance(stop);
        const dir=Math.sign(knuckle-wrist);
        for(let i=wrist+dir;i!==knuckle;i+=dir){
            const t=distance(p[i])/length,h=1-t;
            p[i].x=h*h*h*start.x+3*h*t*(h*a+t*b)+t*t*t*stop.x;
            p[i].y=h*start.y+t*stop.y;
        }
    }
    edge(0,outer,-12,-18);
    edge(end,inner,14,17);

    // The new convex edge spans a concavity in the painted outline.
    // Keep the triangle fan off the dark crease under the little finger;
    // taper the UV inset to zero at both the fingertip and the wrist.
    const tip=inner-Math.round(counts[7]*.6);
    for(let i=tip+1;i<end;i++){
        const t=i<inner?(i-tip)/(inner-tip):(end-i)/(end-inner);
        const inset=3*t*t*(3-2*t);
        p[i].u+=inset/1536;
        p[i].v-=inset/1024;
    }
}
export const drawingsUV=Object.fromEntries(Object.entries(drawings).map(([id,spans])=>[id,bind(spans)]));

// Atlas 0, row two, painted in the same R12 model. The palm and the
// illustrated forearm meet at a common 22-unit cross-section. A negative
// U selects the native sampler for this entire drawing, never a slot index.
function nativePalm(left,cx,base,outline){
    return sampleOutline(outline).map(([x,y])=>({
        x:(x-cx)*.54,y:(y-base)*.54,u:-(x+left)/2048,v:(y+3598)/4096
    }));
}
drawingsUV.fist=nativePalm(248,101,165,[
    [81,165,79,153,70,132,66,111,68,105,74,101],
    [74,101,76,96],[76,96,79,91,83,89],
    [83,89,85,84],[85,84,90,79,95,79],
    [95,79,100,72],[100,72,109,66,114,65,119,69],
    [119,69,127,84,133,86,143,110],[143,110,138,129,130,145],[130,145,123,155,121,165]
]);
drawingsUV.point=nativePalm(474,98,165,[
    [78,165,70,143,64,117,67,112,74,106],[74,106,76,100],
    [76,100,81,95,85,91],[85,91,90,85],
    [90,85,96,79,102,79],[102,79,103,58],
    [103,58,103,24,105,19,109,21,114,31],[114,31,117,81,121,92],
    [121,92,133,95,136,100,140,119,134,138],[134,138,126,151,119,159,118,165]
]);
// Show the opposite edge of a closed hand. Shorten the projecting digit
// and bend the last joint back towards the other fingers for a pinky hook.
drawingsUV.pinky=drawingsUV.point.slice().reverse().map(p=>{
    const t=Math.max(0,(-p.y-44)/35);
    return {...p,x:-p.x-7*t+11*t*t*t,y:p.y+6*t*t};
});
drawingsUV.offer=nativePalm(700,77,166,[
    [57,166,50,146,51,122,59,104,69,88,85,72],[85,72,90,73,89,82,77,106],
    [77,106,91,107,113,100,122,94,130,77,140,72],[140,72,139,88],
    [139,88,148,64,155,56,163,55],[163,55,155,86],
    [155,86,169,69,180,65],[180,65,158,106,134,125],
    [134,125,116,139],[116,139,98,156,97,166]
]);
drawingsUV.paw=nativePalm(926,101,153,[
    [81,153,79,143,68,121,60,98,65,68,70,63],[70,63,78,64],
    [78,64,81,55,86,52,92,52],[92,52,96,46],
    [96,46,102,44,110,47],[110,47,116,44],
    [116,44,122,47,129,63],[129,63,130,80,136,57],
    [136,57,146,77,143,108,132,132],[132,132,123,145,121,153]
]);

// Same skin, fingertips and wrist as the relaxed hand. Curve the base
// outward around the jaw, then curl the tips in toward the cheek.
drawingsUV.cup=drawingsUV.rest.map(p=>{
    const t=Math.max(0,-p.y/80);
    return {...p,x:p.x*(1-.19*t)-18*Math.sin(t*Math.PI*.85),y:p.y+8*t*t};
});
