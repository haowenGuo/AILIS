import {shoulderViews} from './r12-shoulder-seam.js';

// R12's wrist paintings have different cuts: the palm pin is shared, but
// neither the transverse centre nor the width of the painted heel is.
// Atlas pins follow TouchRig.cuts. The local axis on Point and Offer
// follows the palm heel, not the direction of the painted fingers. The
// last three values describe centre, half-width and palm centre at +48px,
// measured against the alpha contour in the pinned R12 texture. Oblique
// paintings need additional (centre, radius) stations at 10px intervals.
const palms = {
    Open:  [157,283,.55,-94, 1,24,4],
    Fist:  [87,215,.56,-88, 0,24,0],
    Drape: [217,64,.55,131, 9,21,1, [[9,24],[7,27],[4,31],[2,33]]],
    Point: [63,174,.55,-45, -2,24,1, [[-6,24],[-8,24],[-4,27],[-1,30]]],
    Offer: [62,171,.55,-45, -1,24,-2, [[-5,23],[-7,22],[-7,25],[-5,29]]],

    Heart: [93,375,.364,-46, 1,18,4],
    Pinch: [184,19,1,150, -1,23,-5],
};

const px=2560;
const smooth=t=>{t=Math.min(1,Math.max(0,t));return t*t*(3-2*t);};

// Sample the model's actual triangle grid, not the scheduled keyframes.
// X points right, Y down. Coordinates are local to the moving wrist.
function patch(d,index,side,layout,fore=false) {
    const [x,y,k,angle,centre,radius,aim,profile]=layout;
    const approach=d.ids[index]==='ApproachFingers';

    const sign=side==='L'?1:-1;
    const uv=d.vertexUvs[index], n=uv.length, out=new Float32Array(n);
    const w=Math.abs(uv[n-2]-uv[0])*2048,h=Math.abs(uv[n-1]-uv[1])*4096;
    const nx=approach ? 62 : fore ? (sign===1?17:15) : n===950?18:sign===1?14:13;
    const ny=n/2/(nx+1)-1;
    const flip=uv[0]>uv[n-2],mirror=flip?1:sign;
    const c=Math.cos(angle*Math.PI/180),s=Math.sin(angle*Math.PI/180);
    const points=[];
    const elbow=[];
    for(let i=0;i<n;i+=2){
        const a=((uv[i]-Math.min(uv[0],uv[n-2]))*2048-x)*k;
        const b=((uv[1]-uv[i+1])*4096-y)*k;
        // PaintedCatch's approach is a strip, not a rectangular atlas cut.
        const u=approach ? (i/2%63)*5-60 : c*a+s*b;
        const v=approach ? Math.floor(i/126)*5-85 : mirror*(c*b-s*a);
        if(fore){
            // The shorter legacy arm used at the heart contact has a
            // straight end across the elbow. Round that cut, not the grip.
            const back=-u-(sign===1?250:236);
            if(back>-45 && Math.abs(v)<52){
                const inset=smooth((back+45)/77)*(14-24*smooth(Math.abs(v)/44));
                elbow.push({i,inset});
            }
        }
        const weight=1-smooth(fore ? (-u-12)/54 : (u-10)/46);
        if(!weight || Math.abs(v)>84)continue;
        let offset=fore ? centre : centre+(aim-centre)*smooth(u/48);
        let width=radius;
        if(profile){
            const step=Math.min(4,Math.max(0,u*.1));
            const j=Math.floor(step);
            const a=profile[j-1]||[centre,radius],b=profile[j]||a;
            offset=a[0]+(b[0]-a[0])*(step-j);
            width=a[1]+(b[1]-a[1])*(step-j);
        }
        if(layout===palms.Drape && u<0)offset-=6*smooth(-u/14);
        // The two end caps overlap, with neither outline cut square.
        const inset=fore ? 1-.29*smooth((u+3)/26) : 1-.2*smooth((8-u)/23);

        const grow=profile?1+.175*smooth(u/34):1;
        points.push({i,u,v:sign*(v-offset)*21.6/width*inset*grow,weight});
    }

    function probe(u,v) {
        const tx=(x+(c*u-s*v*mirror)/k)/w;
        const gx=approach ? (u+60)/5 : (flip?1-tx:tx)*nx;
        const gy=approach ? (v+85)/5 : (y+(s*u+c*v*mirror)/k)/h*ny;

        const a=Math.floor(gx),b=Math.floor(gy),r=gx-a,t=gy-b;
        const stride=(nx+1)*2,base=b*stride+2*a;
        return axis=>{
            const data=d.vertexPositions[index],i=base+axis;
            return ((data[i]*(1-r)+data[i+2]*r)*(1-t)+
                (data[i+stride]*(1-r)+data[i+stride+2]*r)*t)*(axis?-px:px);
        };
    }
    return {index,out,points,elbow,fore,pin:fore?probe(0,0):null,
        axis:fore?probe(-110,0):probe(48,aim)};
}

