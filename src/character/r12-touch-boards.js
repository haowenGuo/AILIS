import {reachScores as scores, reachArm, reachIds, switchArt} from './r12-reach.js';

// The desktop and motion exporter use the same 60 Hz pose tables.
const ease = x => { const t=Math.min(1,Math.max(0,x)); return t*t*(3-2*t); };
// Hermite tangents keep velocity at a passing key but stop at an extremum.
function spline(points,t,col) {
    if (t <= points[0][0]) return points[0][col];
    if (t >= points.at(-1)[0]) return points.at(-1)[col];
    let i=0;
    while (t > points[i+1][0]) i++;
    const a=points[i],b=points[i+1],dt=b[0]-a[0],u=(t-a[0])/dt;
    const slope=(x,y)=>(y[col]-x[col])/(y[0]-x[0]);
    const d=slope(a,b), tangent=s=>s*d<=0?0:2*s*d/(s+d);
    const m=i?tangent(slope(points[i-1],a)):0;
    const n=points[i+2]?tangent(slope(b,points[i+2])):0;
    return a[col]+(b[col]-a[col])*ease(u)+dt*u*(1-u)*((1-u)*m-u*n);
}
export const boards = Object.entries(scores).map(([key,{zone,face,seconds,reply}]) =>
    ({ key, zone, face, seconds, reply:!!reply }));
export const isBoard = key => Object.hasOwn(scores,key);
export const directionalBoard = key => isBoard(key) && !!scores[key].right;
const variants = Object.values(scores).flatMap(s => s.right ? [s,s.right] : [s]);
export const extensionIds = [...new Set(variants.flatMap(s => [
    ...Object.keys(s.body).filter(k => k.startsWith('Touch')),
    ...Object.entries(s.hands).flatMap(([side,rows])=>['TouchHide'+side,...rows.map(r=>'Touch'+r[0]+side)])
]).map(k=>'Param'+k).concat(reachIds))];

// Compile on first use only. The normal player handles ownership, speech,
// sub-frame sampling, gaze and breath. Do not bake a second render loop.
export function boardCurves(clip,key,side='R') {
    const spec=side==='R' && directionalBoard(key) ? scores[key].right : scores[key];
    return compileBoard(clip,spec);
}

// Dynamic spoken poses are private to a playback, never inserted in the tap catalog.
export function compileBoard(clip,spec) {
    const end=spec.seconds, count=clip.duration*60+1;
    const tracks=new Map(clip.curves.map(c=>[c.Id,c]));
    const channels=new Map();

    // A base Listen pose leans left with the hands down. Its offsets must
    // not be applied a second time to wrist positions authored in model space.
    const neutral=[.19,0];
    const body=Object.entries({ Lean:neutral,Weight:neutral,AilisAngleX:neutral,AilisAngleY:neutral,
        AilisAngleZ:neutral,EyeBallX:neutral,EyeBallY:neutral,BrowLY:neutral,BrowRY:neutral,
        ...spec.body }).map(([k,keys])=>{
        const pts=[[0,k.endsWith('Open')&&!k.startsWith('Touch')?1:0]];
        for(let i=0;i<keys.length;i+=2)pts.push([keys[i],keys[i+1]]);
        return [k,pts];
    });
    const tip=body.find(([name])=>name==='TouchTip')?.[1]||[[0,0]];
    const arms=['L','R'].filter(s=>spec[s]).map(side=>[side,reachArm(side,spec[side],end,spline,tip)]);
    let frame=0;
    function set(k,v){
        if(!channels.has(k))channels.set(k,new Float32Array(count));
        channels.get(k)[frame]=v;
    }
    for(;frame<=Math.ceil(end*60);frame++){
        const t=frame/60;
        for(const [side,route] of arms){
            route(t,set);
            set('ArmFront'+side,t>.21 && t<end-.13?1:0);
            const weights={};
            const ink=spec.ink?.[side];
            const pose=ink?.findLast(([at])=>at<=t)?.[1]??0;
            let hide=Number(pose!==0);
            if(ink){
                set('TouchInk'+side,pose);
                set('TouchJoined'+side,hide);
            }
            for(const [kind,on,off] of spec.hands[side]||[]){
                const w=Number(!pose && t>=on && t<off);
                hide+=w;
                weights[kind]=(weights[kind]||0)+w;
            }
            for(const [kind,w] of Object.entries(weights))set('Touch'+kind+side,w);
            set('TouchHide'+side,hide);
        }
        for(const [k,points] of body)set(k,spline(points,t,1));
        // RearFingers is the same open hand, registered behind the cloth.
        // Share the regular replacement mask; never draw both depth planes.
        if(channels.get('TouchRearPalm')?.[frame]===1)set('TouchHideL',1);
    }
    for(const s of ['L','R'])for(const k of ['Shoulder','Elbow','Wrist'])channels.set(k+s,new Float32Array(count));
    for(const [k,samples] of channels){
        const Id='Param'+k;
        const span=Id.startsWith('ParamTouch') ? .32 : .19;
        if(!k.startsWith('Touch'))samples.fill(samples[frame-1],frame);
        tracks.set(Id,{Id,samples,span,lag:0});
    }
    return [...tracks.values()];
}

