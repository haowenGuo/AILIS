import { switchArt } from './r12-reach.js';
import { mixArmAxes } from './r12-touch-boards.js';
import { sampleWrist } from './r12-wave-heart/hand-mesh.js';

const sides = ['L', 'R'];
const armChannel = /^Param(?:Arc|ArmFront|Shoulder|Elbow|Wrist|Touch(?:Raise|Shrug|Sleeve|Cuff|Tuck|Near|Depth|Bicep|Edge|Curl|Hinge|Carpal|Ink|Joined|Hide))/;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const smooth = u => u * u * (3 - 2 * u);
const shape = sample => sample.u < .5 ? sample.from : sample.to;

// R12 keys are in torso-relative design pixels. Only settle on a shared,
// quiet part of the stroke. A wave, a changing grip or a pass is not a hold.
export function restingPhase(paths) {
    const wrists = Object.values(paths);
    if (!wrists.length) return null;
    const {points} = wrists[0];
    for (let i=points.length-2; i>=0; --i) {
        const start=points[i][0], end=points[i+1][0];
        if (start < .35 || end > .78 || end-start < .1) continue;
        const quiet = wrists.every(path => {
            if (path.points.some(([t])=>t>start && t<end)) return false;
            const a=sampleWrist(path,start), b=sampleWrist(path,end);
            const [x,y,angle]=a.point;
            return shape(a)!=='rest' && shape(a)===shape(b) &&
                Math.hypot(b.point[0]-x,b.point[1]-y) <= 12 && Math.abs(b.point[2]-angle) <= 8;
        });
        if (quiet) return (start+end)/2;
    }
    return null;
}

function sample(curves,t) {
    const frame=t*60, i=Math.floor(frame), pose={};
    for (const {Id,samples} of curves) {
        const j=Math.min(i,samples.length-1);
        pose[Id]=switchArt(Id) ? samples[j] :
            samples[j]+(samples[Math.min(j+1,samples.length-1)]-samples[j])*(frame-i);
    }
    return pose;
}

// Preserve the departing velocity and meet the incoming curve's tangent.
// Limit unusually large tangents on cuts so a finger cannot overshoot its goal.
function bridgeValue(a,b,v0,v1,seconds,u) {
    const limit=2*Math.abs(b-a);
    const m=clamp(v0*seconds,-limit,limit), n=clamp(v1*seconds,-limit,limit);
    return a+(b-a)*smooth(u)+u*(1-u)*((1-u)*m-u*n);
}

