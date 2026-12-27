import {r12StageVao} from './r12-mesh-cache.js';

// The original illustration stays intact. These are its UV scanlines,
// measured from the first plain row below the laces to the sole. Both
// silhouettes have the same cut but sample their own painted highlights.
const contour=[
    [1062,463,535],[1069,463,535],[1076,463,535],[1086,463,535],
    [1100,463,534],[1120,462,534],[1130,461,534],[1140,459,534],
    [1150,457,536],[1155,456,536],[1161,456,535],[1169,454.5,535],
    [1174,452.5,535],[1178,450,537],[1183,447.5,538.5],[1191,443,541],
    [1200,438,544],[1205,435,545],[1210,431,546],[1216,426,546.5],
    [1222,421,546.5],[1230,414,546],[1238,407,544],[1240,405.5,545],
    [1245,401,545],[1250,398,545],[1256,395,545],[1261,393.5,545],
    [1264,393,544],[1268,392,538.5],[1271,392,533.5],[1273,392,529],
    [1274,392,519],[1277,392.5,517],[1280,393,516],[1282,392,515],
    [1287,392,512],[1290,393,509],[1292,395,505],[1294,398.5,501],
    [1296,403,496],[1298,411,489],[1300,423,480],[1301,429,473],
    [1302,439,463]
];
function smooth(t){
    const k=Math.max(0,Math.min(1,t));
    return k*k*(3-2*k);
}

// Four vertices on each scanline make a feathered outline. A short
// overlap above the ankle blends the new stocking into the moving sock.
function pattern(left){
    const points=[],indices=[];
    for(const [y,l,r] of contour){
        const base=points.length;
        const fade=smooth((y-1062)/12)*smooth((1302-y)/1.3);
        const ankle=smooth((y-1074)/73);
        const seam=smooth((y-1062)/20);
        const inset=y>=1292?2:1.5;
        for(let j=0;j<4;j++){
            const x=[l,l+inset,r-inset,r][j],px=left?x:1150-x;
            const dx=(left?x-499:499-x)*(1.26+.06*seam);
            const dy=(y-1302)*1.33;
            points.push({u:px/1128,v:y/1394,a:j===0||j===3?0:fade,
                x:dx+(left?-6.5:6.5),y:dy,ankle,
                col:((left?91:56)+dx)/147,row:(2527+dy-1928)*23/487});
            if(base && j){
                const i=base+j;
                indices.push(i-5,i-4,i-1,i-1,i-4,i);
            }
        }
    }
    return {points,indices:new Uint16Array(indices)};
}

// Two unmirrored left-foot sprites share the upper row. Mirror geometry
// only for screen-right; both feet keep their own native leg and shoe.
function accessoryPattern(left,boot){
    const points=[],indices=[];
    const cx=boot?936:334;
    for(const y of [112,123,136,149,170,188,207,238,290,390,520,658]){
        const base=points.length;
        const dy=(y-648)*319/536;
        const scale=.686+.105*smooth((y-112)/142);
        const extent=79+76*smooth((y-149)/108);
        for(const j of [-1,1]){
            const dx=j*extent*scale*(left?1:-1);
            points.push({u:(cx+j*extent)/1254,v:y/1254,a:smooth((y-112)/25),
                x:dx+(left?-6.5:6.5),y:dy,ankle:smooth((y-136)/145),
                col:((left?91:56)+dx)/147,row:(2527+dy-1928)*23/487});
        }
        if(base)indices.push(base-2,base-1,base,base,base-1,base+1);
    }
    return {points,indices:new Uint16Array(indices)};
}
// One continuous stocking, cuff and shoe. The top overhang beyond the
// stock sock's first row uses that row's tangent (never a negative row).
function fittedPattern(left,{shoe:[x,top,w,bottom,cx,opening,cuffWidth],height,sheetWidth=2172,sheetHeight=724,soleWidth=186}){
    const points=[],indices=[];
    const length=686;
    const addRow=(y,dy,scale,center)=>{
        const i=points.length;
        for(const px of [x,x+w]){
            const dx=(px-cx)*scale*(left?1:-1);
            points.push({u:px/sheetWidth,v:y/sheetHeight,a:1,
                x:dx+(left?-6.5:6.5),y:dy,ankle:smooth((dy+418)/172),
                col:(center+dx)/147,row:(2527+dy-1928)*23/487});
        }
        if(i)indices.push(i-2,i-1,i,i-1,i+1,i);
    };
    const soleScale=soleWidth/(w-32);
    for(let row=0;row<=24;row++){
        const f=row/24,t=smooth((f-.22)/.64);
        const center=73.5+(left?1:-1)*17.5*t;
        const scale=(1-t)*170/cuffWidth+t*soleScale;
        addRow(top+(opening-top)*f,-length+(length-height)*f,scale,center);
    }
    addRow(bottom+6,6*height/(bottom-opening),soleScale,73.5);
    return {points,indices:new Uint16Array(indices)};
}
const cuts={
    classic:[pattern(true),pattern(false)],
    pearl:[accessoryPattern(true,false),accessoryPattern(false,false)],
    lace:[accessoryPattern(true,true),accessoryPattern(false,true)]
};

