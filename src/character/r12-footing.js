import {plantedFoot,footwearMaterial} from './r12-planted-foot.js';

// Render-space tailoring for the R12 calf/ruffle, stocking and pump.
// All lengths are native design pixels. The two stacks of the right
// leg share the same UVs but are drawn on opposite sides of the skirt.
const unit=2560;
const smooth=(lo,hi,t)=>{
    const k=Math.max(0,Math.min(1,(t-lo)/(hi-lo)));
    return k*k*(3-2*k);
};

function tailoring(uv,kind,left){
    const delta=new Float32Array(uv.length);
    const side=left?-1:1;
    for(let i=0;i<uv.length;i+=2){
        const u=(uv[i]-uv[0])*2048,v=(uv[1]-uv[i+1])*4096;
        if(kind==='Ruffle'){
            // Tuck the skin behind the scallops without lifting the seam
            // over the stocking. The centre needs slightly more overlap.
            const x=u/(left?176:177)*2-1;
            delta[i+1]=-(5+3*(1-x*x))*(1-smooth(0,87,v));
            continue;
        }
        const shoe=kind==='Shoe';
        const y=shoe?(left?2254:2253)+v:1928+v;
        const x=u-(shoe?69.5:left?97.5:49.5);
        // Raise the vamp and lower the tips of the side walls. Shorten
        // the visible instep, keeping the sole on its original baseline.
        const vamp=smooth(2190,2410,y)*(1-smooth(2410,2508,y));
        const rim=smooth(2175,2253,y)*(1-smooth(2253,2406,y));
        const dy=22*rim-21*vamp;
        // Both surfaces follow the same outward arc at the projected
        // height, so the stocking stays inside the shoe as it turns.
        const z=y+dy;
        const toe=smooth(2280,2470,z);
        const turn=side*(4*smooth(2110,2270,z)+32*smooth(2250,2515,z));
        delta[i]=turn+x*(.063*toe+(shoe?-.008*rim:.006*smooth(2210,2295,z)));
        delta[i+1]=dy;
    }
    return delta;
}

export function footingParts(d,painted=false){
    const parts=new Map();
    for(const side of ['L','R'])for(const rear of side==='R'?['','Rear']:['']){
        const shoe=d.ids.indexOf(rear+'Shoe'+side);
        const sock=d.ids.indexOf(rear+'Sock'+side);
        const foot=painted?plantedFoot(d,shoe,sock,side==='L'):null;
        for(const kind of ['Ruffle','Sock','Shoe']){
            const index=d.ids.indexOf(rear+kind+side),uv=d.vertexUvs[index];
            const left=side==='L',columns=kind==='Ruffle'?(left?9:10):8;
            const rows=kind==='Ruffle'?5:kind==='Sock'?24:14;
            if(uv?.length!==columns*rows*2)return null;
            const delta=tailoring(uv,kind,left);
            const out=new Float32Array(uv.length);
            // Rotate offsets with the native ankle (or cuff), not the
            // screen. No change to model buffers, leg tracks or hit tests.
            const basis=kind==='Ruffle'?index:shoe;
            const edge=2*(columns-1);
            parts.set(index,{kind,edge,foot,project(raw){
                const frame=d.vertexPositions[basis];
                const x=frame[edge]-frame[0],y=frame[edge+1]-frame[1];
                const len=Math.hypot(x,y)*unit;
                if(!(len>1))return raw;
                const c=x/len,s=y/len;
                for(let i=0;i<raw.length;i+=2){
                    out[i]=raw[i]+delta[i]*c+delta[i+1]*s;
                    out[i+1]=raw[i+1]+delta[i]*s-delta[i+1]*c;
                }
                return out;
            }});
        }
    }
    return parts;
}

