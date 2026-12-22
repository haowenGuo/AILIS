// R12 offsets in model drawing units. See StageRig.localDelta and layers.tsv:
// at low EyeOpen, the baked model compresses every eye layer by 91% of the
// closure. Retain the White mask, but restore the iris behind it. Only
// provide the renderer with a temporary view; never edit Cubism buffers.
const unit=1/2560;
const eyeParts=['White','Iris','LashUpper','LashLower','Lid'];
const oralParts=['Lips','MouthInside','Teeth','Tongue'];
// Drawing-space bounds in layers.tsv. Outer lash tips extend beyond the
// whites. Curving them about the centre of each texture cuts across the eye.
const surfaces={
    White:[[815,81,15],[670,82,15]],
    LashUpper:[[815,95,17],[650,105,19]],
    LashLower:[[832,78,14],[653,84,15]]
};

export function expressionVertices(out,raw,part,side,sample,nose,mouth){
    const {values:p,weight,lowerLid}=sample;
    // The horizontal edge of the 6x6 nose follows the tilt of the face.
    const nx=nose[10]-nose[0],ny=nose[11]-nose[1],norm=Math.hypot(nx,ny);
    if(!norm)return raw;
    const c=nx/norm,s=ny/norm;
    const put=(i,x,y)=>{
        out[i]=raw[i]+weight*(c*x+s*y)*unit;
        out[i+1]=raw[i+1]+weight*(s*x-c*y)*unit;
    };
    if(side===undefined){
        if(sample.audioMouth)return raw;
        // All four mouth surfaces share the same moving centre, even while
        // crossing from the closed lip line to the smile interior.
        const mid=mouth.length/2-1;
        const ox=(mouth[mid-1]+mouth[mid+1])/2,oy=(mouth[mid]+mouth[mid+2])/2;
        const purse=Math.min(1,Math.max(0,-p[6]*1.46))*Math.min(1,p[7]*4);
        const width=1-.6*purse-.088*p[7]+(sample.oralWidth||0)*purse*(sample.acting||0);
        for(let i=0;i<raw.length;i+=2){
            const u=((raw[i]-ox)*c+(raw[i+1]-oy)*s)/unit;
            const v=((raw[i]-ox)*s-(raw[i+1]-oy)*c)/unit;
            const rim=Math.min(1,(u/22)**2);
            const frown=sample.contour?Math.max(0,-p[6])*(1-.79*p[7]):0;
            const pout=sample.pout??0,sad=sample.sad??0;
            put(i,u*(width-1-.13*frown-.14*sad),
                purse*(rim*2.7-1)+v*(.15*p[7]-.06*purse)+frown*(7*rim-2)
                +sad*(8*rim-3)+pout*(4*rim-4+v*.38));
        }
        return out;
    }
    const open=p[side],closed=1-open,down=Math.max(0,-p[3]);
    const rest=lowerLid;
    const descent=closed*(2+8*rest)+down*3;
    const shape=surfaces[part]?.[side];
    const [corner,span]=surfaces.White[side];
    for(let i=0;i<raw.length;i+=2){
        let dx=0,dy=descent;
        if(part==='Iris'){
            // 9 columns x 8 rows; restore height, NOT a larger mask.
            const y=42*(Math.floor(i/18)/7-.5);
            dy+=y*.91*closed-3*p[3]-1.8*closed+down*4;
            dx=6*p[2];
            if(sample.round){
                const r=sample.round*(sample.acting??0);
                dx-=(i/2%9-4)*1.23*r;
                dy-=y*.21*r;
            }
        }else if(part==='Lid'){
            // Shy frame 3 has a downward arc; the laughing blink curves up.
            const u=(i/2%13)/6-1;
            const v=Math.floor(i/26)/(raw.length/26-1)-.5;
            dy+=rest*(14-26*u*u+(side?9:-9)*u)+v*5;
        }else{
            // Keep the mask and both lashes together as the eye looks down.
            const upper=part==='LashUpper';
            const [left,width,stride]=shape;
            const x=left+width*(i/2%stride)/(stride-1);
            const q=2*(x-corner)/span-1;
            const u=Math.max(-1,Math.min(1,q));
            if(sample.acting){
                const k=sample.acting*open;
                dy+=k*(side?u:-u)*(sample.lidTilt??0)*(part==='LashLower'?.42:1);
                dy+=k*(sample.round??0)*(1-u*u)*(upper?-7:part==='White'?((Math.floor(i/(stride*2))/(raw.length/(stride*2)-1))*12-7):5);
            }
            dy+=Math.min(1,closed*1.8)*rest*(5-11*u*u);
            if(upper){
                const row=Math.floor(i/(2*stride))*6;
                dy+=(row-18)*.75*closed;
                // The R12 lash drawings include short inner strokes sitting
                // over the iris at rest. Tuck them under the lash as the iris
                // looks away, without moving the wing or stretching the white.
                const away=Math.max(0,side?p[2]:-p[2]);
                const inner=Math.min(1,Math.max(0,(16-Math.abs(x-left-(side?47:56)))/9));
                dy-=away*inner*Math.max(0,row-13)*.8*(1-.16*closed);
            }
        }
        put(i,dx,dy);
    }
    return out;
}