// Project the top of the artwork along that frame's native stocking,
// then hand off to the rigid shoe. This includes RearShoeR, used when
// the lifted leg is sorted behind the other leg.
export function plantedFoot(d,shoe,sock,left,style='classic',fit){
    const {points,indices}=fit?fittedPattern(left,fit):cuts[style][left?0:1];
    const classic=style==='classic';
    const vertices=new Float32Array(points.length*5);
    const stocking=new Float32Array(8*24*2);
    const [toe,heel,depth]=fit?.contacts??(classic?[69,-31,46]:[53,-44,39]);
    const contacts=[{x:0,y:0,depth:0,width:92},{x:0,y:0,depth,width:49}];
    // Weight every layer by the same model-space height, not by its own UVs.
    // Keep the hip under the skirt fixed and the shoe rigid below the ankle.
    const alongLeg=(y,shift)=>{
        const top=(left?-1:1)*shift>0 ? 1260 : 1610;
        return shift*smooth((1280-2560*y-top)/(2180-top));
    };
    for(const [i,p] of points.entries()){
        vertices[5*i+2]=p.u;
        vertices[5*i+3]=p.v;
        vertices[5*i+4]=p.a;
    }
    return {indices,vertices,contacts,texture:fit?style:classic?'classic':'trims',
        stride(raw,out){
            const shift=(this.travel?.()??0)/2560;
            if(!shift)return raw;
            if(out!==raw)out.set(raw);
            for(let i=0;i<out.length;i+=2)out[i]+=alongLeg(out[i+1],shift);
            return out;
        },
        // Stop the old stocking inside the new ankle. Its original
        // black shoe edging must stay fully hidden even at full lift.
        tuck(raw){
            const seam=13*16;
            stocking.set(raw.subarray(0,seam+16));
            const f=(left?91:56)/147;
            for(let row=14;row<24;row++){
                const t=(row-14)/9,scale=.95-.53*Math.sqrt(t);
                for(let i=0;i<16;i++){
                    const axis=i%2,col=Math.floor(i/2);
                    const x=f+(col/7-f)*scale;
                    const a=14*16+axis,b=a+14;
                    const start=raw[a]*(1-x)+raw[b]*x;
                    const end=raw[a+144]*(1-x)+raw[b+144]*x;
                    stocking[row*16+i]=start+(end-start)*t*.38;
                }
            }
            return this.stride(stocking,stocking);
        },
        pose(){
            const shift=(this.travel?.()??0)/2560;
            const v=d.vertexPositions[shoe],leg=d.vertexPositions[sock];
            const cx=(v[208]+v[222])/2,cy=(v[209]+v[223])/2;
            const ex=(v[14]-v[0])/139,ey=(v[15]-v[1])/139;
            const h=left?273:274;
            const dx=(cx-(v[0]+v[14])/2)/h,dy=(cy-(v[1]+v[15])/2)/h;
            for(let i=0;i<points.length;i++){
                const p=points[i];
                let x=cx+ex*p.x+dx*p.y,y=cy+ey*p.x+dy*p.y;
                if(p.ankle<1){
                    const lo=Math.max(0,Math.floor(p.row)),a=lo*16,k=p.row-lo;
                    const lx=leg[a]+p.col*(leg[a+14]-leg[a]);
                    const ly=leg[a+1]+p.col*(leg[a+15]-leg[a+1]);
                    const sx=lx+(leg[a+16]+p.col*(leg[a+30]-leg[a+16])-lx)*k;
                    const sy=ly+(leg[a+17]+p.col*(leg[a+31]-leg[a+17])-ly)*k;
                    x=sx+(x-sx)*p.ankle;
                    y=sy+(y-sy)*p.ankle;
                }
                if(shift)x+=alongLeg(y,shift);
                vertices[i*5]=x;
                vertices[i*5+1]=y;
            }
            for(const contact of contacts){
                const offset=(left?-1:1)*(contact.depth?heel:toe);
                contact.x=cx+ex*offset-dx*contact.depth+shift;
                contact.y=cy+ey*offset-dy*contact.depth;
            }
            return this;
        }
    };
}

