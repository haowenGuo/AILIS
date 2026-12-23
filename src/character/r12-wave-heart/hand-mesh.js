import {ShapeUtils,Vector2} from 'three';
import {drawingsUV} from './palms.js';
import {handoff,matchPalm,matchSection} from './hand-handoff.js';

const rad=Math.PI/180;
const mix=(a,b,k)=>a+(b-a)*k;
const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
const ramp=(t,a,b)=>smooth((t-a)/(b-a));

export function pin(vertices,nx,ny,u,v){
    const x=u*nx,y=v*ny,i=Math.floor(x),j=Math.floor(y),dx=x-i,dy=y-j;
    const stride=2*(nx+1),k=i*2+j*stride;
    return [0,1].map(a=>{
        const q=k+a;
        return (a?1280:768)+(a?-2560:2560)*mix(
            mix(vertices[q],vertices[q+2],dx),mix(vertices[q+stride],vertices[q+stride+2],dx),dy);
    });
}

// Hand positions relative to the knot. The local turn is measured from
// an upright palm. Keep a living reference to the ribcage for both hands.
function track(keys,t) {
    let i=keys.findIndex(k=>t<k[0]);
    if(i===-1)return keys.at(-1).slice(1);
    if(i===0)return keys[0].slice(1);
    const a=keys[i-1],b=keys[i],p=keys[i-2]||a,q=keys[i+1]||b;
    const dt=b[0]-a[0],u=(t-a[0])/dt;
    return a.slice(1).map((v,j)=>{
        const k=j+1;
        const slope=(x,y,z,w)=>((z-y)*(y-x)<=0?0:(z-x)/w);
        const m=slope(p[k],v,b[k],b[0]-p[0]),n=slope(v,b[k],q[k],q[0]-a[0]);
        const z=mix(v,b[k],smooth(u))+dt*u*(1-u)*(m*(1-u)-n*u);
        return Math.min(Math.max(v,b[k]),Math.max(Math.min(v,b[k]),z));
    });
}

// Each key: phrase fraction, absolute inward offset (left canonical),
// drop, wrist angle, painting coordinate. 'rest' -> 'gather' and
// 'wave' -> 'curl' -> 'gather' both resolve to the same heart grip.
const pauseL=[[0,-55,238,150,0],[.26,-61,221,147,0],[.46,-38,225,133,0],[.68,-39,219,132,0]];
const greet=[[.12,-144,263,168,0],[.19,-126,196,134,0],[.245,-99,131,100,.2],
    [.286,-78,88,75,1],[.34,-73,42,39,2],[.394,-76,12,15,2.85],
    [.451,-79,6,-4,3],[.522,-76,7,12,3],[.598,-78,9,-3,3],[.68,-76,10,3,3],
    // Only reached if the following voice beat hasn't started. Return
    // through the relaxed palm rather than leaving the hand in the air.
    [.735,-76,10,3,3],[.775,-84,46,33,2],[.82,-98,117,85,1],[.89,-117,214,144,0]];
const resolveL=[[0,-39,219,132,0],[.095,-47,182,124,0],[.19,-59,162,101,0],
    [.258,-76,125,77,.34],[.31,-82,91,40,1],[.35,-79,82,34,1.12],
    [.423,-71,86,18,2],[.5,-63.45,85,15.069,2],[.658,-63.45,85,15.069,2],
    [.71,-73,88,21,2],[.773,-88,118,51,1],[.85,-102,196,120,0]];
const resolveR=[[0,-76,10,3,3],[.086,-89,25,2,2],[.14,-90,40,14,1.5],
    [.202,-83,54,26,1],[.285,-85,71,36,1],
    [.35,-78,79,34,.9],[.427,-71,86,18,0],
    [.5,-63.45,85,15.069,0],[.658,-63.45,85,15.069,0],[.701,-71,91,21,0],
    [.76,-84,116,55,1],[.852,-99,201,121,1]];