// On interruption, finish just the mechanical release. Never interpolate a
// rotated arm matrix through zero or delay the incoming voice and expression.
export function boardExit(key,curves,time,clock) {
    return releaseBoard(scores[key],curves,time,clock);
}

// Speech may interrupt a long hold anywhere. Use distance along the authored
// path, not time on that hold, to budget the short release. Never lerp across
// unrelated poses or across two different hand paintings.
function releasePath(outgoing,start,end) {
    const motion=outgoing.filter(c=>/^Param(Arc[UF][CSKT][LR]|GatherHands|Touch(Raise|Tuck|Shrug)[LR])$/.test(c.Id));
    const steps=Math.ceil(Math.abs(end-start));
    const distance=new Float32Array(steps+1);
    const frame=i=>start+(end-start)*i/steps;
    for(let i=1;i<=steps;i++){
        const a=Math.round(frame(i-1)),b=Math.round(frame(i));
        let d=0;
        for(const {Id,samples} of motion){
            const weight=Id.startsWith('ParamArc') ? (Id.at(-2)==='C'?2:1) : 1.5;
            d+=((samples[b]-samples[a])*weight)**2;
        }
        distance[i]=distance[i-1]+.008+Math.sqrt(d);
    }
    return u=>{
        const at=distance[steps]*(.5*u+.5*ease(u));
        let i=1;
        while(i<steps && distance[i]<at)i++;
        return frame(i-1+(at-distance[i-1])/(distance[i]-distance[i-1]));
    };
}

// Overlap just the neutral-palm lead-in when two spoken cues share a bent
// arm. Stop before either incoming palm changes. Joined poses (e.g. skirt
// grip) keep their own timing once their approach starts.
function leadIn(outgoing,next) {
    if(!next?.directed || next.folded)return 0;
    const arms=next.curves.filter(c=>/^ParamTouchHide[LR]$/.test(c.Id));
    if(!arms.some(c=>outgoing.some(o=>o.Id===c.Id)))return 0;
    let frame=Infinity;
    for(const {Id,samples} of arms){
        const first=samples.findIndex(x=>x===1);
        const turn=next.curves.find(c=>c.Id==='ParamArcFC'+Id.at(-1));
        if(first<2 || !turn)return 0;
        // ArcFC = (cos(delta) - 1)/2. About 70 degrees from the
        // relaxed forearm, but always on the open-hand side of the swap.
        const bent=turn.samples.findIndex(x=>x<-.33);
        frame=Math.min(frame,first-1,bent<0?first-1:bent);
    }
    return frame/60;
}

