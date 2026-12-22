import {ShapeUtils,Vector2} from 'three';
import {sampleOutline} from './palms.js';
import {pin} from './hand-mesh.js';
import {handoff,matchPalm,matchSection} from './hand-handoff.js';

// For R12's contact takes, keep the SDK's original integer visibility keys.
// A window owns ONE draw call, regardless of which slot is currently visible.
// Do not interpolate slot numbers (that would show unrelated atlas cells).
export function contactWindows(curves){
    const windows={L:[],R:[]};
    for(const side of ['L','R']){
        const track=curves.find(c=>c.Id==='ParamTouchInk'+side)?.samples;
        if(!track)continue;
        const keys=[];
        for(let i=1;i<track.length;i++)if(track[i]!==track[i-1])keys.push(i);
        keys.forEach((i,j)=>{
            const a=track[i-1],b=track[i];
            const lead=a?Math.min(b?11:17,(i-(keys[j-1]??0))*.49):0;
            const tail=b?Math.min(a?11:17,((keys[j+1]??track.length)-i)*.49):0;
            windows[side].push({a,b,start:i-lead,end:i+tail});
        });
    }
    return windows.L.length||windows.R.length?windows:null;
}

// Local atlas-pixel landmarks for the four authored silhouettes used in
// nestHands and brushApron. The same ten spans delimit the four finger tips
// as in palms.js. A profile hand keeps the hidden digits on its inner edge.
const drawings={
    9:[
        [79,166,75,139,72,122,80,94,85,71,92,76,106,48,125,25,132,21],
        [132,21,134,23,133,27],[133,27,142,18,147,16,150,19],
        [150,19,150,24,149,28],[149,28,155,36],
        [155,36,152,44,144,68],[144,68,151,60,158,54,159,59],
        [159,59,156,70,145,94,140,110],[140,110,137,122,132,139],
        [132,139,124,156,119,166]
    ],
    16:[
        [67,166,61,139,55,120,56,99,60,70,67,53,72,59,81,42,91,25,96,21],
        [96,21,99,24,99,29],[99,29,106,17,111,14,114,17],
        [114,17,115,23,114,31],[114,31,120,25,124,27,125,32],
        [125,32,122,48,117,68],[117,68,125,58,130,57,132,62],
        [132,62,129,75,127,99,127,110],[127,110,125,124,120,139],
        [120,139,112,158,111,166]
    ],
    11:[
        [74,162,73,140,78,116,87,91,90,74,84,55],
        [84,55,85,52,89,52],[89,52,78,31,80,26],
        [80,26,83,27,86,29],[86,29,82,16,84,12],
        [84,12,89,16,94,21],[94,21,100,29,104,39],
        [104,39,110,74,114,96],[114,96,114,111,111,122],
        [111,122,108,141,105,162]
    ],
    1:[
        [84,172,75,139,67,111,69,74,74,75,79,78,82,60,96,41,117,30,124,30],
        [124,30,123,36,118,39],[118,39,130,35,136,36,138,40],
        [138,40,132,48,118,60],[118,60,138,57,145,59,142,65],
        [142,65,133,71,124,82],[124,82,140,71,146,70,148,75],
        [148,75,140,86,137,110],[137,110,135,136,129,155],
        [129,155,125,166,125,172]
    ]
};
const sections={
    9:[[166,79,119],[215,78,118],[250,75,120],[295,71,124],[330,68,127],[368,67,128],[401,70,126],[418,77,119],[426,86,110],[429,98,99]],
    16:[[166,67,111],[215,68,112],[250,65,114],[295,61,118],[330,59,120],[368,58,120],[401,62,118],[418,69,111],[426,78,102],[429,89,90]],
    11:[[162,74,105],[215,73,109],[250,70,112],[295,66,116],[330,63,119],[368,62,120],[401,64,119],[418,70,113],[426,79,104],[429,91,92]],
    1:[[172,84,125],[215,82,123],[250,80,124],[295,76,126],[330,74,128],[368,72,129],[401,75,125],[410,80,121],[418,86,115],[423,101,102]]
};
const shapes=Object.fromEntries(Object.entries(drawings).map(([k,v])=>[k,sampleOutline(v)]));
const mix=(a,b,t)=>a+(b-a)*t;
function ink(core,ids,side,n){
    const index=ids['Ink'+n+side],mesh=core.getDrawableVertices(index);
    const uv=core.getDrawableVertexUvs(index);
    function sample(x,y){
        const px=side==='L'?x/198:1-x/198,py=y/440;
        const [X,Y]=pin(mesh,14,32,px,py);
        return {x:X,y:Y,u:mix(uv[0],uv.at(-2),px),v:1-mix(uv[1],uv.at(-1),py)};
    }
    const palm=shapes[n].map(([x,y])=>sample(x,y));
    const arm=sections[n].map(([y,l,r])=>[sample(l,y),sample(r,y)]);
    arm[0]=[palm[0],palm.at(-1)];
    return {palm,arm};
}