const approach=['rest','gather','curl','wave'], closeL=['rest','gather','heart'],closeR=['heart','gather','curl','wave'];
// The head and torso can rotate independently. Resolve contact in the
// deformed model, not in screen pixels or in an undeformed pose.
export function sampleWrist({points,shapes},t){
    let i=0;
    while(i<points.length-2 && t>points[i+1][0])i++;
    const from=shapes[i],to=shapes[i+1],u=ramp(t,points[i][0],points[i+1][0]);
    return {point:track(points,t),from,to,u};
}

export function illustratedWrist(path,t,elbow,pinW,sign,bx,by,nose,phase=t,sample=sampleWrist(path,t)){
    const {softReach}=path;
    const {point:[a,b,turn,lock],from,to,u}=sample;
    const w=ramp(phase,.077,.174)*(1-ramp(phase,.868,.935));
    const scale=mix(1.99,2.16,w);
    const cx=mix(bx,768+1280*(nose[0]+nose[70]),lock);
    const cy=mix(by,1280-1280*(nose[1]+nose[71])+75*scale,lock);
    let x=mix(pinW[0],cx+sign*a*scale,w),y=mix(pinW[1],cy+b*scale,w);
    // At the waist a hand moves toward the viewer. Leave enough projected
    // forearm BEFORE computing atan2: crossing the elbow flips it by 180°.
    const dx=sign*Math.sin(turn*rad),dy=-Math.cos(turn*rad);
    const advance=dx*(x-elbow[0])+dy*(y-elbow[1]);
    const short=130-advance;
    const extra=.5*(short+Math.hypot(short,12))*w*ramp(short,-55,-15);
    x+=extra*dx;
    y+=extra*dy;
    // Ease the target into a reach envelope around the moving elbow, in
    // model units. The palm stays full size. Keep native entry/exit intact.
    if(softReach){
        const length=Math.hypot(x-elbow[0],y-elbow[1]);
        if(length>291){
            const reach=291+62*Math.tanh((length-291)/62);
            const ratio=mix(1,reach/length,w);
            x=elbow[0]+(x-elbow[0])*ratio;
            y=elbow[1]+(y-elbow[1])*ratio;
        }
    }
    const angle=Math.atan2(sign*(x-elbow[0]),elbow[1]-y);
    const diff=turn*rad-angle;
    const tilt=Math.atan2(Math.sin(diff),Math.cos(diff));
    const grasp=mix(Number(from==='heart'),Number(to==='heart'),u);
    const spin=angle+mix(Math.max(-.49,Math.min(.49,tilt)),tilt,grasp)*w;
    return {elbow,x,y,spin,scale,sign,from,to,u:from===to?0:u,
        // As the arm unfolds the inner elbow lies on the upper arm. Avoid
        // outlining that hidden arc like the edge of a second sleeve.
        elbowFade:ramp((y-elbow[1])/Math.hypot(x-elbow[0],y-elbow[1]),-.2,.67)};
}