// Shared by the shoe and garment slots. Sprite colors are uploaded
// premultiplied, like Cubism, so the filtered lace edges stay clean.
export function footwearMaterial(gl,image,extras){
    const program=gl.createProgram();
    for(const [type,source] of [[gl.VERTEX_SHADER,`#version 300 es
layout(location=0) in vec2 pos;
layout(location=1) in vec3 tex;
uniform mat4 mvp;
out vec3 uv;
void main(){
    uv=tex;
    gl_Position=mvp*vec4(pos,0.,1.);
}`],[gl.FRAGMENT_SHADER,`#version 300 es
precision highp float;
uniform sampler2D art;
uniform float opacity;
uniform vec4 neckline;
uniform vec4 notch;
uniform bool tailoredSkirt;
in vec3 uv;
out vec4 pixel;
void main(){
    // Neighbouring tassel / feather tips can share a rectangular UV box.
    vec2 atlas=uv.xy*1254.;
    if(all(greaterThan(atlas,notch.xy))&&all(lessThan(atlas,notch.zw)))discard;
    float coverage=uv.z;
    if(neckline.z>0.){
        // Let the animated neck show through the back rim of the collar.
        vec2 p=uv.xy*1254.-neckline.xy;
        float x=clamp(abs(p.x)/neckline.z,0.,1.);
        float edge=abs(neckline.w)*(1.-(neckline.w<0.?x:x*x));
        float feather=max(1.,fwidth(p.y-edge));
        coverage*=smoothstep(-feather*.5,feather*.5,p.y-edge);
    }
    // A narrow skirt can project a long diagonal hem into just a few
    // screen pixels. Integrate over the pixel footprint rather than
    // sampling a single texel on the boundary.
    vec2 du=dFdx(uv.xy),dv=dFdy(uv.xy);
    vec4 ink=texture(art,uv.xy);
    if(tailoredSkirt && uv.y>.26 && dot(du,du)>1.e-6){
        vec2 a=.25*du,b=.25*dv;
        ink=(textureLod(art,uv.xy+a+b,0.)+textureLod(art,uv.xy+a-b,0.)
            +textureLod(art,uv.xy-a+b,0.)+textureLod(art,uv.xy-a-b,0.))*.25;
    }
    pixel=ink*(opacity*coverage);
}`]]){
        const shader=gl.createShader(type);
        gl.shaderSource(shader,source);
        gl.compileShader(shader);
        gl.attachShader(program,shader);
        gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
        const log=gl.getProgramInfoLog(program);
        gl.deleteProgram(program);
        throw Error(log);
    }
    const mvp=gl.getUniformLocation(program,'mvp'),opacity=gl.getUniformLocation(program,'opacity');
    const neckline=gl.getUniformLocation(program,'neckline');
    const notch=gl.getUniformLocation(program,'notch');
    const tailoredSkirt=gl.getUniformLocation(program,'tailoredSkirt');
    const buffer=gl.createBuffer(),topologies=new Map();
    const vao=gl.createVertexArray(),textures=new Map();
    // Desktop outfits decode only after explicit selection. Read the live
    // atlas map on upload, including the second outfit loaded after startup.
    let capacity=0;
    const prev=gl.getParameter(gl.VERTEX_ARRAY_BINDING),bound=gl.getParameter(gl.ARRAY_BUFFER_BINDING);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0,2,gl.FLOAT,false,20,0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1,3,gl.FLOAT,false,20,8);
    gl.bindVertexArray(prev);
    gl.bindBuffer(gl.ARRAY_BUFFER,bound);
    function texture(key){
        if(textures.has(key))return textures.get(key);
        const atlas=gl.createTexture();
        const flip=gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
        const premul=gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
        gl.bindTexture(gl.TEXTURE_2D,atlas);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,key==='classic'?image:extras[key]);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,flip);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,premul);
        textures.set(key,atlas);
        return atlas;
    }
    return {
        draw(renderer,mesh,alpha){
            const previous=renderer[r12StageVao] ?? gl.getParameter(gl.VERTEX_ARRAY_BINDING);
            gl.bindVertexArray(vao);
            gl.useProgram(program);
            gl.disable(gl.CULL_FACE);
            gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D,texture(mesh.texture));
            gl.uniformMatrix4fv(mvp,false,renderer.getMvpMatrix().getArray());
            gl.uniform1f(opacity,alpha);
            gl.uniform1i(tailoredSkirt,mesh.tailoredSkirt?1:0);
            if(mesh.notch)gl.uniform4fv(notch,mesh.notch);
            else gl.uniform4f(notch,0,0,0,0);
            if(mesh.neckline)gl.uniform4fv(neckline,mesh.neckline);
            else gl.uniform4f(neckline,0,0,0,0);
            gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
            if(mesh.vertices.byteLength>capacity){
                capacity=mesh.vertices.byteLength;
                gl.bufferData(gl.ARRAY_BUFFER,capacity,gl.DYNAMIC_DRAW);
            }
            // Left/right alternate every frame; one lastIndices slot never hits.
            let index=topologies.get(mesh.indices);
            if(!index){
                index=gl.createBuffer();
                topologies.set(mesh.indices,index);
                gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);
                gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.STATIC_DRAW);
            } else gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);
            gl.bufferSubData(gl.ARRAY_BUFFER,0,mesh.vertices);
            gl.drawElements(gl.TRIANGLES,mesh.indices.length,gl.UNSIGNED_SHORT,0);
            gl.bindVertexArray(previous);
            gl.useProgram(null);
        },
        dispose(){
            for(const atlas of textures.values())gl.deleteTexture(atlas);
            gl.deleteBuffer(buffer);
            for(const index of topologies.values())gl.deleteBuffer(index);
            topologies.clear();
            gl.deleteVertexArray(vao);
            gl.deleteProgram(program);
        }
    };
}