function relaxed(core,ids,side){
    const left=side==='L',sign=left?1:-1;
    const vertices=name=>core._model.drawables.vertexPositions[ids[name]];
    const mesh=vertices('RaisedFore'+side);
    const wrist=pin(mesh,left?17:15,19,left?52/247:168/219,left?246/282:243/277);
    const elbow=pin(vertices('Upper'+side),13,22,left?51/192:130/183,left?270/318:279/327);
    const entry=handoff(0,left,vertices(left?'ApproachFingers':'RaisedHandR'),wrist,pin);
    const [x,y]=wrist,spin=Math.atan2(sign*(x-elbow[0]),elbow[1]-y);
    const palm=entry.contour.map(()=>({x,y}));
    matchPalm(palm,{x,y,sign,spin,elbow,entry});
    const finish=p=>({x:p.x,y:p.y,u:p.homeU,v:p.homeV});
    const dx=sign*Math.cos(spin),dy=Math.sin(spin);
    // The hand and forearm are separate islands in the native atlas. Reuse
    // the positions at the wrist, but never stretch UVs between the islands.
    const arm=[[{...palm[0]},{...palm.at(-1)}]];
    matchSection(...arm[0],0,sign,1,dx,dy);
    for(const j of [4,7,10,13,16,18]){
        const l={x:mix(x,elbow[0],j/18),y:mix(y,elbow[1],j/18)},r={...l};
        matchSection(l,r,j,sign,1,dx,dy);
        arm.push([l,r]);
    }
    for(const [z,radius] of [[17,30],[29,20],[35,.5]]){
        arm.push(arm[6].map((p,i)=>({...p,x:elbow[0]-sign*dy*z+(i?1:-1)*dx*radius,
            y:elbow[1]+sign*dx*z+(i?1:-1)*dy*radius})));
    }
    return {palm:palm.map(finish),arm:arm.map(row=>row.map(finish))};
}

export function contactMorph(core,ids,side,window,frame){
    const {a,b,start,end}=window;
    const t=Math.min(1,Math.max(0,(frame-start)/(end-start))),k=t*t*(3-2*t);
    const shape=n=>n?ink(core,ids,side,n):relaxed(core,ids,side);
    const first=shape(a),last=shape(b);
    const interpolate=(p,q)=>({x:mix(p.x,q.x,k),y:mix(p.y,q.y,k),u:p.u,v:p.v,
        s:q.u,t:q.v,k,line:a?1:0,edge:b?1:0,alpha:1});
    const palm=first.palm.map((p,i)=>interpolate(p,last.palm[i]));
    const tri=[];
    const poly=palm.map(p=>new Vector2(p.x,p.y));
    for(const [i,j,h] of ShapeUtils.triangulateShape(poly,[]))tri.push(palm[i],palm[j],palm[h]);
    let [l,r]=first.arm[0].map((p,j)=>interpolate(p,last.arm[0][j]));
    for(let i=1;i<first.arm.length;i++){
        const [x,y]=first.arm[i].map((p,j)=>interpolate(p,last.arm[i][j]));
        // Only the buried tip overlaps the upper arm.
        if(i>6)x.alpha=y.alpha=[.86,.42,.05][i-7];
        tri.push(l,x,r,x,y,r);
        l=x;r=y;
    }
    return {palm,tri};
}