// Continuous model-space bend. All connected layers sample the same
// field at a given coordinate, including clipping masks. The field fades
// above the sock cuff and is only present on five isolated body studies.
export function poseVertices(out,raw,posture,level,cx,cy,leg=0){
    const ramp=x=>{const f=Math.min(1,Math.max(0,x));return f*f*(3-2*f)};
    for(let i=0;i<raw.length;i+=2){
        const x=(raw[i]-cx)/unit,y=(cy-raw[i+1])/unit;
        let dx=0,dy=0;
        if(posture===394||posture===395){
            const knee=ramp((y-800)/285)*ramp((1430-y)/345);
            if(posture===394)dx=leg*knee*23;
            else dx=-knee*24;
            dy=(posture===394?12:66)*ramp((1380-y)/505);
        }else if(posture===391){
            const shoulder=ramp((y+122)/132)*ramp((453-y)/324)*ramp((Math.abs(x)-57)/158);
            dx=-x*.086*shoulder;
            dy=-49*shoulder+10*ramp((93-y)/160);
        }else{
            const amount=posture===389?.106:-.094,falloff=ramp((900-y)/950);
            dx=amount*falloff*x;
            dy=amount*falloff*(y+523);
        }
        out[i]=raw[i]+dx*level*unit;out[i+1]=raw[i+1]-dy*level*unit;
    }
    return out;
}
export function attachFaceMeshes(core,current){
    const d=core._model.drawables,parts=new Map();
    const get=core.getDrawableVertices,opacity=core.getDrawableOpacity;
    const mesh=id=>d.vertexPositions[d.ids.indexOf(id)];
    const nose=mesh('Nose'),mouth=mesh('MouthInside');
    const bow=mesh('Bow'),posed=new Map();
    if(nose?.length!==72 || mouth?.length!==360 || !get || !opacity)
        throw Error('表情近景需要 R12 眼口网格');
    const add=(id,part,side)=>{
        const index=d.ids.indexOf(id);
        parts.set(index,{part,side,out:new Float32Array(d.vertexPositions[index].length)});
    };
    for(const side of [0,1])for(const part of eyeParts)add(part+(side?'R':'L'),part,side);
    for(const part of oralParts)add(part,part);
    core.getDrawableVertices=function(index){
        const raw=get.call(this,index),info=parts.get(index),face=current();
        if(!face)return raw;
        const input=info?expressionVertices(info.out,raw,info.part,info.side,face,nose,mouth):raw;
        if(!face.posture||!face.pressure||!bow?.length||!input?.length)return input;
        if(!posed.has(index))posed.set(index,new Float32Array(input.length));
        const cx=(bow[0]+bow[bow.length-2])/2,cy=(bow[1]+bow[bow.length-1])/2;
        const name=d.ids[index];
        const leg=name==='ThighL'||name==='CalfL'?1:name==='ThighR'||name==='CalfR'?-1:0;
        return poseVertices(posed.get(index),input,face.posture,face.pressure*face.weight,cx,cy,leg);
    };
    core.getDrawableOpacity=function(index){
        const alpha=opacity.call(this,index),info=parts.get(index),face=current();
        if(!info||!face)return alpha;
        if(info.part==='Teeth'&&!face.audioMouth)return alpha*(1-Math.min(1,Math.max(0,-face.values[6]*2))*face.weight);
        if(info.side===undefined || !alpha)return alpha;
        // A half-open eye is not a dissolve to a closed lash illustration.
        const t=Math.max(0,Math.min(1,(face.values[info.side]-.09)/.21));
        const a=t*t*(3-2*t);
        return alpha+face.weight*((info.part==='Lid'?1-a:a)-alpha);
    };
    return ()=>{core.getDrawableVertices=get;core.getDrawableOpacity=opacity;};
}
