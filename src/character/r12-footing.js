import {plantedFoot,footwearMaterial} from './r12-planted-foot.js';
import {r12FlushMeshes} from './r12-mesh-cache.js';

// Render-space tailoring for the R12 calf/ruffle, stocking and pump.
// All lengths are native design pixels. The two stacks of the right
// leg share the same UVs but are drawn on opposite sides of the skirt.
const unit=2560;
const smooth=(lo,hi,t)=>{
    const k=Math.max(0,Math.min(1,(t-lo)/(hi-lo)));
    return k*k*(3-2*k);
};
// The atlas cuts the top of the trim in a V, about 19px deep.
// Fit a shallow ellipse to the calf, leaving the lower seam untouched.
const rimDepth=11.5, rimWidth=.86, cutDepth=19.5;

function tailoring(uv,kind,left){
    const delta=new Float32Array(uv.length);
    const side=left?-1:1;
    for(let i=0;i<uv.length;i+=2){
        const u=(uv[i]-uv[0])*2048,v=(uv[1]-uv[i+1])*4096;
        if(kind==='Ruffle'){
            // Same shallow overlap on both grids; shape the rim per pixel.
            delta[i+1]=-5*(1-smooth(21,87,v));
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

export function footingParts(d,painted=false,travel){
    const parts=new Map();
    for(const side of ['L','R'])for(const rear of side==='R'?['','Rear']:['']){
        const shoe=d.ids.indexOf(rear+'Shoe'+side);
        const sock=d.ids.indexOf(rear+'Sock'+side);
        const foot=painted?plantedFoot(d,shoe,sock,side==='L'):null;
        if(foot && travel){
            foot.travel=()=>travel(side);
            for(const name of ['Thigh','Calf']){
                const index=d.ids.indexOf(rear+name+side);
                if(index<0)continue;
                const out=new Float32Array(d.vertexPositions[index].length);
                parts.set(index,{kind:'Leg',project:raw=>foot.stride(raw,out)});
            }
        }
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
                return kind==='Ruffle' && foot ? foot.stride(out,out) : out;
            }});
        }
    }
    return parts;
}

