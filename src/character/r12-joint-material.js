import {skinToneGLSL} from './r12-skin-tone.js';
import {r12FlushMeshes} from './r12-mesh-cache.js';

// Only the unmasked, unlit skin overlays of the joined R12 speech rig.
// Feather the edge over the *moving* parent limb, not along an atlas row:
// the opposite side of a bent elbow must keep its original silhouette.
const vertex = `#version 300 es
layout(location=0) in vec2 pos;
layout(location=1) in vec2 tex;
uniform mat4 mvp;
uniform vec2 pin;
uniform vec2 axis;
uniform vec2 fore;
out vec2 uv;
out vec2 joint;
out float along;
void main(){
    vec2 d=(pos-pin)*2560.;
    joint=vec2(dot(d,axis),dot(d,vec2(-axis.y,axis.x)));
    along=dot(d,fore);
    uv=vec2(tex.x,1.-tex.y);
    gl_Position=mvp*vec4(pos,0.,1.);
}`;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D atlas;
uniform vec4 tint;
uniform float radius;
uniform bool matchArm;
uniform bool folded;
in vec2 uv;
in vec2 joint;
in float along;
out vec4 pixel;
${skinToneGLSL}
void main(){
    vec2 p=joint/radius;
    // Only inside the solid part of the upper arm / forearm. Beyond the
    // overlap there is no change in size, transparency or fingertip color.
    float inside=1.-smoothstep(.70,1.02,abs(p.y));
    float fade=smoothstep(-.24,.72,p.x)*(1.-smoothstep(2.35,2.95,p.x));
    // A folded forearm lies over the sleeve. Never open its middle to
    // reveal whatever happens to be underneath the proximal arm.
    float cap=1.-smoothstep(1.,18.,along);
    vec4 paint=texture(atlas,uv);
    if(matchArm && paint.a>0.){
        paint.rgb=matchArmInk(paint.rgb/paint.a,vec3(246.,214.,209.))*paint.a;
    }
    pixel=paint*tint*(folded?1.:1.-inside*fade*cap);
}`;

// Sample two points in the parent's deformed grid. Avoid GPU readbacks and
// leave Cubism's vertex arrays untouched, including during a cue handoff.
function probe(cols,rows,u,v){
    const x=u*cols,y=v*rows,i=Math.floor(x),j=Math.floor(y);
    const a=x-i,b=y-j,stride=(cols+1)*2,k=i*2+j*stride;
    return (p,dim)=>{
        const l=k+dim,h=l+stride;
        return (p[l]*(1-a)+p[l+2]*a)*(1-b)+(p[h]*(1-a)+p[h+2]*a)*b;
    };
}

function skinMaterial(gl){
    const program=gl.createProgram();
    for(const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
        const shader=gl.createShader(kind);
        gl.shaderSource(shader,source);
        gl.compileShader(shader);
        gl.attachShader(program,shader);
        gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
        gl.deleteProgram(program);
        return null;
    }
    const loc=name=>gl.getUniformLocation(program,name);
    const mvp=loc('mvp'),tint=loc('tint'),pin=loc('pin'),axis=loc('axis'),radius=loc('radius');
    const fore=loc('fore');
    const matchArm=loc('matchArm'),folded=loc('folded');
    const xy=gl.createBuffer(),uv=gl.createBuffer(),indices=gl.createBuffer();
    function stream(i,buf,data){
        gl.bindBuffer(gl.ARRAY_BUFFER,buf);
        gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i,2,gl.FLOAT,false,0,0);
    }
    return {
        draw(renderer,model,i,part,texture,match){
            const base=model.getDrawableVertices(part.parent);
            const x=part.pin(base,0),y=part.pin(base,1);
            const dx=part.inside(base,0)-x,dy=part.inside(base,1)-y;
            const length=Math.hypot(dx,dy);
            if(!(length>.004))return false;
            const points=model.getDrawableVertices(i);
            // Row 21, middle of the 14 x 32 ink lattice, is halfway
            // between wrist and elbow. Skip blending at a closed elbow.
            const mid=2*(21*15+7);
            const ux=part.elbow?points[mid]-x:0,uy=part.elbow?points[mid+1]-y:0;
            const reach=Math.hypot(ux,uy)||1;
            const closed=dx*ux+dy*uy>.48*length*reach;
            if(closed && !match)return false;
            const color=renderer.getModelColorWithOpacity(model.getDrawableOpacity(i));
            gl.useProgram(program);
            gl.disable(gl.CULL_FACE);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D,texture);
            gl.uniformMatrix4fv(mvp,false,renderer.getMvpMatrix().getArray());
            gl.uniform4f(tint,color.r,color.g,color.b,color.a);
            gl.uniform2f(pin,x,y);
            gl.uniform2f(axis,dx/length,dy/length);
            gl.uniform2f(fore,ux/reach,uy/reach);
            gl.uniform1f(radius,part.width);
            gl.uniform1i(matchArm,match?1:0);
            gl.uniform1i(folded,closed?1:0);
            stream(0,xy,points);
            stream(1,uv,model.getDrawableVertexUvs(i));
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices);
            const triangles=model.getDrawableVertexIndices(i);
            gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,triangles,gl.DYNAMIC_DRAW);
            gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
            gl.drawElements(gl.TRIANGLES,triangles.length,gl.UNSIGNED_SHORT,0);
            gl.useProgram(null);
            return true;
        },
        dispose(){
            for(const buf of [xy,uv,indices])gl.deleteBuffer(buf);
            gl.deleteProgram(program);
        }
    };
}

// Use only on the exclusive, WebGL2 R12 canvas. Other models, effects,
// masks, idle, clicks and older WebGL contexts stay on the SDK's path.
export function attachJointMaterial(app,model,rig){
    const renderer=model.internalModel.renderer, gl=app.renderer.gl;
    const core=model.internalModel.coreModel, d=core._model.drawables;
    if(!rig.joined || !gl?.createVertexArray || !renderer?.drawMeshWebGL ||
        !renderer.getBindedTextures || !renderer.getClippingContextBufferForDraw)return;
    const parts=new Map();
    for(const side of ['L','R']){
        const left=side==='L';
        const upper=d.ids.indexOf('Upper'+side),fore=d.ids.indexOf('RaisedFore'+side);
        if(d.vertexUvs[upper]?.length!==644 || d.vertexUvs[fore]?.length!==(left?720:640))return;
        const elbow={parent:upper,width:36,elbow:true,
            pin:left?probe(13,22,51/192,270/318):probe(13,22,130/183,279/327),
            inside:left?probe(13,22,85/192,180/318):probe(13,22,97/183,189/327)};
        const wrist={parent:fore,width:22,
            pin:left?probe(17,19,52/247,246/282):probe(15,19,168/219,243/277),
            inside:left?probe(17,19,98/247,184/282):probe(15,19,126/219,177/277)};
        for(let n=1;n<=16;n++)parts.set(d.ids.indexOf('Ink'+n+side),elbow);
        parts.set(d.ids.indexOf('TouchHeart'+side),wrist);
    }
    const original=renderer.drawMeshWebGL;
    let material;
    const lost=()=>{material=undefined;};
    app.canvas.addEventListener('webglcontextlost',lost);
    renderer.drawMeshWebGL=function(m,i){
        const part=parts.get(i);
        if(part && (rig.gesture||rig.directed?.wrists||rig.cheekExit?.wrists) && m===core && this.gl===gl &&
            d.opacities[i]>.99 && d.opacities[part.parent]>.99 && !this.isGeneratingMask() &&
            !this.getClippingContextBufferForDraw() && !m.getDrawableBlendMode(i) && this.isPremultipliedAlpha()){
            this[r12FlushMeshes]?.();
            if(material===undefined)material=skinMaterial(gl);
            const texture=this.getBindedTextures().getValue(m.getDrawableTextureIndex(i));
            if(texture && material?.draw(this,m,i,part,texture,!!(rig.gesture || (rig.outgoing??rig).directed?.illustrated) && part.elbow))return;
        }
        return original.call(this,m,i);
    };
    return ()=>{
        renderer.drawMeshWebGL=original;
        app.canvas.removeEventListener('webglcontextlost',lost);
        material?.dispose();
    };
}