// A soft strip under the scallops; contact patches stay on the floor.
// Submitted immediately before the matching unmasked Cubism drawable,
// so the original shoe/ruffle art covers its own shadow.
function shadows(gl){
    const program=gl.createProgram();
    for(const [type,source] of [[gl.VERTEX_SHADER,`#version 300 es
uniform mat4 mvp;
uniform vec4 anchor;
uniform vec2 effect;
out vec2 q;
void main(){
    vec2 p=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.-1.;
    vec2 axis=anchor.zw;
    vec2 down=normalize(vec2(axis.y,-axis.x));
    q=vec2(p.x,p.y*effect.x);
    gl_Position=mvp*vec4(anchor.xy+axis*q.x+down*q.y/2560.,0.,1.);
}`],[gl.FRAGMENT_SHADER,`#version 300 es
precision highp float;
uniform vec2 effect;
in vec2 q;
out vec4 pixel;
void main(){
    float a;
    vec3 tint;
    if(effect.x>25.){
        float dy=q.y-17.*(1.-abs(q.x));
        a=smoothstep(-22.,1.,dy)*(1.-smoothstep(2.,11.,dy))*(1.-smoothstep(.68,.89,abs(q.x)));
        tint=vec3(.56,.23,.29);
    }else{
        vec2 p=vec2(q.x,q.y/effect.x);
        float r=dot(p,p);
        a=.62*exp(-3.8*r)+.38*exp(-1.8*p.x*p.x-12.*p.y*p.y);
        a*=1.-smoothstep(.65,1.,r);
        tint=vec3(.14,.085,.19);
    }
    a*=effect.y;
    pixel=vec4(tint*a,a);
}`]]){
        const shader=gl.createShader(type);
        gl.shaderSource(shader,source);
        gl.compileShader(shader);
        gl.attachShader(program,shader);
        gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
        console.warn('R12 contact shading unavailable',gl.getProgramInfoLog(program));
        gl.deleteProgram(program);
        return null;
    }
    const mvp=gl.getUniformLocation(program,'mvp');
    const anchor=gl.getUniformLocation(program,'anchor');
    const effect=gl.getUniformLocation(program,'effect');
    return {
        draw(renderer,part,points,opacity,contact){
            const cuff=part.kind==='Ruffle';
            let x,y,dx,dy;
            if(contact){
                ({x,y}=contact);
            }else{
                const start=cuff?0:points.length-2-part.edge,last=start+part.edge;
                x=(points[start]+points[last])/2;
                y=(points[start+1]+points[last+1])/2;
                dx=(points[last]-points[start])/2;
                dy=(points[last+1]-points[start+1])/2;
            }
            let height=34,weight=.24;
            if(!cuff){
                const depth=contact?.depth||0;
                const lift=Math.max(0,1247-depth+y*unit);
                const reach=contact?(depth?50:94):160;
                if(lift>=reach)return;
                const fade=smooth(0,reach,lift);
                y=(depth-1243)/unit;
                dx=((contact?.width||96)+fade*(contact?42:20))/unit;dy=0;
                height=(depth?16:18)+6*fade;
                weight=contact?0.54*(1-fade)**2:0.4*(1-fade);
            }
            if(Math.hypot(dx,dy)<1/unit)return;
            gl.useProgram(program);
            gl.disable(gl.CULL_FACE);
            gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
            gl.uniformMatrix4fv(mvp,false,renderer.getMvpMatrix().getArray());
            gl.uniform4f(anchor,x,y,dx,dy);
            gl.uniform2f(effect,height,weight*opacity);
            gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
            gl.useProgram(null);
        },
        dispose(){gl.deleteProgram(program);}
    };
}

export function attachFooting(avatar,art,wardrobe){
    const {app,model}=avatar,{coreModel:core,renderer}=model.internalModel;
    const gl=app.renderer.gl;
    if(!avatar.releaseCanvas || !gl?.createVertexArray || !renderer?.drawMeshWebGL)return;
    if(art && (art.naturalWidth!==1128||art.naturalHeight!==1394))throw Error('R12 鞋面图尺寸不匹配。');
    const parts=footingParts(core._model.drawables,!!art);
    if(!parts)return;
    const original=core.getDrawableVertices,draw=renderer.drawMeshWebGL;
    let brush,material,enabled=true;
    const lost=()=>{brush=undefined;material=undefined;};
    app.canvas.addEventListener('webglcontextlost',lost);
    core.getDrawableVertices=function(index){
        const raw=original.call(this,index),part=parts.get(index);
        if(enabled && part?.foot && part.kind==='Sock')return part.foot.tuck(raw);
        return (enabled || art) && part?part.project(raw):raw;
    };
    renderer.drawMeshWebGL=function(m,i){
        const part=parts.get(i),layer=wardrobe?.layers.get(i);
        if((enabled || art) && (layer || part && part.kind!=='Sock') && m===core && this.gl===gl &&
            !this.isGeneratingMask() && !this.getClippingContextBufferForDraw()){
            const alpha=this.getModelColorWithOpacity(m.getDrawableOpacity(i)).a;
            if(layer){
                if(layer.overlay)draw.call(this,m,i);
                if(!layer.mesh)return;
                material??=footwearMaterial(gl,art,wardrobe.images);
                if(layer.underlay)for(const mesh of layer.underlay)material.draw(this,mesh.pose(m),alpha);
                return material.draw(this,layer.mesh.pose(m),alpha);
            }
            if(brush===undefined)brush=shadows(gl);
            if(enabled && part.foot && part.kind==='Shoe'){
                material??=footwearMaterial(gl,art,wardrobe?.images);
                const foot=(wardrobe?.shoe(i)??part.foot).pose();
                for(const contact of foot.contacts)brush?.draw(this,part,null,alpha,contact);
                return material.draw(this,foot,alpha);
            }
            brush?.draw(this,part,m.getDrawableVertices(i),alpha);
        }
        return draw.call(this,m,i);
    };
    return {
        enable(value){enabled=value;},
        shoeAt(index){
            const part=enabled && parts.get(index);
            return part?.kind==='Shoe' ? part.foot : undefined;
        },
        dispose(){
            renderer.drawMeshWebGL=draw;
            core.getDrawableVertices=original;
            app.canvas.removeEventListener('webglcontextlost',lost);
            brush?.dispose();
            material?.dispose();
        }
    };
}
