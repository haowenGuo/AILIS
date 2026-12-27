import {motion,tessellate} from './hand-mesh.js';
import {r12FlushMeshes} from '../r12-mesh-cache.js';
import {paintFace} from './face-score.js';
import {attachFaceMeshes} from './face-mesh.js';
import {skinToneGLSL} from '../r12-skin-tone.js';
import {contactMorph} from './contact-morph.js';

const vertex=`#version 300 es
layout(location=0) in vec2 xy;
layout(location=1) in vec4 uv;
layout(location=2) in vec4 style;
layout(location=3) in vec2 originalUV;
out vec2 homeUV;
uniform vec4 upper;
uniform vec3 fore;
out vec3 joint;
uniform mat4 mvp;
uniform bool shadow;
out vec4 sampleUV;
out vec4 mixInk;
void main(){
 sampleUV=uv;
 homeUV=originalUV;
 vec2 delta=xy-upper.xy;
 joint=vec3(dot(delta,upper.zw),dot(delta,vec2(-upper.w,upper.z)),dot(delta,fore.xy));
 mixInk=style;
 vec2 bias=shadow?vec2(1.,11.):vec2(0.);
 gl_Position=mvp*vec4((xy+bias-vec2(768.,1280.))/vec2(2560.,-2560.),0.,1.);
}`;
const fragment=`#version 300 es
precision highp float;
uniform sampler2D sheet;
uniform sampler2D home;
uniform float handoff;
uniform vec4 upper;
uniform vec3 fore;
in vec3 joint;
in vec2 homeUV;
uniform float opacity;
uniform float warmth;
uniform bool matchArm;
uniform bool contact;
in vec4 sampleUV;
in vec4 mixInk;
uniform bool shadow;
out vec4 pixel;
${skinToneGLSL}
vec3 pigment(vec2 uv) {
 if(uv.x<0.){
    vec4 p=texture(home,vec2(-uv.x,uv.y));
    vec3 c=p.rgb/max(.001,p.a);
    return mix(vec3(.97,.87,.86),c,smoothstep(.06,.52,p.a));
 }
 // During a roll, an ear of the in-between mesh can span the negative
 // space between two drawn fingers. Exclude the sheet's cool backdrop
 // and fabric from the interior skin samples.
 vec3 c=texture(sheet,uv).rgb;
 float rose=smoothstep(.028,.080,c.r-c.b)*smoothstep(.61,.78,c.r);
 return mix(vec3(.96,.827,.822),c,rose);
}
vec3 contactSkin(vec2 uv,float painted){
 vec4 tex=texture(sheet,uv);
 vec3 c=tex.rgb/max(.001,tex.a);
 if(painted>.5)c=matchArmInk(c,vec3(246.,214.,209.));
 return mix(vec3(246.,217.,207.)/255.,c,smoothstep(.03,.5,tex.a));
}
void main(){
 if(contact){
    vec3 a=contactSkin(sampleUV.xy,mixInk.y);
    vec3 b=contactSkin(sampleUV.zw,mixInk.w);
    float alpha=opacity*mixInk.z;
    pixel=vec4(mix(a,b,mixInk.x)*alpha,alpha);
    return;
 }
 if(warmth>0.){
    vec2 p=sampleUV.xy;
    float flush=pow(max(0.,1.-dot(p,p)),2.);
    float a=opacity*warmth*flush*.215;
    pixel=vec4(vec3(.994,.425,.497)*a,a);
    return;
 }
 // At full extension the elbow is one continuous surface. Feather only
 // the part of the cap backed by the upper arm. Keep the outside solid,
 // and bring the crease back gradually as the forearm folds across it.
 float cover=1.;
 float tip=0.;
 float edge=mixInk.w;
 float rest=smoothstep(.50,1.,handoff);
 if(dot(upper.zw,upper.zw)>.5){
    float turn=dot(upper.zw,fore.xy);
    float side=joint.y*dot(vec2(-upper.w,upper.z),fore.xy);
    // Reveal a short crease from the inside of the bend. The outer
    // elbow stays lit and continuous until the two limbs actually fold.
    float folded=smoothstep(.12,.86,turn+.60*smoothstep(1.,35.,side));
    // The upper edge is wider than the inside of the bend. Stop the
    // colour feather before its outline, but shade the line only once.
    float outside=smoothstep(0.,19.,-side);
    float width=mix(31.,fore.z,outside);
    float inside=1.-smoothstep(width-11.,width-2.,abs(joint.y));
    float overlap=smoothstep(-14.,17.,joint.x)*(1.-smoothstep(42.,68.,joint.x));
    float join=inside*overlap*(1.-smoothstep(3.,35.,joint.z));
    cover=1.-join*(1.-folded);
    float rim=(1.-smoothstep(width-6.,width+5.,abs(joint.y)))*smoothstep(-12.,10.,joint.x);
    cover*=1.-rim*(1.-folded)*mixInk.y;
    tip=1.-smoothstep(24.,65.,joint.z);
    edge*=1.-.78*tip*smoothstep(-15.,17.,joint.x)*(1.-folded);
    if(shadow)cover*=1.-tip*(1.-folded);
 }
 if(shadow){pixel=vec4(0.,0.,0.,.065*mixInk.z*(1.-handoff)*cover);return;}
 vec3 a=pigment(sampleUV.xy);
 vec3 b=pigment(sampleUV.zw);
 vec3 skin=mix(a,b,mixInk.x);
 // A tilted triangle can include a crease from the hidden side of a
 // finger. Restrict interior contrast to the soft flesh midtones while
 // the palm changes orientation, not at either authored endpoint.
 float turning=4.*mixInk.x*(1.-mixInk.x);
 skin=mix(skin,clamp(skin,vec3(.895,.735,.71),vec3(1.,.92,.91)),turning);
 if(matchArm){
    skin=matchArmInk(skin,vec3(248.,224.,224.));
    // The original forearms have a lit outside rim and a soft inside
    // shadow. The section sign mirrors along with each moving arm.
    skin+=edge*vec3(.017,.033,.034);
    skin-=vec3(.024,.033,.03)*edge*edge;
 }else{
    skin-=vec3(.046,.075,.068)*edge*edge*(.74+.26*edge);
 }
 if(handoff>0. && mixInk.y<.5){
    vec4 src=texture(home,homeUV);
    vec3 nativeColor=src.rgb/max(.001,src.a);
    vec3 ordinary=mix(skin,nativeColor,handoff*smoothstep(.48,.94,src.a));
    // Crossfade the premultiplied tip only. A straight RGB blend leaves
    // an extra, dark outline where the native drawing is transparent.
    vec3 joined=mix(skin*cover,src.rgb,rest);
    vec3 paint=mix(ordinary*cover,joined,tip);
    cover=mix(cover,src.a,rest*tip);
    skin=paint/max(.001,cover);
 }
 vec3 color=mix(skin,vec3(.61,.36,.36),mixInk.y);
 float alpha=mixInk.z*opacity*cover;
 pixel=vec4(color*alpha,alpha);
}`;
function material(gl,source) {
    const program=gl.createProgram();
    for(const [type,body] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
        const sh=gl.createShader(type);
        gl.shaderSource(sh,body);
        gl.compileShader(sh);
        gl.attachShader(program,sh);
        gl.deleteShader(sh);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
        const log=gl.getProgramInfoLog(program);
        gl.deleteProgram(program);
        throw Error(log);
    }
    const mvp=gl.getUniformLocation(program,'mvp'),opacity=gl.getUniformLocation(program,'opacity');
    const buffer=gl.createBuffer(),vao=gl.createVertexArray(),atlas=gl.createTexture();
    const shadow=gl.getUniformLocation(program,'shadow');
    const warmth=gl.getUniformLocation(program,'warmth');
    const matchArm=gl.getUniformLocation(program,'matchArm');
    const contact=gl.getUniformLocation(program,'contact');
    const home=gl.getUniformLocation(program,'home'),handoff=gl.getUniformLocation(program,'handoff');
    const upper=gl.getUniformLocation(program,'upper'),fore=gl.getUniformLocation(program,'fore');
    const vertexData=new Float32Array(4096*12);
    const previous=gl.getParameter(gl.VERTEX_ARRAY_BINDING),bound=gl.getParameter(gl.ARRAY_BUFFER_BINDING);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,vertexData.byteLength,gl.DYNAMIC_DRAW);
    for(const [i,n,offset] of [[0,2,0],[1,4,8],[2,4,24],[3,2,40]]){
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i,n,gl.FLOAT,false,48,offset);
    }
    gl.bindVertexArray(previous);
    gl.bindBuffer(gl.ARRAY_BUFFER,bound);
    const tex=gl.getParameter(gl.TEXTURE_BINDING_2D),flip=gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
    gl.bindTexture(gl.TEXTURE_2D,atlas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,flip);
    gl.bindTexture(gl.TEXTURE_2D,tex);

    return {
        draw(renderer,alpha,points,flush=0,illustrated=false,entry,texture,contactAtlas,pose){
            let j=0;
            for(const p of points){
                vertexData[j++]=p.x;vertexData[j++]=p.y;
                vertexData[j++]=p.u;vertexData[j++]=p.v;vertexData[j++]=p.s;
                vertexData[j++]=p.t;vertexData[j++]=p.k;vertexData[j++]=p.line;vertexData[j++]=p.alpha;
                vertexData[j++]=p.edge??0;
                vertexData[j++]=p.homeU??0;vertexData[j++]=p.homeV??0;
            }
            const prev=gl.getParameter(gl.VERTEX_ARRAY_BINDING);
            gl.bindVertexArray(vao);
            gl.useProgram(program);
            gl.disable(gl.CULL_FACE);
            let previousHome;
            if(texture){
                gl.activeTexture(gl.TEXTURE1);
                previousHome=gl.getParameter(gl.TEXTURE_BINDING_2D);
                gl.bindTexture(gl.TEXTURE_2D,texture);
            }
            gl.uniform1i(home,texture?1:0);
            gl.uniform1f(handoff,texture && entry?entry.weight:0);
            if(pose?.upperAxis){
                const [x,y]=pose.elbow,dx=pose.x-x,dy=pose.y-y;
                const length=Math.hypot(dx,dy)||1;
                gl.uniform4f(upper,x,y,pose.upperAxis[0],pose.upperAxis[1]);
                gl.uniform3f(fore,dx/length,dy/length,pose.outerWidth);
            }else{
                gl.uniform4f(upper,0,0,0,0);
                gl.uniform3f(fore,0,0,0);
            }
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D,contactAtlas||atlas);
            gl.uniform1i(contact,contactAtlas?1:0);
            gl.uniformMatrix4fv(mvp,false,renderer.getMvpMatrix().getArray());
            gl.uniform1f(opacity,alpha);
            gl.uniform1f(warmth,flush);
            gl.uniform1i(matchArm,illustrated?1:0);
            gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
            gl.bufferSubData(gl.ARRAY_BUFFER,0,vertexData,0,j);
            // Contact shade affects the existing costume only, never the transparent desktop.
            if(!flush && !contactAtlas){
                gl.uniform1i(shadow,1);
                gl.blendFuncSeparate(gl.ZERO,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE);
                gl.drawArrays(gl.TRIANGLES,0,points.length);
            }
            gl.uniform1i(shadow,0);
            gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
            gl.drawArrays(gl.TRIANGLES,0,points.length);
            if(texture){
                gl.activeTexture(gl.TEXTURE1);
                gl.bindTexture(gl.TEXTURE_2D,previousHome);
                gl.activeTexture(gl.TEXTURE0);
            }
            gl.bindVertexArray(prev);
            gl.useProgram(null);
        },
        close(){
            gl.deleteTexture(atlas);gl.deleteBuffer(buffer);gl.deleteProgram(program);gl.deleteVertexArray(vao);
        }
    };
}