export function motion(rig,d,ids,left) {
    const side=left?'L':'R',sign=left?1:-1;
    const score=rig.directed,t=rig.t/score.seconds;
    const wave=score.acting?.R==='招手';
    const mesh=id=>d.vertexPositions[ids[id]];
    const [bx,by]=pin(mesh('Bow'),7,5,.5,.29);
    const elbow=pin(mesh('Upper'+side),13,22,left?51/192:130/183,left?270/318:279/327);
    // The contact rig has a pointed upper-arm cap on the right side.
    // Register the forearm over its visible centre rather than its inner edge.
    if(!left&&!wave&&!score.illustrated){
        const k=ramp(t,.27,.39)*(1-ramp(t,.708,.79));
        elbow[0]+=6*k;
        elbow[1]+=11*k;
    }
    const pinW=pin(mesh('RaisedFore'+side),left?17:15,19,left?52/247:168/219,left?246/282:243/277);
    const path=score.illustrated?.wrists?.[side];
    if(path){
        // Wrist landmarks use the score clock; native handoff is local to
        // the span in which this arm is actually performing.
        const span=path.spans?.find(([start,end])=>start<=t && t<end);
        const u=span?(t-span[0])/(span[1]-span[0]):t;
        // Only the edges of this clock are used (entry and exit blends).
        const scale=span?.[2]??1;
        const phase=u<.5?u/scale:1-(1-u)/scale;
        const hand=illustratedWrist(path,t,elbow,pinW,sign,bx,by,mesh('Nose'),phase,rig.wrist);
        hand.entry=handoff(phase,left,mesh(left?'ApproachFingers':'RaisedHandR'),pinW,pin);
        if(score.illustrated.nativePalms){
            // Same upper-arm rail as the R12 joint material. Use the
            // deformed arm, not screen vertical, to locate the inner crease.
            const [sx,sy]=pin(mesh('Upper'+side),13,22,left?85/192:97/183,left?180/318:189/327);
            const dx=sx-elbow[0],dy=sy-elbow[1],length=Math.hypot(dx,dy);
            if(length>1){
                const ax=dx/length,ay=dy/length;
                hand.upperAxis=[ax,ay];
                // Two landmarks on the opaque painted edges just above
                // the elbow. The rail widens differently on the two arms.
                const rail=(u,v)=>{
                    const [px,py]=pin(mesh('Upper'+side),13,22,u,v);
                    return Math.abs((py-elbow[1])*ax-(px-elbow[0])*ay);
                };
                // At +15 along the shaft the left atlas slopes down-right
                // across its width, the right one slopes up-right.
                const lo=left?rail(26/192,245/318):rail(95/183,276/327);
                const hi=left?rail(91/192,269/318):rail(158/183,253/327);
                // Blend the rails over a turn, independent of projected
                // forearm length. A pixel threshold snaps on a long reach.
                const fx=hand.x-elbow[0],fy=hand.y-elbow[1];
                const facing=(fx*ay-fy*ax)/(Math.hypot(fx,fy)||1);
                hand.outerWidth=mix(lo,hi,ramp(facing,-.68,.68));
            }
        }
        return hand;
    }
    const [a,b,turn,frame]=track(wave?(left?pauseL:greet):(left?resolveL:resolveR),t);
    const order=wave?approach:left?closeL:closeR;
    const w=wave?ramp(t,.152,.39)*(1-ramp(t,.735,.895)):1-ramp(t,.76,.885);
    const scale=mix(1.99,2.16,w);
    const x=mix(pinW[0],bx+sign*a*scale,w),y=mix(pinW[1],by+b*scale,w);
    const f=Math.atan2(sign*(x-elbow[0]),elbow[1]-y);
    const tilt=Math.atan2(Math.sin(turn*rad-f),Math.cos(turn*rad-f));
    const grip=order===closeL?ramp(frame,1,2):order===closeR?ramp(1-frame,0,1):0;
    const spin=f+mix(Math.min(.48,Math.max(-.48,tilt)),tilt,grip)*w;
    const i=Math.floor(frame);
    if(!wave&&!left&&t>=.76)
        return {elbow,x,y,spin,scale,sign,from:'gather',to:'rest',u:ramp(t,.76,.836)};
    return {elbow,x,y,spin,scale,sign,from:order[i],to:order[i+1]??order[i],u:frame-i};
}

// Align the axes of the fingers before interpolating. Opposite-facing
// edges otherwise move directly through each other when the palm rolls.
const roll={wave:0,curl:-55,gather:-55,heart:-110,rest:-13,cup:8,fist:0,point:0,pinky:0,paw:0,offer:-28};
export function silhouette(from,to,u){
    const a=drawingsUV[from],b=drawingsUV[to];
    const angle=(roll[to]-roll[from])*rad;
    const p=-u*angle,q=(1-u)*angle;
    const ax=Math.cos(p)*(1-u),ay=Math.sin(p)*(1-u),bx=Math.cos(q)*u,by=Math.sin(q)*u;
    const poly=a.map((v,i)=>{
        const w=b[i];
        return {x:v.x*ax-v.y*ay+w.x*bx-w.y*by,y:v.y*ax+v.x*ay+w.y*bx+w.x*by};
    });
    // When the extended fingers overlap in projection, let the outside
    // knuckles describe one soft edge before the grip (no stepped tips).
    const curl=from==='heart'||to==='heart';
    const weight=Math.sin(u*Math.PI)**.66;
    if(weight<1e-5)return poly;
    return poly.map(({x,y},i)=>{
        const sigma=(curl?3.5:a[0].u<0||b[0].u<0?3:1.3)*weight;
        const r=Math.min(Math.ceil(sigma*2.8),i,poly.length-1-i);
        let X=x,Y=y,n=1;
        for(let j=1;j<=r;j++){
            const k=Math.exp(-.5*(j/sigma)**2);
            X+=k*(poly[i-j].x+poly[i+j].x);
            Y+=k*(poly[i-j].y+poly[i+j].y);
            n+=2*k;
        }
        return {x:X/n,y:Y/n};
    });
}