// Replace a hard elbow-like corner by one rounded centre line shared by
// both meshes. Keep the wrist cross-section perpendicular to that line.
// Beyond the strip we use Cubism's vertices as-is, including finger contacts.
function sew(mesh,raw,fore,palm,heart) {
    const x=fore.pin(0),y=fore.pin(1);
    const ax=x-fore.axis(0),ay=y-fore.axis(1);
    const bx=palm.axis(0)-x,by=palm.axis(1)-y;
    const al=Math.hypot(ax,ay),bl=Math.hypot(bx,by);
    if(!(al>18 && bl>12))return raw;
    const fx=ax/al,fy=ay/al,hx=bx/bl,hy=by/bl;
    const {out,points}=mesh;
    out.set(raw);
    if(heart && mesh.fore)for(const {i,inset} of mesh.elbow){
        out[i]-=fx*inset/px;
        out[i+1]+=fy*inset/px;
    }
    const bend=40;
    for(const {i,u,v,weight} of points){
        // Keep a small overlap even at maximum forearm foreshortening.
        const t=mesh.fore ? u*al/110 + 7*smooth((u+48)/48) : u*bl/48;
        const q=Math.min(1,Math.max(0,(t+bend)/(2*bend)));
        const run=t>bend?t:bend*q*q;
        const dx=fx+(hx-fx)*q,dy=fy+(hy-fy)*q;
        const half=v/Math.max(.45,Math.hypot(dx,dy));
        const X=x+fx*t+(hx-fx)*run-dy*half;
        const Y=y+fy*t+(hy-fy)*run+dx*half;
        out[i]+=(X/px-raw[i])*weight;
        out[i+1]+=(-Y/px-raw[i+1])*weight;
    }
    return out;
}

// The inner cap of the upper arm sits behind the puff. At raised angles
// its original rounded end can peek out on the torso side of the cuff.
// Taper only that buried edge along the live, deformed cross sections.
function sleeveCap(left,vertices) {
    const out=new Float32Array(vertices.length);
    const weights=[];
    for(let j=0;j<12;j++){
        const y=j*(left?318:327)/22;
        for(let i=0;i<14;i++){
            const x=(left?i:13-i)*(left?192:183)/13;
            const inset=smooth((x-84)/88)*(1-smooth((y-75)/85));
            if(inset)weights.push([2*(j*14+i),inset*(left?3.2:2.8)]);
        }
    }
    return raw=>{
        out.set(raw);
        const step=left?-2:2;
        for(const [i,amount] of weights){
            const j=i+step*Math.floor(amount),u=amount%1;
            out[i]=raw[j]+(raw[j+step]-raw[j])*u;
            out[i+1]=raw[j+1]+(raw[j+1+step]-raw[j+1])*u;
        }
        return out;
    };
}