// For a continuing hand do not extend back out to rest between two lifts.
// The other hand still finishes its normal return. Stop on the neutral side
// of the painting switch; never bridge a grip or a fully outstretched arm.
function elbowStops(outgoing,next,start,end) {
    const stops={};
    for(const side of ['L','R']){
        const hide='ParamTouchHide'+side;
        const palm=outgoing.find(c=>c.Id===hide)?.samples;
        if(!palm?.[Math.floor(start)] || !next.curves.some(c=>c.Id===hide))continue;
        const f=end>start ? palm.findLastIndex(Boolean)+1 : palm.findIndex(Boolean)-1;
        const turn=outgoing.find(c=>c.Id==='ParamArcFC'+side)?.samples[f];
        if(turn<-.04 && turn>-.45)stops[side]=f;
    }
    return stops;
}

// C/S encode a rotation; K/T are the depth correction along that axis.
// Interpolating these four numbers directly collapses the palm during turns.
export function mixArmAxes(from,to,incoming,weight,transfer=false,turnOffset) {
    const turn={};
    for(const side of ['L','R'])for(const limb of ['U','F','H']){
        const base='ParamArc'+limb;
        const c=base+'C'+side,s=base+'S'+side;
        if(!(c in from) || !incoming.has(c))continue;
        const a=Math.atan2(from[s],1+2*from[c]);
        const diff=Math.atan2(to[s],1+2*to[c])-a;
        let delta=Math.atan2(Math.sin(diff),Math.cos(diff));
        if(limb==='F'){
            // An arm joining or leaving a pair has to pass in front of
            // the waist. Choosing the shortest turn at +/-180 can instead
            // fling a resting hand out past the shoulder.
            if(transfer && (!from['ParamArmFront'+side] || !to['ParamArmFront'+side])){
                const dir=side==='L'?1:-1;
                const local=x=>dir*x>Math.PI*.70 ? x-dir*2*Math.PI : x;
                delta=local(a+diff)-local(a);
            }
            turn[side]=delta;
        }
        // Keep the palm on the same side of the angle wrap as its forearm.
        if(limb==='H' && side in turn)
            delta+=2*Math.PI*Math.round((turn[side]-delta)/(2*Math.PI));
        const angle=a+(turnOffset ? turnOffset(c,s,delta) : weight*delta);
        const x=Math.cos(angle),y=Math.sin(angle);
        if(limb!=='H'){
            const k=base+'K'+side,t=base+'T'+side;
            const depth=p=>p[k]*(1+2*p[c])+p[t]*p[s];
            const scale=depth(from)*(1-weight)+depth(to)*weight;
            from[k]=scale*x;
            from[t]=scale*y;
        }
        from[c]=(x-1)/2;
        from[s]=y;
    }
}