// Layer coordinates stay in model space through the Cubism draw call.
// The art is only sampled inside the hand and forearm. No head, costume
// or baked background is ever drawn. A single moving outline bounds the
// in-between, even where ink inside the drawing changes.
function point(x,y,a,b=a,k=0,line=0,alpha=1) {
    return {x,y,u:a.u,v:a.v,s:b.u,t:b.v,k,line,alpha};
}
const armUV=(x,y)=>({u:x/1536,v:y/1024});
export function tessellate(pose){
    const {elbow,x,y,spin,scale,sign,from,to,u,elbowFade=0,entry,upperAxis}=pose;
    const [ex,ey]=elbow,c=Math.cos(spin),s=Math.sin(spin);
    const hand=silhouette(from,to,u).map(({x:X,y:Y},i)=>{
        const a=drawingsUV[from][i],b=drawingsUV[to][i];
        return point(x+sign*scale*(X*c-Y*s),y+scale*(X*s+Y*c),a,b,ramp(u,.24,.76));
    });
    if(entry)matchPalm(hand,pose);
    const tri=[];
    const polygon=hand.map(p=>new Vector2(p.x,p.y));
    for(const [i,j,k] of ShapeUtils.triangulateShape(polygon,[]))tri.push(hand[i],hand[j],hand[k]);
    const foreL=[],foreR=[];
    const distance=Math.hypot(x-ex,y-ey);
    const nx=(ey-y)/distance,ny=(x-ex)/distance;
    const bend=Math.atan2(sign*(x-ex),ey-y);
    const diff=Math.atan2(Math.sin(spin-bend),Math.cos(spin-bend));
    const width=Math.hypot(hand[0].x-hand.at(-1).x,hand[0].y-hand.at(-1).y)*.5;
    const section=(l,r)=>{
        if(entry && foreL.length<=18){
            const tilt=bend+diff*(1-ramp(foreL.length/18,0,.51));
            matchSection(l,r,foreL.length,sign,entry.weight,sign*Math.cos(tilt),Math.sin(tilt));
        }
        if(foreL.length)tri.push(foreL.at(-1),l,foreR.at(-1),l,r,foreR.at(-1));
        foreL.push(l);foreR.push(r);
    };
    section(point(hand[0].x,hand[0].y,armUV(346,222)),
        point(hand.at(-1).x,hand.at(-1).y,armUV(327,222)));

    // Transport sections along the forearm, rolling back into the elbow.
    // The change of heading is absorbed before reaching the fingers.
    for(let j=1;j<=18;j++){
        const z=j/18, q=1-ramp(z,0,.51), tilt=bend+diff*q;
        const r=mix(width,39,ramp(z,.02,.81))-4*ramp(z,.81,1);
        const dx=sign*Math.cos(tilt)*r,dy=Math.sin(tilt)*r;
        const push=-distance*z*.28*Math.sin(diff)*q;
        const X=mix(x,ex,z)+nx*push*sign,Y=mix(y,ey,z)+ny*push*sign;
        const cy=222+z*124, cx=336.5+z*23, rx=10+5*z;
        const left=point(X-dx,Y-dy,armUV(cx+rx,cy));
        const right=point(X+dx,Y+dy,armUV(cx-rx,cy));
        left.edge=-ramp(z,0,.31);right.edge=-left.edge;
        section(left,right);
    }
    // At a right angle the back of the forearm becomes the outer
    // contour of the upper arm. Round toward that tangent instead of
    // rotating a fixed half-ellipse through the painted rail.
    const home=entry?.weight??0;
    let reach=42-7*home,skew=0;
    if(upperAxis){
        const [ax,ay]=upperAxis,cos=ax*ny-ay*nx,sin=ax*nx+ay*ny;
        const weight=(1-ramp(home,.08,.87))*ramp(cos,-.97,-.51)*(1-ramp(cos,.32,.91));
        reach=mix(reach,Math.min(39,Math.max(34,pose.outerWidth??35))+.55,weight);
        skew=weight*sin*6.5*ramp(cos,-.55,.09);
    }
    for(let j=1;j<=9;j++){
        const theta=j*Math.PI/18,k=Math.sin(theta),depth=reach*k,r=35*Math.cos(theta);
        const X=ex-ny*depth+nx*skew*k*k,Y=ey+nx*depth+ny*skew*k*k;
        const dx=sign*nx*r,dy=sign*ny*r;
        const left=point(X-dx,Y-dy,armUV(360+r*.37,346+.34*depth));
        const right=point(X+dx,Y+dy,armUV(360-r*.37,346+.34*depth));
        if(!upperAxis && elbowFade)left.alpha=right.alpha=1-.84*elbowFade*Math.sin(theta)**2;
        if(entry){
            const a=foreL[18],b=foreR[18];
            left.homeU=a.homeU;left.homeV=a.homeV;
            right.homeU=b.homeU;right.homeV=b.homeV;
        }
        left.edge=-1;right.edge=Math.cos(theta)*2-1;
        section(left,right);
    }
    if(upperAxis && entry){
        // RaisedFore uses a painted, translucent tip. Project the actual
        // texels around its pin instead of stretching the last row over
        // the whole cap. Both silhouettes share one mesh at the switch.
        const left=sign===1,fx=left?-148:126,fy=left?201:199;
        const len=Math.hypot(fx,fy);
        for(let i=11;i<foreL.length;i++)for(const p of [foreL[i],foreR[i]]){
            const along=((p.x-ex)*ny-(p.y-ey)*nx)*len/distance;
            const across=(p.x-ex)*nx+(p.y-ey)*ny;
            const w=ramp(i,11,15);
            p.homeU=mix(p.homeU,((left?399:500)+(fx*along-fy*across)/len)/2048,w);
            p.homeV=mix(p.homeV,((left?1461:1460)+(fy*along+fx*across)/len)/4096,w);
        }
    }
    const outer=[...hand,...foreR.slice(1),...foreL.slice(1,-1).reverse()];

    // Feather the vector perimeter rather than softening the whole hand.
    function ring(i,r,opacity){
        const v=outer[i],p=outer.at(i-1),n=outer[(i+1)%outer.length];
        const x=n.y-p.y,y=p.x-n.x,d=Math.hypot(x,y)||1;
        // Keep the outside contour continuous up to the wrist. Only the
        // rounded overlap inside the elbow loses its line on extension.
        const cap=entry?ramp(Math.min(i-hand.length+1,outer.length-i),upperAxis?11:17,upperAxis?15:24):0;
        const fade=i<hand.length? .88 : .53*v.alpha*(1-(entry?.weight??0)*(upperAxis?1:elbowFade)*cap);
        return point(v.x+sign*r*x/d,v.y+sign*r*y/d,v,v,0,1,opacity*fade);
    }
    const bands=[[-1,0],[.14,.58],[1.9,0]].map(([r,a])=>outer.map((_,i)=>ring(i,r,a)));
    for(let i=0;i<outer.length;i++){
        const j=(i+1)%outer.length;
        for(let k=1;k<bands.length;k++){
            const a=bands[k-1],b=bands[k];
            tri.push(a[i],b[i],b[j],a[i],b[j],a[j]);
        }
    }
    return tri;
}
