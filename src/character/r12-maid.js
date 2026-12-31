import { catalog } from './r12-catalog.js';
import { illustratedIds } from './r12-illustrated.js';
import { compileStudio } from './r12-studio.js';
import { polishNumbers } from './r12-polish-catalog.js';
import { attachFooting } from './r12-footing.js';
import { loadHeadband } from './r12-headband.js';
import { validPerformance } from '../../electron/r12-performance.mjs';

// Same recipes as the accepted maid-retake1 review. No review server,
// reference sheets, votes or model completions belong to the renderer.
const accents=new Set(['style','size','tempo']);
function signature({performance,armDetail},coreOnly=false) {
    const fields=Object.entries(performance).filter(([k])=>!coreOnly || !accents.has(k));
    return JSON.stringify([armDetail, fields.sort(([a],[b]) => a<b?-1:a>b?1:0)]);
}

// Keep contact, laterality, gaze, limbs, rhythm and ending exact. Additional
// presentation hints may use an authored take's timing and silhouette, but
// never override a conflicting choice or supply a missing part of the pose.
function fits(part,beat) {
    if(signature(part)===signature(beat))return true;
    return validPerformance(beat.performance,{painted:true,emotion:beat.emotion}) &&
        signature(part,true)===signature(beat,true) &&
        [...accents].every(k=>part.performance[k]===undefined || part.performance[k]===beat.performance[k]);
}

// The score already supplies a gaze for its hand poses. If no gaze was
// requested, let it play; an explicit direction must agree with the artwork.
function fitsSegment(part,beat){
    const p=part.performance, gaze=beat.performance.gaze;
    if(!p.hands && !p.leftHand && !p.rightHand)return fits(part,beat);
    const drawn=p.gaze??(part.waveHeart==='bashful' && p.rightHand==='招手' ? '躲闪' : undefined);
    if(gaze!==undefined && gaze!==drawn)return false;
    if(gaze===p.gaze)return fits(part,beat);
    const {gaze:unused,...rest}=p;
    return fits({...part,performance:gaze===undefined?rest:{...rest,gaze}},beat);
}

const cuts={1:[.43],2:[.43],3:[.43],4:[.43],5:[.44],9:[.32,.63],10:[.34,.61]};

export function createMaidScores(clips,refs) {
    const entries=new Map(), stories=new Map(), poses=new Map(), cores=new Map(), sequences=[];
    const cache=new Map();
    for (const item of catalog(refs)) {
        if (item.group==='旧版对照') continue;
        const {story,side,beats}=item.play, n=Number(item.number);
        const play=illustratedIds.includes(n) ? {board:n} : {studio:true,...item.play};
        if (polishNumbers.has(n)) play.refine=true;
        entries.set(item.id,{...item,play,beats});
        if (story) {
            if (!stories.has(story)) stories.set(story,new Map());
            stories.get(story).set(side??'R',item.id);
        }
        if (beats?.length>1) sequences.push(item);
        if (beats?.length===1 && item.group!=='口播动作') {
            // Do not guess between two different authored interpretations.
            for(const index of [poses,cores]){
                const key=signature(beats[0],index===cores);
                index.set(key,index.has(key)?null:item.id);
            }
        }
    }
    function take(id) {
        const item=entries.get(id);
        if (!item) return;
        // The long idle stays resident; compile the rest only on use.
        let score=cache.get(id);
        if (score) cache.delete(id);
        else {
            score=compileStudio(clips,item);
            score.face=item.play.face ?? item.beats?.[0]?.emotion;
            // Only standalone conversational takes can give their arms to the
            // persistent layer. Sequences, touch stories and grips own their cuts.
            const p=item.beats?.length===1 && item.beats[0].performance;
            const hands=p && (p.hands || p.leftHand || p.rightHand);
            if (item.play.face || (p && !hands && !p.body && !p.legs && !score.illustrated?.wrists)) {
                score.faceOnly=true;
            }
            if (item.beats?.length===1 || item.play.clip) {
                const paths=Object.values(score.illustrated?.wrists ?? {});
                if (paths.length && paths.every(path=>!path.spans) && !score.contact && !score.grip && !score.folded) {
                    score.armMode=hands ? 'pose' : 'stroke';
                }
            }
        }
        cache.set(id,score);
        if (cache.size>12) cache.delete(cache.keys().next().value);
        return score;
    }
    const idle=take('clip-Idle');
    return {
        take, size:entries.size,
        clip:name=>name==='Idle'?idle:take('clip-'+name),
        face:name=>take('face-'+name),
        story(beats,side) {
            const pair=stories.get(beats);
            return take(pair?.get(side)??pair?.get('R'));
        },
        directed(beat) {
            if (!beat.performance) return;
            if (beat.variant) {
                const id='intent-'+beat.intent+'-'+beat.variant;
                const source=entries.get(id);
                // IDs alone must never override the actual resolved gesture.
                if (source && signature(beat)===signature(source.beats[0])) return take(id);
                return;
            }
            const key=signature(beat);
            if(poses.has(key))return take(poses.get(key));
            const source=entries.get(cores.get(signature(beat,true)));
            if(source && fits(source.beats[0],beat))return take(source.id);
        },
        // Never resolve a future intent or inspect the spoken text. Keep the
        // same compatibility test at selection and at each audio onset.
        sequence(beats,waveHeart) {
            if (beats.length<2 || beats.some(b=>!b.performance || b.motion!=='none' || b.intent)) return;
            const matches=sequences.filter(({play})=>play.beats.length===beats.length &&
                play.beats.every((part,i)=>(part.waveHeart ? part.waveHeart===waveHeart : part.emotion===beats[i].emotion)
                    && fitsSegment(part,beats[i])));
            if(matches.length===1)return matches[0].id;
            return matches.find(({play})=>play.beats.every((part,i)=>signature(part)===signature(beats[i])))?.id;
        },
        segment(id,index,beat) {
            const item=sequences.find(s=>s.id===id);
            const part=item?.play.beats[index];
            if (!part || !beat.performance || !fitsSegment(part,beat)) return;
            const score=take(id);
            // Contact changes in the illustrated boards are drawn at these
            // phases. Studio sequences use the authored arm spans directly.
            const cut=cuts[Number(item.number)]?.[index];
            const next=item.play.beats[index+1];
            const end=cut ? score.seconds*cut : next ? Math.round(next.at*60)/60 : null;
            return {score,end,emotion:part.emotion};
        }
    };
}

export async function connectMaid(avatar) {
    const rig=avatar.performanceRig;
    if (!rig?.joined || !avatar.waveHeart) return;
    rig.maid=createMaidScores(rig.clips,avatar.definition.FileReferences);
    const art=new Image();
    art.src=new URL('../../scripts/r12-motion-review/footwear-reference.png',import.meta.url).href;
    const [, accessories] = await Promise.all([
        art.decode(),
        loadHeadband(avatar.core._model.drawables).catch(error => {
            console.warn('[R12] Headband unavailable; keeping original hair', error);
        })
    ]);
    if (!avatar.disposed) return attachFooting(avatar,art,accessories);
}