// The open drawing is painted with a very wide fan. In a conversational
// wave bring the distal rays closer together along the moving cross sections.
// The longitudinal axis, heel and forearm stay in the native lattice.
function inkOutline(left,vertices,index) {
    const out=new Float32Array(vertices.length);
    const pin=[158,470,784,1096,164,470,779,1074,155,460,773,1086,157,461,769,1083][index-1];
    const centre=(pin-(index-1)%4*313.5-19)*14/275;
    const weights=[];
    for(let row=0;row<=32;row++){
        // Blend toward the width of the registered contact forearm before
        // switching drawings. Keep the common wrist section unmodified.
        const fan=index===5 && row<11;
        const x0=fan ? 7.69 : centre;
        const axis=left ? x0 : 14-x0;
        const spread=fan ? .36*smooth((11-row)/8) :
            (index<=8 ? .147 : .093)*smooth((row-14)/11);
        if(!spread)continue;
        for(let col=0;col<15;col++){
            const x=col+(axis-col)*spread;
            const j=Math.min(13,Math.floor(x));
            weights.push([2*(row*15+col),2*(row*15+j),x-j]);
        }
    }
    return raw=>{
        out.set(raw);
        for(const [i,k,t] of weights){
            out[i]=raw[k]+(raw[k+2]-raw[k])*t;
            out[i+1]=raw[k+1]+(raw[k+3]-raw[k+1])*t;
        }
        return out;
    };
}

// A render-only view. Cubism's buffers remain pristine for the next update,
// repeated draws, pointer tests, idle and non-directed performances.
export function attachWristSeams(core,rig) {
    const d=core._model.drawables, original=core.getDrawableVertices;
    if(!original || !d?.vertexUvs)return;
    const parts=new Map();
    const shoulders=rig.joined?shoulderViews(core._model):null;
    for(const side of ['L','R']){
        const left=side==='L';
        const upper=d.ids.indexOf('Upper'+side);
        if(rig.joined)for(let n=1;n<=16;n++){
            const index=d.ids.indexOf('Ink'+n+side);
            if(d.vertexUvs[index]?.length===990)
                parts.set(index,{ink:true,shape:inkOutline(left,d.vertexUvs[index],n)});
        }
        if(rig.joined && d.vertexUvs[upper]?.length===644){
            parts.set(upper,{shape:sleeveCap(left,d.vertexUvs[upper])});
        }
        const foreID=d.ids.indexOf('RaisedFore'+side);
        if(foreID<0 || d.vertexUvs[foreID].length!==(left?720:640))continue;
        const fore=patch(d,foreID,side,left?[52,246,1,126.37,1,22]:[168,243,1,57.66,2,21],true);
        const choices=[];
        for(const [kind,layout] of Object.entries(palms)){
            const i=d.ids.indexOf('Touch'+kind+side);
            if(i>=0 && d.vertexUvs[i].length===950)choices.push(patch(d,i,side,layout));
        }
        const approach=d.ids.indexOf('ApproachFingers');
        if(left && approach>=0 && d.vertexUvs[approach].length===4410)
            choices.push(patch(d,approach,side,palms.Pinch));
        const base=d.ids.indexOf('RaisedHand'+side);
        if(base>=0)choices.push(patch(d,base,side,left?palms.Pinch:[21,20,1,30,-1,23,-6]));
        parts.set(foreID,{fore,choices});
        for(const palm of choices)parts.set(palm.index,{fore,palm});
    }
    core.getDrawableVertices=function(index){
        let raw=original.call(this,index);
        if(!rig.gesture && !rig.directed?.wrists && !rig.cheekExit?.wrists)return raw;
        const illustrated=rig.gesture || (rig.outgoing??rig).directed?.illustrated;
        if(illustrated && shoulders?.has(index))return shoulders.get(index)(raw);
        const part=parts.get(index);
        // A contact in-between samples both posed drawings, including the
        // one not currently submitted to Cubism's draw list.
        if(!part || (d.opacities[index]<.5 && !(part.ink && illustrated?.windows)))return raw;
        if(part.shape)return part.shape(raw);
        const palm=part.palm || part.choices.find(p=>d.opacities[p.index]>.5);
        if(!palm || d.opacities[part.fore.index]<.5)return raw;
        return sew(part.palm || part.fore,raw,part.fore,palm,
            rig.joined && d.ids[palm.index].startsWith('TouchHeart'));
    };
    return ()=>{core.getDrawableVertices=original;};
}