// Shade the contact and trim together in the moving cuff's own UVs.
// Shoe patches stay on the floor, independent of the stocking.
function shadows(gl){
    const program=gl.createProgram();
    for(const [type,source] of [[gl.VERTEX_SHADER,`#version 300 es
uniform mat4 mvp;
uniform vec4 anchor;
uniform vec2 effect;
uniform int columns;
uniform vec2 mesh[50];
out vec2 q;
void main(){
    if(columns>0){
        // The two 5-row R12 grids use the same triangle winding. Extend
        // the top row into the skin so the soft shadow isn't cut off.
        int k=gl_VertexID%6,cell=gl_VertexID/6;
        int col=cell%(columns-1)+(k==1 || k>=4 ? 1:0);
        int row=cell/(columns-1)+(k==0 || k==3 || k==4 ? 1:0);
        int j=row*columns+col;
        vec2 p=mesh[j];
        q=vec2(float(col)/float(columns-1),float(row)/4.);
        if(row==0){
            p+=.65*(p-mesh[j+columns]);
            q.y-=.65/4.;
        }
        gl_Position=mvp*vec4(p,0.,1.);
        return;
    }
    vec2 p=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.-1.;
    vec2 axis=anchor.zw;
    vec2 down=normalize(vec2(axis.y,-axis.x));
    q=vec2(p.x,p.y*effect.x);
    gl_Position=mvp*vec4(anchor.xy+axis*q.x+down*q.y/2560.,0.,1.);
}`],[gl.FRAGMENT_SHADER,`#version 300 es
precision highp float;
precision highp int;
uniform int columns;
uniform sampler2D atlas;
uniform vec4 color;
uniform vec4 anchor;
uniform vec2 effect;
in vec2 q;
out vec4 pixel;
void main(){
    if(columns>0){
        float x=abs(2.*q.x-1.)/${rimWidth};
        float cut=${cutDepth}*max(0.,1.-x);
        float rim=${rimDepth}*max(0.,1.-x*x);
        float dy=87.*q.y-rim;
        float inside=1.-smoothstep(.86,1.,x);
        float edge=clamp(fwidth(dy)*.65,1.3,3.);
        // The atlas includes a hard, skin-coloured pixel fringe. Sample
        // just inside that fringe, retaining the painted folds below it.
        float offset=(cut-rim)*(1.-smoothstep(0.,58.,dy))
                    +4.6*inside*(1.-smoothstep(-3.,9.,dy));
        vec2 uv=anchor.xy+anchor.zw*vec2(q.x,max(0.,q.y+offset/87.));
        vec4 cloth=texture(atlas,uv);
        float warm=smoothstep(.025,.11,cloth.r-cloth.b)*inside*(1.-smoothstep(0.,8.,dy));
        cloth.rgb=mix(cloth.rgb,vec3(1.,.92,.98)*(.52*cloth.r+.48*cloth.b),warm);
        cloth*=mix(1.,smoothstep(-edge,edge,dy),inside)*smoothstep(-1.,0.,87.*q.y);
        float shade=(.16*smoothstep(-6.,1.,dy)+.085*smoothstep(-16.,0.,dy))*inside;
        shade*=(1.-smoothstep(1.,5.,dy))*(1.-cloth.a);
        pixel=(cloth+vec4(vec3(.48,.29,.35)*shade,shade))*color;
        return;
    }
    vec2 p=vec2(q.x,q.y/effect.x);
    float r=dot(p,p);
    float a=.62*exp(-3.8*r)+.38*exp(-1.8*p.x*p.x-12.*p.y*p.y);
    a*=(1.-smoothstep(.65,1.,r))*effect.y;
    pixel=vec4(vec3(.14,.085,.19)*a,a);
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
    const columns=gl.getUniformLocation(program,'columns');
    const mesh=gl.getUniformLocation(program,'mesh[0]');
    const color=gl.getUniformLocation(program,'color');
    const atlas=gl.getUniformLocation(program,'atlas');
    return {
        cuff(renderer,m,i,part){
            const texture=renderer.getBindedTextures?.()?.getValue(m.getDrawableTextureIndex(i));
            if(!texture || m.getDrawableBlendMode(i) || !renderer.isPremultipliedAlpha())return false;
            const uv=m.getDrawableVertexUvs(i),cols=part.edge/2+1;
            const tint=renderer.getModelColorWithOpacity(m.getDrawableOpacity(i));
            gl.useProgram(program);
            gl.disable(gl.CULL_FACE);
            gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D,texture);
            gl.uniform1i(atlas,0);
            gl.uniform1i(columns,cols);
            gl.uniform2fv(mesh,m.getDrawableVertices(i));
            gl.uniform4f(color,tint.r,tint.g,tint.b,tint.a);
            gl.uniform4f(anchor,uv[0],1-uv[1],uv.at(-2)-uv[0],uv[1]-uv.at(-1));
            gl.uniformMatrix4fv(mvp,false,renderer.getMvpMatrix().getArray());
            gl.drawArrays(gl.TRIANGLES,0,(cols-1)*4*6);
            gl.useProgram(null);
            return true;
        },
        draw(renderer,part,points,opacity,contact){
            let x,y;
            if(contact){
                ({x,y}=contact);
            }else{
                const start=points.length-2-part.edge,last=start+part.edge;
                x=(points[start]+points[last])/2;
                y=(points[start+1]+points[last+1])/2;
            }
            const depth=contact?.depth||0;
            const lift=Math.max(0,1247-depth+y*unit);
            const reach=contact?(depth?50:94):160;
            if(lift>=reach)return;
            const fade=smooth(0,reach,lift);
            const width=((contact?.width||96)+fade*(contact?42:20))/unit;
            const height=(depth?16:18)+6*fade;
            const weight=contact?0.54*(1-fade)**2:0.4*(1-fade);
            gl.useProgram(program);
            gl.disable(gl.CULL_FACE);
            gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
            gl.uniformMatrix4fv(mvp,false,renderer.getMvpMatrix().getArray());
            gl.uniform1i(columns,0);
            gl.uniform4f(anchor,x,(depth-1243)/unit,width,0);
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
    const parts=footingParts(core._model.drawables,!!art,side=>avatar.performanceRig?.pose?.['ParamTouchTravel'+side]??0);
    if(!parts)return;
    const original=core.getDrawableVertices,draw=renderer.drawMeshWebGL;
    let brush,material,enabled=true;
    const lost=()=>{brush=undefined;material=undefined;};
    app.canvas.addEventListener('webglcontextlost',lost);
    core.getDrawableVertices=function(index){
        const raw=original.call(this,index),part=parts.get(index);
        if(enabled && part?.foot && part.kind==='Sock')return part.foot.tuck(raw);
        if(part?.kind==='Leg' && !enabled)return raw;
        return (enabled || art) && part?part.project(raw):raw;
    };
    renderer.drawMeshWebGL=function(m,i){
        const part=parts.get(i),layer=wardrobe?.layers.get(i);
        if((enabled || art) && (layer || part?.kind==='Shoe' || part?.kind==='Ruffle') && m===core && this.gl===gl &&
            !this.isGeneratingMask() && !this.getClippingContextBufferForDraw()){
            this[r12FlushMeshes]?.();
            const alpha=this.getModelColorWithOpacity(m.getDrawableOpacity(i)).a;
            if(layer){
                if(layer.overlay){
                    draw.call(this,m,i);
                    this[r12FlushMeshes]?.();
                }
                if(!layer.mesh)return;
                material??=footwearMaterial(gl,art,wardrobe.images);
                if(layer.underlay)for(const mesh of layer.underlay)material.draw(this,mesh.pose(m),alpha);
                return material.draw(this,layer.mesh.pose(m),alpha);
            }
            if(brush===undefined)brush=shadows(gl);
            if(part.kind==='Ruffle'){
                if(brush?.cuff(this,m,i,part))return;
                return draw.call(this,m,i);
            }
            if(enabled && part.foot && part.kind==='Shoe'){
                material??=footwearMaterial(gl,art,wardrobe?.images);
                const foot=(wardrobe?.shoe?.(i)??part.foot).pose();
                for(const contact of foot.contacts)brush?.draw(this,part,null,alpha,contact);
                return material.draw(this,foot,alpha);
            }
            brush?.draw(this,part,m.getDrawableVertices(i),alpha);
        }
        return draw.call(this,m,i);
    };
    return {
        enable(value){enabled=value;},
        overlayAt(index){
            const layer=wardrobe?.layers.get(index);
            if(layer?.overlay && layer.hitPart) return layer;
        },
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