class Arm {
    constructor(score,side,hold,previous,retiring=false) {
        this.directed=score;
        this.path=score.illustrated.wrists[side];
        this.curves=score.curves.filter(c=>armChannel.test(c.Id) && c.Id.endsWith(side));
        this.stop=(hold ?? 1)*score.seconds;
        this.t=0;
        this.retiring=retiring;
        if (!previous?.raised) {
            if (retiring) this.t=score.seconds-previous.t;
            else if (previous?.wrist) {
                const phase=previous.t/previous.directed.seconds;
                this.t=score.seconds*Math.min(phase,1-phase);
            }
            return;
        }
        // Skip the neutral approach only on a hand already in the air.
        // Key count varies per wrist. Meet the final approach just before
        // illustratedWrist blends back into the native palm (phase .868).
        const entry=this.path.points.find(p=>p[0]>=(retiring ? .79 : .35));
        const phase=Math.min(entry[0],retiring ? .85 : .52);
        this.t=Math.min(this.stop,phase*score.seconds);
        const destination=sampleWrist(this.path,this.t/score.seconds);
        const ahead=sampleWrist(this.path,(this.t+1/60)/score.seconds);
        const [x,y]=previous.wrist.point;
        this.pose=previous.pose;
        this.wrist=previous.wrist;
        this.velocity=previous.velocity;
        this.speed=previous.speed;
        this.bridge={
            elapsed:0, duration:clamp(Math.hypot(x-destination.point[0],y-destination.point[1])/185,.42,1.05),
            origin:previous.pose, outgoing:previous.velocity, wrist:previous.wrist,
            speed:previous.speed, destination, ahead,
            target:sample(this.curves,this.t), next:sample(this.curves,this.t+1/60),
            ids:new Set(this.curves.map(c=>c.Id))
        };
    }
    get raised() {
        const phase=this.t/this.directed.seconds;
        return this.wrist && phase>=.175 && phase<=.86;
    }
    advance(dt) {
        if (this.settled || (dt===0 && this.pose)) return this.t>=this.directed.seconds;
        const b=this.bridge;
        if (b) {
            b.elapsed+=dt;
            if (b.elapsed>=b.duration) {
                this.bridge=null;
                this.t=Math.min(this.stop,this.t+b.elapsed-b.duration);
            }
        } else {
            this.t=Math.min(this.stop,this.t+dt);
        }
        const last=this.pose, key=this.wrist;
        if (this.bridge) {
            const u=b.elapsed/b.duration, w=smooth(u);
            this.pose={...b.origin};
            // The arm rotation is encoded as ((cos-1)/2, sin). Carry angular
            // velocity, not the two encoded channels independently.
            mixArmAxes(this.pose,b.target,b.ids,w,true,(c,s,delta)=>{
                const v0=(1+2*b.origin[c])*b.outgoing[s]-2*b.origin[s]*b.outgoing[c];
                const v1=((1+2*b.target[c])*b.next[s]-b.target[s]*(1+2*b.next[c]))*60;
                return bridgeValue(0,delta,v0,v1,b.duration,u);
            });
            for (const id of b.ids) {
                if (id.startsWith('ParamArc')) continue;
                if (switchArt(id) || id.startsWith('ParamArmFront')) {
                    this.pose[id]=u<.5 ? b.origin[id] : b.target[id];
                } else {
                    this.pose[id]=bridgeValue(b.origin[id],b.target[id],b.outgoing[id],
                        (b.next[id]-b.target[id])*60,b.duration,u);
                }
            }
            const point=b.wrist.point.map((v,i)=>bridgeValue(v,b.destination.point[i],b.speed[i],
                (b.ahead.point[i]-b.destination.point[i])*60,b.duration,u));
            this.wrist={point,from:shape(b.wrist),to:shape(b.destination),u:w};
        } else {
            this.pose=sample(this.curves,this.t);
            this.wrist=sampleWrist(this.path,this.t/this.directed.seconds);
        }
        this.velocity={};
        for (const id in this.pose) this.velocity[id]=last && dt>0 ? (this.pose[id]-last[id])/dt : 0;
        this.speed=this.wrist.point.map((v,i)=>key && dt>0 ? (v-key.point[i])/dt : 0);
        this.settled=!this.bridge && this.t===this.stop;
        if (this.settled) {
            this.speed.fill(0);
            for (const id in this.velocity) this.velocity[id]=0;
        }
        return !this.bridge && this.t>=this.directed.seconds;
    }
}

// The body keeps its normal animation clock. Arm parameters and painted
// wrists share this second clock, including across face-only and audio cues.
export class GestureLayer {
    constructor(score,previous) {
        this.arms={};
        this.releasing=!score;
        const paths=score?.illustrated.wrists;
        const hold=score?.armMode==='pose' ? restingPhase(paths) : null;
        for (const side of sides) {
            const old=previous?.arms[side];
            if (paths?.[side]) {
                this.arms[side]=hold && old?.settled && !old.retiring && old.directed===score
                    ? old : new Arm(score,side,hold,old);
            } else if (old) {
                this.arms[side]=old.retiring || old.t>=old.directed.seconds*.86 ? old :
                    new Arm(old.directed,side,null,old,true);
            }
        }
    }
    step(dt,pose,set,bodyScore) {
        for (const side of sides) {
            const arm=this.arms[side];
            if (!arm) continue;
            const done=arm.advance(dt);
            // The long idle can fold the original arms over the apron. It must
            // not draw a second hand behind the active gesture.
            for (const part of ['ParamFold','ParamCurl']) set(part+side,pose[part+side]=0);
            for (const id in arm.pose) {
                const value=id.startsWith('ParamArmFront') ? Number(arm.pose[id]>=.5) : arm.pose[id];
                set(id,pose[id]=value);
            }
            // A shortened entry can finish before the base clip. Keep its arm
            // masked until that clip ends, or the original gesture flashes back.
            if (done && (this.releasing || bodyScore!==arm.directed)) delete this.arms[side];
        }
        return !!(this.arms.L || this.arms.R);
    }
}