// Two softly coloured patches in the face plane, below the lashes, nose
// and fringe in draw order. Use the moving nose corners, not canvas pixels.
function cheeks(nose){
    const cx=768+(nose[0]+nose[70])*1280,cy=1280-(nose[1]+nose[71])*1280;
    const dx=nose[10]-nose[0],dy=nose[1]-nose[11],len=Math.hypot(dx,dy)||1;
    const points=[];
    for(const side of [-1,1]){
        for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]){
            const x=62*side+u*56,y=3+v*32;
            points.push({x:cx+(dx*x-dy*y)/len,y:cy+(dy*x+dx*y)/len,
                u,v,s:0,t:0,k:0,line:0,alpha:1});
        }
    }
    return points;
}

export async function attachWaveHeart(avatar,url){
    const {app,model,performanceRig:rig}=avatar;
    const {renderer,coreModel:core}=model.internalModel,gl=app.renderer.gl;
    const d=core._model.drawables,ids=Object.fromEntries(d.ids.map((id,i)=>[id,i]));
    if(!rig.joined||!gl?.createVertexArray||!renderer?.drawMeshWebGL||d.vertexPositions[ids.Bow]?.length!==96)
        throw Error('挥手比心需要 R12 连腕模型和 WebGL 2');
    const img=new Image();
    // Packaged desktops load the atlas via ailis-resource:, not file:.
    // Decode it in CORS mode so WebGL is allowed to upload the pixels.
    img.crossOrigin='anonymous';
    img.src=url;
    await img.decode();
    if(avatar.disposed)return;
    if(img.naturalWidth!==1536||img.naturalHeight!==1024)throw Error('手型图集尺寸不匹配');
    let brush;
    const original=renderer.drawMeshWebGL;
    const lost=()=>{brush=undefined};

    const target=new Map();
    for(const side of ['L','R']){
        for(let n=1;n<=16;n++)target.set(ids['Ink'+n+side],side);
        target.set(ids['TouchHeart'+side],side);
        target.set(ids['RaisedFore'+side],'skip');
    }
    const parts=new WeakMap();
    // Reuse the triangles drawn this frame, never sample the GPU on a click.
    const hands=new Map();
    // A forced redraw can follow cancellation without a new Cubism update.
    // Use the same score and phase as the last model/mesh evaluation.
    const arm={directed:null,t:0};
    const painted={L:null,R:null};
    let face=null,active=null;
    const detachFace=attachFaceMeshes(core,()=>face);
    app.canvas.addEventListener('webglcontextlost',lost);
    const control={
        register(score,beat,take){
            if(score)parts.set(score,{beat,take});
        },
        // Selections are scoped to the actual score, never to an ambient
        // flag. A new cue or interruption cannot inherit the painted pose.
        cue(previous,previousTime,score,take,span){
            if(!take || !score?.acting)return;
            const {R,L,pair}=score.acting;
            if(R==='招手' && !L && !pair && score.linked){
                // Very short or long audio hits the composer's speed limits.
                // Keep ordinary directed hands if the cut would fall outside the raised palm.
                if(canJoinWave(score,span))control.register(score,0,take);
            }else if(pair==='比心' && parts.get(previous)?.beat===0 && parts.get(previous).take===take){
                // Check actual time too: the second synthesis may arrive after release.
                if(canJoinWave(previous,previousTime))control.register(score,1,take);
            }
        },
        hands,
        frame(){
            hands.clear();
            // The outgoing arm's curves and painted palm share one clock.
            // The new utterance still owns the face and the audio mouth.
            const incoming=rig.directed?.illustrated ?? parts.get(rig.directed);
            const current=rig.outgoing??rig;
            arm.directed=current.directed;
            arm.t=current.t;
            for (const side of ['L','R']) {
                const layer=rig.gesture?.arms[side];
                painted[side]=layer && {directed:layer.directed,t:layer.t,wrist:layer.wrist};
            }
            active=(painted.L ?? painted.R)?.directed.illustrated ?? rig.outgoing?.directed.illustrated ?? incoming;
            face=incoming?.expression ? incoming.expression(rig,avatar) :
                incoming && paintFace(avatar,incoming.take,incoming.beat);
        },
        get current(){return active;},
        close(){
            detachFace();
            renderer.drawMeshWebGL=original;
            app.canvas.removeEventListener('webglcontextlost',lost);
            brush?.close();
        }
    };
    renderer.drawMeshWebGL=function(m,i){
        if(!active || m!==core || this.gl!==gl)return original.call(this,m,i);
        // Allocate only on first use. If the context cannot compile this
        // shader, continue drawing the original Cubism meshes.
        if(brush===undefined){
            this[r12FlushMeshes]?.();
            try{brush=material(gl,img);}
            catch(error){brush=null;console.warn('R12 wave/heart shader unavailable',error);}
        }
        if(!brush)return original.call(this,m,i);
        if(face?.warmth>0 && i===ids.Face && d.vertexPositions[ids.Nose]?.length===72 &&
            d.opacities[i]>.99 && !this.isGeneratingMask() && !this.getClippingContextBufferForDraw()){
            original.call(this,m,i);
            this[r12FlushMeshes]?.();
            brush.draw(this,this.getModelColorWithOpacity(1).a,cheeks(d.vertexPositions[ids.Nose]),face.warmth*face.weight);
            return;
        }
        const part=target.get(i);
        if(active.expression && !active.wrists){
            const windows=active.windows?.[part];
            if(windows && d.opacities[i]>.99 && !this.isGeneratingMask() &&
                !this.getClippingContextBufferForDraw()){
                const frame=arm.t*60;
                const swap=windows.find(w=>w.start<=frame && frame<w.end);
                const texture=swap && this.getBindedTextures?.().getValue(m.getDrawableTextureIndex(i));
                if(texture){
                    const {tri,palm}=contactMorph(m,ids,part,swap,frame);
                    hands.set(i,tri);
                    this[r12FlushMeshes]?.();
                    brush.draw(this,this.getModelColorWithOpacity(1).a,tri,0,false,null,null,texture);
                    avatar.outfit?.cuff?.(part,[(palm[0].x+palm.at(-1).x)/2,(palm[0].y+palm.at(-1).y)/2]);
                    return;
                }
            }
            return original.call(this,m,i);
        }
        if(part && d.opacities[i]>.99 &&
            !this.isGeneratingMask() && !this.getClippingContextBufferForDraw()){
            // Arms can finish independently after an interruption. Once a
            // side has no score, leave both its forearm and palm to Cubism.
            const side=part==='skip'?d.ids[i].at(-1):part;
            const source=painted[side] ?? arm;
            if(!source.directed)return original.call(this,m,i);
            if(part==='skip'){
                if(d.opacities[ids['TouchHeart'+side]]>.99){
                    hands.set(i,null);
                    return;
                }
            }else{
                const data=motion(source,d,ids,part==='L');
                const base=part==='L'?ids.ApproachFingers:ids.RaisedHandR;
                const texture=(data.entry || source.directed.illustrated?.nativePalms) && this.getBindedTextures?.().getValue(m.getDrawableTextureIndex(base));
                const tri=tessellate(data);
                hands.set(i,tri);
                this[r12FlushMeshes]?.();
                brush.draw(this,this.getModelColorWithOpacity(1).a,tri,0,!!source.directed.illustrated,data.entry,texture,null,data);
                avatar.outfit?.cuff?.(part,[data.x,data.y],data.elbow);
                return;
            }
        }
        return original.call(this,m,i);
    };
    return control;
}

export function canJoinWave(score,seconds){
    const phase=seconds/score.seconds;
    return phase>=.445 && phase<=.735;
}