// At a known spoken boundary use the outgoing pose and the next raised
// approach as endpoints. A grip on fabric still needs its own release.
// Never sample a future cue before its audio onset.
function crossReach(outgoing,time,clock,next,previous) {
    if(!next?.wrists || next.grip || next.folded)return;
    const incoming=new Map(next.curves.map(c=>[c.Id,c.samples]));
    const ink=id=>id.startsWith('ParamTouchInk');
    if(!outgoing.some(c=>ink(c.Id) && incoming.has(c.Id)))return;
    const at=Math.round(time*60);
    // Don't spend the next beat's holding time on this transition.
    // A middle beat advances exactly one second per second of speech.
    const releaseBow=previous?.pair==='理领结' && next.acting?.pair==='张开双臂';
    const unveil=previous?.pair==='比心' && next.acting?.pair==='捂脸';
    const leaveCheek=previous?.pair==='捧脸' &&
        (next.acting?.L==='招手' || next.acting?.R==='招手');
    const entry=unveil ? Math.min(.94,next.peak*.63) : releaseBow ? Math.min(.65,next.peak*.50) :
        next.linked ? Math.min(.68,next.peak*.63) : Math.min(1.08,next.peak*.74);
    const to=Math.round(entry*60);
    const start={},target={},from={};
    const ids=new Set(outgoing.map(c=>c.Id));
    for(const id of incoming.keys())if(/^Param(Arc|Touch|ArmFront)/.test(id))ids.add(id);
    for(const {Id,samples} of outgoing)start[Id]=samples[Math.min(at,samples.length-1)];
    if(!['L','R'].some(s=>start['ParamTouchInk'+s]!==undefined &&
        incoming.get('ParamTouchHide'+s)?.[to]))return;
    // Include the free hand as well. When a heart turns into a wave, the
    // lowering hand should relax instead of carrying half a heart to the hip.
    const moving=['L','R'].filter(s=>ids.has('ParamTouchInk'+s) &&
        (start['ParamTouchHide'+s] || incoming.get('ParamTouchHide'+s)?.[to]));
    for(const id of ids){
        start[id]??=0;
        target[id]=incoming.get(id)?.[to]??0;
    }
    const handoff=side=>{
        if(releaseBow)return 9;
        if(previous?.pair==='比心' && next.acting?.pair==='捂脸')return 9;
        if(previous?.pair==='比心' && next.acting?.[side]==='招手')return 12;
        if(previous?.[side]==='招手' && next.acting?.pair==='比心')return 12;
        return 1;
    };
    let duration=next.linked ? entry : Math.min(unveil ? .72 : .56,entry),cancelled=false;
    const exit=(now,pose,set,current)=>{
        if(!cancelled && current!==next){
            // A stop or third onset supersedes the destination. Release from
            // the last applied pose instead of flashing the old destination.
            cancelled=true;
            for(const id of ids){
                start[id]=from[id]??start[id];
                target[id]=0;
            }
            clock=now;
            duration=.30;
        }
        const u=Math.max(0,Math.min(1,(now-clock)/duration));
        const w=ease(u);
        for(const id of ids)from[id]=start[id];
        mixArmAxes(from,target,ids,w,true);
        if(unveil && !cancelled){
            // Fingers leave the heart sideways before rising. Keep length
            // and the wrist angle intact while parting both forearms.
            for(const s of moving){
                const a=(s==='L'?-1:1)*.21*Math.sin(Math.PI*u)**2;
                const c=Math.cos(a),sn=Math.sin(a);
                for(const k of ['F','H']){
                    const base='ParamArc'+k, x=1+2*from[base+'C'+s],y=from[base+'S'+s];
                    from[base+'C'+s]=(x*c-y*sn-1)/2;
                    from[base+'S'+s]=x*sn+y*c;
                }
                const dx=from['ParamArcFK'+s],dy=from['ParamArcFT'+s];
                from['ParamArcFK'+s]=dx*c-dy*sn;
                from['ParamArcFT'+s]=dx*sn+dy*c;
            }
        }
        if((releaseBow || leaveCheek) && !cancelled){
            // Retreat toward the camera before passing down the bodice.
            // Shorten only the projected forearm along its current axis;
            // the fingers keep their length and the bow remains visible.
            for(const side of moving){
                if(leaveCheek && next.acting[side])continue;
                const c=1+2*from['ParamArcFC'+side],s=from['ParamArcFS'+side];
                // As one hand waves the other leaves the cheek towards the
                // viewer, not through the nose and opposite wrist.
                const drop=leaveCheek ? .55*Math.sin(Math.PI*u)**2*(1.35-u)
                    : .247*Math.sin(Math.PI*w)**2;
                from['ParamArcFK'+side]-=drop*c;
                from['ParamArcFT'+side]-=drop*s;
            }
        }
        for(const id of ids){
            let v=from[id];
            if(switchArt(id)){
                // One silhouette per arm, including heart → open palm.
                // Do not interpolate through integer atlas indices.
                if(cancelled)v=u<.58?start[id]:0;
                else if(u<.22)v=start[id];
                else if(u>.70)v=target[id];
                else if(moving.includes(id.at(-1)))
                    v=ink(id)?handoff(id.at(-1)):Number(/^ParamTouch(Hide|Joined)[LR]$/.test(id));
                else v=u<.5?start[id]:target[id];
            }else if(id.startsWith('ParamArmFront')){
                // Move the entire chain in front of the skirt before the
                // wrist crosses its silhouette, even for a newly added arm.
                if(u>0 && u<1)v=Math.max(v,target[id]);
            }else if(!id.startsWith('ParamArc'))v+=(target[id]-v)*w;
            if(u===1)v=target[id];
            from[id]=v;
            pose[id]=v;
            set(id,id.startsWith('ParamArmFront')?Number(v>=.5):v);
        }
        return u<1;
    };
    exit.wrists=true;
    exit.leadTime=(now,current)=>current===next ? Math.min(entry,Math.max(0,now-clock)*(entry/duration)) : 0;
    return exit;
}

