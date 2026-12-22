// R12 has the same black strap painted on the front (Bodice) and
// on each sleeve (Puff). Keep their overlapping texels in the *same*
// deformed frame. Only the outer sleeve and ruffle follow the arm socket.
// Layout: [left, top, width, height, columns, rows], in layers.tsv units.
const front=[613,507,347,311,12,11];
const sleeves={
    L:[[499,507,201,220,7,8],[472,689,170,104,6,4]],
    R:[[871,508,202,220,7,8],[931,690,163,107,6,4]]
};
function smooth(x) {
    x=Math.max(0,Math.min(1,x));
    return x*x*(3-2*x);
}

// Pre-bind material coordinates. A point just outside the bodice uses
// the tangent of its edge cell, never the clamped position of that edge.
function bind([x0,y0,w,h,cols,rows],x,y){
    const u=(x-x0)*cols/w,v=(y-y0)*rows/h;
    const i=Math.max(0,Math.min(cols-1,Math.floor(u)));
    const j=Math.max(0,Math.min(rows-1,Math.floor(v)));
    const k=(j*(cols+1)+i)*2,n=k+(cols+1)*2,dx=u-i,dy=v-j;
    return (mesh,axis)=>{
        const a=k+axis,b=n+axis;
        return (mesh[a]*(1-dx)+mesh[a+2]*dx)*(1-dy)+(mesh[b]*(1-dx)+mesh[b+2]*dx)*dy;
    };
}

function follow(x,y,left){
    const outside=smooth((left?610-x:x-963)/98);
    const hem=smooth((y-618)/124);
    return .61*hem+outside*(.45-.23*hem);
}

function cloth(layout,left,body){
    const [x0,y0,w,h,cols,rows]=layout;
    const out=new Float32Array((cols+1)*(rows+1)*2);
    const pins=[];
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
        const x=x0+i*w/cols,y=y0+j*h/rows;
        pins.push({sample:bind(front,x,y),weight:follow(x,y,left)});
    }
    return raw=>{
        for(let i=0;i<pins.length;i++){
            const {sample,weight}=pins[i];
            for(let axis=0;axis<2;axis++){
                const pos=sample(body,axis);
                out[2*i+axis]=pos+(raw[2*i+axis]-pos)*weight;
            }
        }
        return out;
    };
}

function armRoot(left,body,cuff,depth){
    const x=left?568:994,y=left?724:726;
    const torso=bind(front,x,y),socket=bind(sleeves[left?'L':'R'][1],x,y);
    const weight=1-follow(x,y,left);
    const out=new Float32Array(644);
    // The high, rounded arm root is wider than the black sleeve band.
    // Shape the hidden outside edge in its own transverse direction so
    // skin cannot stick through the notch between puff and lower frill.
    const rings=Array.from({length:16},(_,j)=>1-smooth((j-5)/11));
    const profile=Array.from({length:14},(_,i)=>{
        const col=left?i:13-i;
        const edge=col*(left?192:183)/13;
        // Compose the two monotone edge maps. Adding their displacements
        // can reverse the order of vertices in the middle of the cap.
        const inside=col-(left?3.2:2.8)*smooth((edge-84)/88);
        const shifted=inside+(left?2.7:2.5)*smooth((9-inside)/6);
        return (shifted-col)*(left?1:-1)/13;
    });
    return raw=>{
        const dx=weight*(torso(body,0)-socket(cuff,0));
        const dy=weight*(torso(body,1)-socket(cuff,1));
        // A hanging arm is visible right below the frill. Only a tucked,
        // foreshortened arm needs the longer hidden cap. Never key this on
        // a front/back drawable's 50% visibility threshold.
        const short=depth();
        const close=smooth(Math.hypot(dx,dy)*2560/18);
        const cover=short+(1-short)*close;
        out.set(raw);
        // The first five rings are buried. Carry their centre with the
        // adjusted cuff, keeping the elbow pin and wrist path untouched.
        for(let j=0;j<rings.length;j++){
            const fade=rings[j];
            const inset=cover*(1-smooth((j-4)/(4+short*3.8)));
            const start=28*j;
            const vx=raw[start+26]-raw[start],vy=raw[start+27]-raw[start+1];
            for(let i=0;i<14;i++){
                const k=start+2*i;
                const u=inset*profile[i];
                out[k]+=dx*fade+u*vx;
                out[k+1]+=dy*fade+u*vy;
            }
        }
        return out;
    };
}

export function shoulderViews({drawables:d,parameters}){
    const byName=name=>d.ids.indexOf(name);
    const body=d.vertexPositions?.[byName('Bodice')],views=new Map();
    if(body?.length!==312)return views;
    for(const side of ['L','R']){
        const left=side==='L';
        const puff=byName('Puff'+side),cuff=byName('Cuff'+side);
        const upper=byName('Upper'+side),raised=byName('RaisedUpper'+side);
        if(d.vertexPositions[puff]?.length!==144 || d.vertexPositions[cuff]?.length!==70 ||
           d.vertexPositions[upper]?.length!==644 || d.vertexPositions[raised]?.length!==644)continue;
        views.set(puff,cloth(sleeves[side][0],left,body));
        views.set(cuff,cloth(sleeves[side][1],left,body));
        const k=parameters.ids.indexOf('ParamArcUK'+side),t=parameters.ids.indexOf('ParamArcUT'+side);
        const depth=()=>smooth((Math.hypot(parameters.values[k],parameters.values[t])-.04)/.45);
        if(k<0 || t<0)continue;
        for(const index of [upper,raised])views.set(index,armRoot(left,body,d.vertexPositions[cuff],depth));
    }
    return views;
}
