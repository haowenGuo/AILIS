'use strict';
// No model routing: these are temporal and signal-quality gates only.
class SpeechGate {
    constructor(emit) {
        this.emit = emit;
        this.noise = .0018;
        this.reset();
    }
    reset() {
        this.frames = [];
        this.hits = this.quiet = this.voiced = 0;
        this.active = false;
    }
    // Each block is 20 ms mono, 16 kHz.
    push(samples) {
        let energy = 0;
        for (const v of samples) energy += v*v;
        const rms = Math.sqrt(energy / samples.length);
        const loud = rms > Math.max(this.active ? .006 : .010, this.noise*(this.active ? 2 : 3.4));
        this.frames.push(samples);
        if (!this.active) {
            if (!loud) this.noise = this.noise*.96 + rms*.04;
            this.hits = loud ? this.hits+1 : 0;
            if (this.frames.length>12) this.frames.shift();
            if (this.hits < 3) return;
            this.voiced = this.hits;
            this.active = true;
            this.emit('speech',this.pack(this.frames));
            this.frames=[];
            this.length=0;
            return;
        }
        if (loud) {
            this.voiced++;
            this.quiet = 0;
        } else this.quiet++;
        this.length++;
        if (this.length >= 900) {
            this.reset();
            this.emit('overflow');
        } else if (this.quiet === 26) {
            const valid = this.voiced>=8;
            const audio = this.pack(this.frames);
            this.reset();
            this.emit(valid?'utterance':'noise',audio);
        } else if (this.frames.length===5) {
            this.emit('chunk',this.pack(this.frames));
            this.frames=[];
        }
    }
    pack(frames) {
        const samples=new Float32Array(frames.length*320);
        frames.forEach((f,i)=>samples.set(f,i*320));
        return samples;
    }
}

// Compare RGB, including local changes such as a single checkbox. Ignore jitter.
function differs(a,b) {
    if (!a || !b || a.length!==b.length) return true;
    let changes=0;
    for (let i=0; i<a.length; i+=4) {
        const delta = Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]);
        if (delta>72 && ++changes>=7) return true;
    }
    return false;
}
class FrameGate {
    sample(pixels,size,time) {
        if (this.size!==size || differs(this.last,pixels)) {
            this.last=pixels;
            this.size=size;
            this.changed=time;
            this.dirty=true;
            return 'changed';
        }
        if (this.dirty && time-this.changed>=260) {
            this.dirty=false;
            if (this.stableSize!==size || differs(this.stable,pixels)) {
                this.stable=pixels;
                this.stableSize=size;
                return 'stable';
            }
            return 'restored';
        }
        return 'unchanged';
    }
}
export {SpeechGate,FrameGate,differs};

// Image-space feedback only. A tentative marker cannot generate any action,
// replace a semantic result, or become the anchor for the next match.
export function track(anchor,pixels,size) {
    if (!anchor || anchor.size!==size) return null;
    const w=256,h=144,r=20;
    const ox=Math.round(anchor.point[0]*w/1000);
    const oy=Math.round(anchor.point[1]*h/1000);
    if (ox<r || oy<r || ox>=w-r || oy>=h-r) return null;
    const src=anchor.pixels;
    const origin=4*(oy*w+ox);
    let contrast=0;
    const offsets=[];
    for(let y=-r;y<=r;y+=3) for(let x=-r;x<=r;x+=3) {
        const d=4*(y*w+x);
        offsets.push(d);
        for(let c=0;c<3;c++) contrast+=Math.abs(src[origin+d+c]-src[origin+c]);
    }
    if (contrast<offsets.length*32) return null;
    const threshold=offsets.length*18;
    const matches=[];
    let best=threshold,bx,by;
    for(let y=r;y<h-r;y++) for(let x=r;x<w-r;x++) {
        let error=0;
        const pos=4*(y*w+x);
        for(const d of offsets) {
            const a=origin+d,b=pos+d;
            error+=Math.abs(src[a]-pixels[b])+Math.abs(src[a+1]-pixels[b+1])+Math.abs(src[a+2]-pixels[b+2]);
            if (error>=threshold) break;
        }
        if (error>=threshold) continue;
        matches.push([x,y]);
        if (error<best) {best=error; bx=x; by=y;}
    }
    if (!matches.length || matches.some(([x,y])=>Math.abs(x-bx)>5 || Math.abs(y-by)>5)) return null;
    return [bx*1000/w,by*1000/h];
}