// A long story may lower both hands several times. Return only along
// the current run, never re-enact an earlier/later gesture in a short exit.
function armExitFrame(curves,frame,last,holdAt) {
    const ink=curves.filter(c=>c.Id==='ParamTouchInkL'||c.Id==='ParamTouchInkR');
    const raised=i=>ink.some(c=>c.samples[i]>0);
    let start=Math.floor(frame),end=start;
    if(!raised(start))return;
    while(start>0 && raised(start))start--;
    while(end<last && raised(end))end++;
    return holdAt!=null || frame-start<end-frame ? start : end;
}

export function releaseBoard({peak,seconds,folded,directed,contact,wrists,linked,grip,acting,illustrated},curves,time,clock,next,holdAt) {
    if(time<.2 || time>=seconds-.1)return null;
    let target=time<peak || holdAt!=null ? (directed?0:.15) : (directed?seconds:seconds-.08);
    if(illustrated?.wrists){
        const frame=armExitFrame(curves,time*60,Math.round(seconds*60),holdAt);
        if(frame==null)return null;
        target=frame/60;
    }
    // Illustrated takes can have a long wrist path. Let the hand settle
    // instead of compressing the whole path into a short touch release.
    const distance=Math.abs(target-time);
    const duration=illustrated ? Math.min(.82,distance) : Math.min(.48,distance*.7);
    if(!duration)return null;
    const outgoing=curves.filter(c=>/^Param(Arc|Touch|ArmFront|StageBehind$)/.test(c.Id) ||
        (directed && c.Id==='ParamGatherHands') ||
        (folded && /^Param(Fold|Curl)[LR]$/.test(c.Id)));
    if(linked && !grip && time>=peak && time<seconds*.87) {
        const bridge=crossReach(outgoing,time,clock,next,acting);
        if(bridge)return bridge;
    }
    const path=directed ? releasePath(outgoing,time*60,target*60) : null;
    const entry=directed && !folded && !contact && duration>.3 ? Math.min(duration*1.15,leadIn(outgoing,next)) : 0;
    const incoming=entry && new Set(next.curves.map(c=>c.Id));
    const stops=entry ? elbowStops(outgoing,next,time*60,target*60) : {};
    const outgoingPose={};

    const exit=(now,pose,set,current)=>{
        const u=Math.min(1,Math.max(0,(now-clock)/duration));

        const open=entry && current===next;
        const position=path ? path(u) : (time+(target-time)*ease(u))*60;
        exit.sampleTime=position/60;
        const blend=open ? ease((u-.73)/.27) : 0;
        for(const {Id,samples} of outgoing){
            const stop=open ? stops[Id.at(-1)] : undefined;
            const f=stop===undefined ? position : target>time ? Math.min(position,stop) : Math.max(position,stop);
            const i=Math.floor(f);

            const j=Math.min(i+1,samples.length-1);
            outgoingPose[Id]=u===1?0:switchArt(Id)?samples[i]:samples[i]+(samples[j]-samples[i])*(f-i);
        }
        if(blend)mixArmAxes(outgoingPose,pose,incoming,blend);
        for(const {Id} of outgoing){
            let v=outgoingPose[Id];
            if(blend && !Id.startsWith('ParamArc') && incoming.has(Id) && !switchArt(Id))
                v+=(pose[Id]-v)*blend;
            pose[Id]=v;
            set(Id,Id.startsWith('ParamArmFront')?Number(v>=.5):v);
        }

        return u<1;
    };
    if(wrists)exit.wrists=true;
    if(entry)exit.leadTime=(now,current)=>{
        const u=Math.min(1,Math.max(0,(now-clock)/duration));
        return current===next ? entry*(u+.58*u*(1-u)) : 0;
    };

    return exit;
}
