// Model/rendering stack: A8Chann/dsh-pet-live2d, revision 33af35439802d0558a1c5d98528256679070aa21 (MIT).
// Reuses its Pixi/Cubism bundle, full-resolution texture strategy and post-save
// parameter seam. This adapter does NOT import its DSH agent, prompts or UI.
import { createPersonaSurfaceFromPayload } from './persona-surface.js';
import { CharacterRuntime } from './character-runtime.js';
import { petAccent } from './r12-pet-performance.js';
import { touchRelease, petCurves } from './r12-pet-poses.js';
import { bendPaws, touchScores } from './r12-touch-poses.js';
import {usesReach, switchArt} from './r12-reach.js';
import { isBoard, boardExit, releaseBoard, extensionIds } from './r12-touch-boards.js';
import { attachWristSeams } from './r12-wrist-seam.js';
import { attachJointMaterial } from './r12-joint-material.js';
import { createR12MeshCache, r12StageVao, r12FlushMeshes } from './r12-mesh-cache.js';
import { attachWaveHeart } from './r12-wave-heart/hand-material.js';
import { composePerformance } from './r12-performance-composer.js';
import { cheekExit } from './r12-cheek-arcs.js';
import { GestureLayer } from './r12-gesture-layer.js';
import { fitFootwork } from './r12-footwork.js';
import { publishCompanionMouth } from '../companion-performance.js';
import { createMouthTrack } from './speech-mouth-track.js';
import { readLive2DResource } from './live2d-resource.js';
import { loadMotionCache } from './r12-motion-cache.js';
export const LIVE2D_RUNTIME_HASHES = Object.freeze({
    core: '25ae938cb4fe282ce189b357bcc97e603d1e1f7ec78bf04150d401c23cdc792f',
    vendor: '5614646efe5fab218317c0adc8ea2c6fe979212ed08de693e46bccbb8bb0c845'
});
export const WHALE_EMOTIONS = Object.freeze({
    happy: '开心兴奋', shy: '脸红', sad: '悲伤', angry: '生气', surprised: '感叹号',
    love: '爱心眼', victory: '星星眼', suspicious: '问号', bored: '呆呆眼'
});
const clamp = value => Math.max(0, Math.min(1, Number(value) || 0));
const finiteRange = (value, fallback, min, max) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
// Cubism audio-input convention: RMS * gain -> [0, 1] -> smoothing.
// Gain is calibrated per pack, NOT a universal expression/voice preset.
export function normalizeLive2DLipSync(settings = {}) {
    return {
        gain: finiteRange(settings?.gain, 1, 0.1, 10),
        noiseFloor: finiteRange(settings?.noiseFloor, 0, 0, 0.05),
        smoothingSeconds: finiteRange(settings?.smoothingSeconds, 0.05, 0.005, 0.2)
    };
}
export function stepLive2DMouth(previous, rms, deltaSeconds, settings = {}) {
    const { gain, noiseFloor, smoothingSeconds } = normalizeLive2DLipSync(settings);
    const level = Number.isFinite(rms) ? Math.max(0, rms) : 0;
    const target = level <= noiseFloor ? 0 : clamp(level * gain);
    const current = clamp(previous);
    const dt = Math.max(0, Math.min(0.12, Number(deltaSeconds) || 0));
    const value = current + (target - current) * (1 - Math.exp(-dt / smoothingSeconds));
    return dt > 0 && target === 0 && value < 0.001 ? 0 : value;
}
const ease = value => 0.5 - 0.5 * Math.cos(Math.PI * clamp(value));
const fadeSeconds = value => Number.isFinite(value) && value >= 0 ? Math.min(10, value) : 1;
const fadeProgress = (elapsed, seconds) => seconds === 0 ? 1 : ease(elapsed / (seconds * 1000));
const identity = { scale: 1, offset: 0 };
// Keep expressions as affine transforms of THIS frame's motion, not captured
// absolute model values. Thus a Multiply eye expression preserves live blinking.
export function sampleLive2DExpression(expression, now) {
    const result = new Map();
    if (!expression || now >= expression.until)
        return result;
    const incoming = expression.parameters.length ? fadeProgress(now - expression.start, expression.fadeIn)
        * fadeProgress(expression.until - now, expression.fadeOut) : 0;
    const outgoing = expression.from?.size ? 1 - fadeProgress(now - expression.start, expression.previousFadeOut) : 0;
    const total = Math.max(1, incoming + outgoing);
    const pose = new Map();
    for (const parameter of expression.parameters) {
        const old = pose.get(parameter.Id) || identity;
        const offset = blendLive2DParameter(old.offset, parameter);
        pose.set(parameter.Id, { offset, scale: blendLive2DParameter(old.scale + old.offset, parameter) - offset });
    }
    for (const id of new Set([...pose.keys(), ...(outgoing > 0 ? expression.from.keys() : [])])) {
        const a = expression.from?.get(id) || identity, b = pose.get(id) || identity;
        result.set(id, {
            scale: 1 + ((a.scale - 1) * outgoing + (b.scale - 1) * incoming) / total,
            offset: (a.offset * outgoing + b.offset * incoming) / total
        });
    }
    return result;
}
let vendorPromise;
async function loadVerifiedScript(url, expectedHash) {
    const bytes = await readLive2DResource(url, 'Live2D runtime', r => r.arrayBuffer());
    if (bytes.byteLength > 2 * 1024 * 1024)
        throw new Error('Live2D runtime exceeds prototype budget');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hash = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
    if (hash !== expectedHash)
        throw new Error('Live2D runtime checksum mismatch; refusing to execute unreviewed code');
    const blob = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
    try {
        await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = blob;
            script.onload = () => { script.remove(); resolve(); };
            script.onerror = () => { script.remove(); reject(new Error('Live2D runtime script failed')); };
            document.head.appendChild(script);
        });
    }
    finally {
        URL.revokeObjectURL(blob);
    }
}
async function getVendor(runtime) {
    if (!vendorPromise) {
        vendorPromise = (async () => {
            await loadVerifiedScript(runtime.coreUrl, LIVE2D_RUNTIME_HASHES.core);
            await loadVerifiedScript(runtime.vendorUrl, LIVE2D_RUNTIME_HASHES.vendor);
            const vendor = window.__dshLive2dPetVendor;
            if (!window.Live2DCubismCore || !vendor)
                throw new Error('Missing Live2D runtime exports');
            vendor.extensions.add(vendor.Live2DPlugin);
            vendor.configureCubismSDK({ memorySizeMB: 64 });
            return vendor;
        })().catch(error => { vendorPromise = null; throw error; });
    }
    return vendorPromise;
}
export function blendLive2DParameter(base, parameter, weight = 1) {
    const value = Number(parameter.Value) || 0;
    if (parameter.Blend === 'Multiply')
        return base * (1 + (value - 1) * weight);
    if (parameter.Blend === 'Overwrite')
        return base + (value - base) * weight;
    return base + value * weight;
}
// Opt-in only: the silver maid uses local linear Cubism tracks.
// No scripts from an asset pack, no inference from conversation text.
const originalMaidTracks = ['Idle', 'Listen', 'Think', 'Smile', 'Welcome', 'Wink', 'Present', 'Cheer', 'Surprise', 'Curious', 'Agree', 'Decline', 'Sleepy', 'Thanks', 'Speak'];
const conversationTracks = ['FarewellWave', 'CompareSides', 'WarmThanks', 'SoftCheer'];
const bodyTracks=['Yawn','FormalBow'];
const bodyIds=['ParamYawnReach','ParamFormalBow','ParamGatherHands','ParamArmFrontR','ParamArmFrontL'];
const livingIdleIds=['ParamShelfLoad',...['L','R'].flatMap(side=>[
    ...['UC','US','UK','UT','FC','FS','FK','FT','HC','HS'].map(axis=>'ParamArc'+axis+side),
    ...['Palm','Grip','Spread','Cheek','Fold','Curl'].map(key=>'Param'+key+side)
])];
const maidTracks = [...originalMaidTracks, ...conversationTracks,...bodyTracks];
const maidAliases = new Map([
    ...maidTracks.map(name => [name.toLowerCase(), name]),
    ['greeting', 'Welcome'], ['wave', 'Welcome'], ['farewell', 'FarewellWave'], ['goodbye', 'FarewellWave'],
    ['nod', 'Agree'], ['approval', 'Agree'], ['success', 'Cheer'], ['celebrate', 'Cheer'],
    ['surprised', 'Surprise'], ['listening', 'Listen'], ['thinking', 'Think'], ['working', 'Think'],
    ['speaking', 'Speak'], ['refuse', 'Decline'], ['explain', 'Present'], ['thank', 'Thanks']
]);
const maidCatalog = {
    aliases: maidAliases,
    gestures: new Map([
        ['greeting', ['Welcome']], ['farewell', ['FarewellWave']], ['listening', ['Listen']],
        ['smile', ['Smile']], ['wink', ['Wink']], ['present', ['Present']], ['curious', ['Curious']],
        ['agree', ['Agree']], ['decline', ['Decline']], ['sleepy', ['Sleepy']], ['thanks', ['Thanks']],
        ['thinking', ['Think']], ['working', ['Think']], ['approval', ['Agree']],
        ['success', ['Cheer']], ['celebrate', ['Cheer']], ['surprised', ['Surprise']]
    ])
};
// Both desktop views receive the same spoken cue. No local coin flip, text
// inference or new AI intent: intensity only changes the size of the gesture.
const maidCatalogWith = overrides => ({
    aliases: maidAliases, gestures: new Map([...maidCatalog.gestures, ...overrides])
});
const quietCatalog = maidCatalogWith([['celebrate', ['SoftCheer']]]);
const expressiveCatalog = maidCatalogWith([['present', ['CompareSides']], ['thanks', ['WarmThanks']]]);
const originalCatalog = {
    aliases: new Map([...maidAliases, ['farewell','Smile'], ['goodbye','Smile']]),
    gestures: new Map([...maidCatalog.gestures, ['farewell',['Smile']]])
};
const strongBodyCatalog = {aliases:maidAliases,gestures:new Map([...expressiveCatalog.gestures,['sleepy',['Yawn']]])};
const formalBodyCatalog = {aliases:maidAliases,gestures:new Map([...strongBodyCatalog.gestures,['thanks',['FormalBow']]])};
function maidCatalogAt(intensity,hasBody) {
    if(hasBody && intensity>=.9)return formalBodyCatalog;
    if(hasBody && intensity>=.7)return strongBodyCatalog;
    return intensity >= .70 ? expressiveCatalog : intensity <= .55 ? quietCatalog : maidCatalog;
}
const faceDuration = { short: 2600, medium: 5000, long: 7500, hold: 10000 };
function weightedFace(parameters, weight) {
    return parameters.flatMap(p => {
        if (p.Blend === 'Overwrite')
            return [
                { Id: p.Id, Blend: 'Multiply', Value: 1 - weight }, { Id: p.Id, Blend: 'Add', Value: p.Value * weight }
            ];
        const base = p.Blend === 'Multiply' ? 1 : 0;
        return [{ ...p, Value: base + (p.Value - base) * weight }];
    });
}
const smooth = (x) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const bodyChannels = new Set(['ParamAilisAngleX', 'ParamAilisAngleY', 'ParamAilisAngleZ', 'ParamLean', 'ParamWeight']);
export class MaidPerformance {
    static async create(modelUrl, motions, parameters, bounds, cache = null) {
        const clips = new Map();
        const ids = new Set(['AilisAngleX', 'AilisAngleY', 'AilisAngleZ', 'EyeLOpen', 'EyeROpen', 'EyeBallX', 'EyeBallY',
            'BrowLY', 'BrowRY', 'MouthForm', 'MouthOpenY', 'Breath', 'Lean', 'Weight', 'ShoulderL', 'ShoulderR', 'ElbowL',
            'ElbowR', 'WristL', 'WristR', 'HairFollow', 'LockFollowL', 'LockFollowR', 'FringeFollow', 'SkirtFollow'].map(k => 'Param' + k));
        const hasBody=bodyTracks.some(name=>motions?.[name]);
        const livingIdle=motions?.Idle?.[0]?.File==='LivingIdle.motion3.json';
        const idleIds=new Set([...ids,...bodyIds,...livingIdleIds]);
        if(livingIdle && !extensionIds.every(id=>parameters.has(id)))throw Error('R12 click rig does not match model');
        if(livingIdle && (!hasBody || !bounds || !Array.from(idleIds).every(id=>parameters.has(id))))
            throw Error('Living idle requires the matching R12 model');
        if(hasBody && !bodyIds.every(id=>parameters.has(id)))throw Error('Body acting rig does not match motion assets');
        const tracks = hasBody ? maidTracks : conversationTracks.some(name => motions?.[name]) ? [...originalMaidTracks,...conversationTracks] : originalMaidTracks;
        await Promise.all(tracks.map(async (name) => {
            const file = motions?.[name]?.[0]?.File;
            const longIdle=livingIdle && name==='Idle';
            if (file !== (longIdle ? 'LivingIdle.motion3.json' : name + '.motion3.json'))
                throw Error('Missing interaction clip: ' + name);
            const { Meta, Curves } = cache ? cache.get(file) :
                await readLive2DResource(new URL(file, modelUrl), 'Interaction clip', r => r.json());
            const length = Meta.Duration * 60;
            const expected=longIdle?idleIds:bodyTracks.includes(name)?new Set([...ids,...bodyIds]):ids;
            if (Meta.Fps !== 60 || !Number.isInteger(length) || length < 1 ||
                (longIdle ? length!==3000 || Meta.Loop!==true : length>720) ||
                Curves.length !== expected.size || new Set(Curves.map(c => c.Id)).size !== expected.size)
                throw Error('Invalid interaction tracks: ' + name);
            const curves = Curves.map(({ Id, Segments, packed }) => {
                if (!expected.has(Id) || !parameters.has(Id) ||
                    (cache ? packed?.length !== length+1 : Segments.length !== length * 3 + 2 || Segments[0] !== 0))
                    throw Error('Invalid interaction channel: ' + name);
                const samples = cache ? packed : new Float32Array(length + 1);
                const idx=parameters.get(Id);
                if (!cache) for (let i = 0; i <= length; i++) {
                    if ((i && Segments[3 * i - 1] !== 0) || !Number.isFinite(Segments[3 * i]) ||
                        Math.abs(Segments[3 * i] - i / 60) > 1e-6 || !Number.isFinite(Segments[3 * i + 1]) || Math.abs(Segments[3 * i + 1]) > 180)
                        throw Error('Invalid interaction key: ' + name);
                    samples[i] = Segments[3 * i + 1];
                }
                if (longIdle) for (let i = 0; i <= length; i++) {
                    if(samples[i]<bounds.minimumValues[idx]-.00001 || samples[i]>bounds.maximumValues[idx]+.00001)
                        throw Error('Living idle sample exceeds model limits: '+Id);
                }
                if(longIdle && Math.abs(samples[0]-samples[length])>1e-6)throw Error('Open idle loop: '+Id);
                const lag = Id.startsWith('ParamWrist') ? .085 : Id.startsWith('ParamElbow') ? .04 : 0;
                const span = /Eye|Brow|Mouth/.test(Id) ? .19 : /Shoulder|Elbow|Wrist/.test(Id) ? .55 : .44;
                return { Id, samples, lag, span };
            });
            // Released tracks have no body keys. Explicit neutral destinations
            // let an interrupted bow come back through the normal transition.
            if(hasBody && expected===ids){
                const zero=new Float32Array(length+1);
                for(const Id of bodyIds)curves.push({Id,samples:zero,lag:0,span:.44});
            }
            if(livingIdle && !longIdle){
                // A cue or speech can interrupt the fold. Blend its extra hand
                // channels back to model rest through the ordinary cue fade.
                for(const Id of livingIdleIds){
                    const rest=bounds.defaultValues[parameters.get(Id)];
                    curves.push({Id,samples:new Float32Array(length+1).fill(rest),lag:0,span:.44});
                }
            }
            clips.set(name, { duration: Meta.Duration, curves });
        }));
        return new MaidPerformance(clips);
    }
    constructor(clips) {
        this.clips = clips;
        this.name = 'Idle';
        this.owner = 'idle';
        this.t = 0;
        this.clock = 0;
        this.pose = {};
        this.bodyVelocity = {};
        this.gaze = [0, 0];
        this.target = [0, 0];
        this.focus = 0;
        this.attention = 0;
        this.last = performance.now();
        this.closed = false;
    }
    playDirected(performance, intensity, emotion, armSpan, armDetail, beat) {
        if (this.maid && beat) {
            const segment = beat.sequence && this.maid.segment(beat.sequence, beat.beat, beat);
            if (segment && (beat.beat === 0 || (this.directed === segment.score &&
                this.sequenceBeat + 1 === beat.beat && this.holdAt != null))) {
                if (beat.beat === 0) this.play('Listen', 'cue', null, null, segment.score);
                // Subsequent gestures may only start at their real audio onset.
                // Do not jump over intervening frames if audio is very short.
                this.sequenceBeat = beat.beat;
                this.authoredFace = segment.emotion;
                this.holdAt = segment.end;
                this.rate = segment.end && armSpan > 0 ?
                    Math.max(.65, Math.min(1.15, (segment.end - this.t) / armSpan)) : 1;
                return true;
            }
            const take = this.maid.directed(beat);
            if (take) {
                this.play('Listen', 'cue', null, null, take);
                return true;
            }
        }
        const prior = this.directed;
        const previous = prior?.linked && !this.cheekExit && this.t >= prior.peak &&
            this.t < prior.seconds * .87 ? prior.acting : undefined;
        const score = composePerformance(this.clips, performance, intensity, this.joined, emotion, armSpan, previous, armDetail);
        return score && this.play('Listen', 'cue', null, null, this.maid ? fitFootwork(score) : score);
    }
    play(action, owner = 'cue', accent, side, score = null, { interrupted = false } = {}) {
        const aliases = this.clips.has('FarewellWave') ? maidAliases : originalCatalog.aliases;
        const name = aliases.get(String(action).trim().toLowerCase());
        if (!this.clips.has(name))
            return false;
        // A new chunk of audio is not a request for the generic Speak arm sweep.
        const voiceOnly = name === 'Speak' && owner === 'speech' && this.gesture;
        const clip = !score && !accent ? this.maid?.clip(voiceOnly ? 'Idle' : name) : null;
        if (name !== 'Idle') score ??= clip;
        this.from = { ...this.pose };
        this.carry = { ...this.bodyVelocity };
        this.cutTime = this.clock;
        this.fromPaws = this.pawsWeight || 0;
        this.settling = !!this.directed && (name === 'Idle' || name === 'Speak');
        const takeArms = this.maid && owner === 'cue' && score?.armMode;
        if (this.gesture && takeArms) this.cheekExit = null;
        if (!this.cheekExit && this.gesture) {
            if (interrupted || !(name === 'Idle' || voiceOnly || score?.faceOnly || takeArms)) {
                this.gesture = new GestureLayer(null, this.gesture);
                this.cheekExit = () => !!this.gesture;
                this.cheekExit.wrists = true;
            }
        } else if (this.directed && !this.cheekExit) {
            const old = this.directed.illustrated;
            const moving = !old || old.wrists || old.windows || this.directed.grip || this.directed.folded ||
                this.pose.ParamTouchHideL || this.pose.ParamTouchHideR;
            if (moving) {
                this.cheekExit = releaseBoard(this.directed, this.petCurves, this.t, this.clock,
                    old || score?.illustrated ? null : score, this.holdAt);
                if (old && this.cheekExit) this.outgoing = { directed: this.directed, t: this.t };
            }
        }
        this.rate = 1;
        this.sequenceBeat = this.holdAt = null;
        this.authoredFace = score?.face;
        if (isBoard(this.accent) && !this.cheekExit) this.cheekExit = boardExit(this.accent,this.petCurves,this.t,this.clock);
        if (this.accent === 'faceFrame' && !this.cheekExit) this.cheekExit = cheekExit(this.petCurves, this.t, this.clock);
        if (takeArms && !this.cheekExit) this.gesture = new GestureLayer(score, this.gesture);
        if (this.cheekExit) {
            // The exit owns these outgoing channels, not the generic fade.
            for (const id of Object.keys(this.from)) {
                if (/^Param(Arc|Touch|ArmFront|StageBehind$)/.test(id) ||
                    (this.directed?.folded && /^Param(Fold|Curl)[LR]$/.test(id))) this.from[id] = 0;
            }
        }
        this.accent = accent;
        this.directed = score;
        this.petCurves = score?.curves ?? clip?.curves ?? (accent ? petCurves(this.clips.get(name), accent, side) : null);
        this.reach = !!score || usesReach(accent);
        this.directGaze = !!score || isBoard(accent) || Object.hasOwn(touchScores, accent) ||

            ['peekAway', 'peek', 'sparkle', 'toe', 'highFive', 'showSkirt'].includes(accent);
        // Only return the extra channels the incoming motion no longer owns.
        // Optional ink IDs are absent from older models. Never crossfade an
        // atlas index: 16 -> 0 would flash all fifteen intervening hands.
        const releases=Object.keys(touchRelease);
        if(this.joined)releases.push('ParamTouchInkL','ParamTouchInkR','ParamTouchJoinedL','ParamTouchJoinedR');
        this.returnTouch = releases.filter(id => this.from[id] !== undefined &&
            !this.petCurves?.some(curve => curve.Id === id));
        this.t = 0;
        this.name = name;
        this.owner = name === 'Idle' ? 'idle' : owner;
        this.closed = false;
        return true;
    }
    closeMouth() {
        this.closed = true;
        this.pose.ParamMouthOpenY = 0;
        if (this.from)
            this.from.ParamMouthOpenY = 0;
    }
    step(now, set, speaking) {
        const dt = Math.min(.1, Math.max(0, (now - this.last) / 1000));
        this.last = now;
        this.clock += dt;
        if (!this.cheekExit || (this.owner !== 'touch' && !this.directed)) {
            this.t += dt * (this.rate ?? 1);
        }
        else if (this.directed && this.cheekExit.leadTime)
            this.t = this.cheekExit.leadTime(this.clock, this.directed);
        if (this.holdAt != null) this.t = Math.min(this.t, this.holdAt);
        const current = this.clips.get(this.name);
        if (this.t >= (this.directed?.seconds ?? current.duration)) {
            if (this.directed && speaking) this.play('Speak', 'speech');
            else if (this.name === 'Idle')
                this.t %= current.duration;
            else
                this.play('Idle');
        }
        const frame = this.t * 60, i = Math.floor(frame), u = frame - i;
        this.attention = Math.max(0, this.attention - dt);
        this.focus += ((this.attention > 0 && !this.directGaze ? 1 : 0) - this.focus) * (1 - Math.exp(-dt / (this.attention > 0 ? .12 : .35)));
        if (this.returnTouch?.length) {
            for (let j = this.returnTouch.length - 1; j >= 0; j--) {
                const id = this.returnTouch[j];
                const weight = this.joined && switchArt(id) ? 0 : 1 - smooth(this.t / touchRelease[id]);
                this.pose[id] = this.from[id] * weight;
                set(id, this.pose[id]);
                if (!weight) {
                    delete this.pose[id];
                    this.returnTouch.splice(j, 1);
                }
            }
        }
        for (const { Id, samples, lag, span } of this.petCurves || this.clips.get(this.name).curves) {
            let v = samples[i] + (samples[Math.min(i + 1, samples.length - 1)] - samples[i]) * u;
            if (this.reach && switchArt(Id)) v = samples[i];
            if (this.accent && !this.petCurves) v = petAccent(this.accent, this.t, Id, v);
            if (this.from?.[Id] !== undefined && !(this.joined && switchArt(Id))) {
                const blend = this.settling && !/Eye|Brow|Mouth/.test(Id) ? Math.max(span, .55) : span;
                v = this.from[Id] + (v - this.from[Id]) * smooth((this.t - lag) / blend);
                if (this.carry[Id]) {
                    // Preserve the outgoing head/torso velocity even on a second cut.
                    const age = this.clock - this.cutTime;
                    v += this.carry[Id] * age * (1 - clamp(age / Math.min(.24, blend))) ** 2;
                }
            }
            if (Id === 'ParamMouthOpenY' && (speaking || this.closed || this.name === 'Speak'))
                v = 0;
            if (Id === 'ParamBreath' && this.name!=='Yawn')
                v = (1 - Math.cos(this.clock * 1.51 + .21 * Math.sin(this.clock * .87))) * .46;
            const pose = this.scheduledPose;
            if (pose && this.name === 'Idle') {
                if (Id === 'ParamLean')
                    v += pose.roll * pose.bodyWeight * 57.3;
                if (Id === 'ParamAilisAngleZ')
                    v += pose.headRoll * pose.headWeight * 57.3;
                if (Id === 'ParamEyeBallX')
                    v += pose.gaze.yaw * 8;
                if (Id === 'ParamEyeBallY')
                    v -= pose.gaze.pitch * 8;
                if (Id === 'ParamShoulderL' || Id === 'ParamShoulderR')
                    v += pose.speechPulse * pose.bodyWeight * pose.speechWeight * .3;
            }
            if (bodyChannels.has(Id) && dt > 0 && this.pose[Id] !== undefined)
                this.bodyVelocity[Id] = (v - this.pose[Id]) / dt;
            this.pose[Id] = v;
            if (Id === 'ParamEyeBallX' || Id === 'ParamEyeBallY') {
                const j = Id === 'ParamEyeBallX' ? 0 : 1;
                this.gaze[j] += (this.target[j] - this.gaze[j]) * (1 - Math.exp(-dt / .075));
                v += (this.gaze[j] - v) * this.focus * .89;
            }
            set(Id, Id.startsWith('ParamArmFront') ? (v>=.5 ? 1 : 0) : v);
        }
        if (this.gesture && !this.gesture.step(dt, this.pose, set, this.directed)) this.gesture = null;
        if (this.cheekExit) {
            if (!this.cheekExit(this.clock, this.pose, set, this.directed)) {
                this.cheekExit = this.outgoing = null;
                // A touch or grip may have owned the incoming cue's first frames.
                if (this.maid && this.owner === 'cue' && this.directed?.armMode && !this.gesture)
                    this.gesture = new GestureLayer(this.directed);
            } else if (this.outgoing) this.outgoing.t = this.cheekExit.sampleTime;
        }
        if (this.accent === 'paws' || this.fromPaws) {
            const goal = this.accent === 'paws' ? 1 : 0;
            this.pawsWeight = this.fromPaws + (goal - this.fromPaws) * smooth(this.t / .44);
            if (this.pawsWeight) bendPaws(this.pose, this.pawsWeight, set);
            if (this.t >= .44) this.fromPaws = 0;
        }
        if (this.contact && !speaking) {
            const { name, side, start } = this.contact;
            const t = this.clock - start;
            if (t >= .48) this.contact = null;
            else {
                const toward = side === 'L' ? -1 : 1;
                const w = smooth(t / .085) * (1 - smooth((t - .21) / .27));
                const high = name === 'hair', face = name === 'face';
                const gazeY = high ? .69 : face ? .08 : name === 'hand' ? -.43 : -.7;
                // Work on the output only: snapshots for a new motion must
                // not retain the temporary wink or override a speech cue.
                set('ParamEyeBallX', this.pose.ParamEyeBallX * (1 - w) + toward * (high ? .22 : .58) * w);
                set('ParamEyeBallY', this.pose.ParamEyeBallY * (1 - w) + gazeY * w);
                if (high || face) {
                    for (const sideId of ['L', 'R']) {
                        const id = 'ParamEye' + sideId + 'Open';
                        const close = high ? .73 : sideId !== side ? .94 : .16;
                        set(id, this.pose[id] * (1 - w * close));
                    }
                }
            }
        }
        if (this.t > .64)
            this.from = null;
    }
}
// In the pinned Pixi bridge renderLive2D unbinds the VAO before drawing
// and resets state and textures afterwards. Only on our exclusive root canvas
// can Cubism skip its additional shared-context save/restore (GPU readbacks).
// Use a separate VAO so the shader's attributes never leak into Pixi's VAO.
function useDedicatedCanvas(app, model) {
    const renderer = model.internalModel.renderer;
    const gl = app.renderer.gl;
    if (!gl?.createVertexArray || !renderer?.drawModel || !renderer.doDrawModel) return;
    const original = renderer.drawModel;
    const drawMesh = renderer.drawMeshWebGL;
    let vao, meshes;
    const flush = () => meshes?.flush(vao);
    renderer[r12FlushMeshes] = flush;
    const preDraw = renderer.preDraw;
    if (preDraw) renderer.preDraw = function(...args) {
        flush();
        return preDraw.apply(this, args);
    };
    const lost = () => { vao = null; meshes = undefined; };
    app.canvas.addEventListener('webglcontextlost', lost);
    renderer.drawMeshWebGL = function(core, id) {
        // Effects, masks, shared stages and nonstandard blending use the SDK.
        if (this[r12StageVao] && this.gl === gl && core === model.internalModel.coreModel &&
            !this.isGeneratingMask() && !this.getClippingContextBufferForDraw() &&
            !core.getDrawableBlendMode(id) && this.isPremultipliedAlpha()) {
            if (meshes === undefined) meshes = createR12MeshCache(gl);
            if (meshes?.draw(this, core, id)) return;
        }
        flush();
        return drawMesh.call(this, core, id);
    };
    renderer.drawModel = function () {
        if (this.gl !== gl || !app.renderer.renderTarget?.renderTarget?.isRoot ||
            app.stage.children.length !== 1 || app.stage.children[0] !== model ||
            model.children.length || model.effects?.length || app.stage.effects?.length) {
            return original.call(this);
        }
        vao ??= gl.createVertexArray();
        if (!vao) return original.call(this);
        gl.bindVertexArray(vao);
        try {
            this[r12StageVao] = vao;
            this.doDrawModel();
        } finally {
            flush();
            this[r12StageVao] = null;
            gl.bindVertexArray(null);
            gl.bindBuffer(gl.ARRAY_BUFFER, null);
            gl.activeTexture(gl.TEXTURE0);
        }
    };
    return () => {
        renderer.drawModel = original;
        renderer.drawMeshWebGL = drawMesh;
        if (preDraw) renderer.preDraw = preDraw;
        delete renderer[r12FlushMeshes];
        meshes?.dispose();
        app.canvas.removeEventListener('webglcontextlost', lost);
        if (vao) gl.deleteVertexArray(vao);
    };
}

export class Live2DModelSystem {
    constructor({ character = {}, dedicatedCanvas = false } = {}) {
        this.character = character;
        this.dedicatedCanvas = dedicatedCanvas;
        this.kind = 'live2d';
        this.isModelLoaded = false;
        this.isSpeaking = false;
        this.useExternalLipSync = false;
        this.externalLipSyncValue = 0;
        this.currentSurfaceState = null;
        this.expression = null;
        this.expressionSequence = 0;
        this.expressionCache = new Map();
        this.debug = { frames: 0, mouth: 0, blinks: 0, expression: '', motion: 'Idle' };
        this.disposed = false;
    }
    async init(containerId) {
        this.container = document.getElementById(containerId);
        if (!this.container)
            throw new Error('Live2D canvas container missing');
        this.vendor = await getVendor(this.character.live2dRuntime || {});
        this.app = new this.vendor.Application();
        await this.app.init({
            // DesktopR12's two hosts start their ticker after mounting and
            // checking visibility. Do not render the unrigged model mid-load.
            autoStart: !this.dedicatedCanvas,
            width: Math.max(1, this.container.clientWidth), height: Math.max(1, this.container.clientHeight),
            backgroundAlpha: 0, antialias: true, autoDensity: true,
            resolution: Math.min(2, window.devicePixelRatio || 1), preference: 'webgl', preserveDrawingBuffer: true
        });
        this.app.ticker.maxFPS = 30;
        this.container.appendChild(this.app.canvas);
        this.resizeObserver = new ResizeObserver(() => this.layout());
        this.resizeObserver.observe(this.container);
        this.pointerMove = event => this.handleCursorPoint({ x: event.clientX, y: event.clientY });
        this.pointerLeave = () => this.model?.internalModel?.focusController?.focus(0, 0);
        this.container.addEventListener('pointermove', this.pointerMove);
        this.container.addEventListener('pointerleave', this.pointerLeave);
    }
    async loadModel() {
        this.definition = await readLive2DResource(this.character.modelUrl, 'Live2D model', r => r.json());
        this.lipSyncSettings = normalizeLive2DLipSync(this.definition.AilisLipSync);
        this.validateReferences(this.definition.FileReferences);
        const managedMotions = this.definition.AilisPerformance === 'silver-maid-05';
        // autoUpdate only disables the shared ticker. Cubism still starts Idle
        // during render if it sees a motion group. Give it a render-only copy;
        // MaidPerformance owns the original tracks, including the 50 s idle.
        const modelSource = managedMotions ? {
            ...this.definition,
            url: this.character.modelUrl,
            FileReferences: { ...this.definition.FileReferences, Motions: {} }
        } : this.character.modelUrl;
        this.model = await this.vendor.Live2DModel.from(modelSource, {
            autoUpdate: false, autoHitTest: false, autoFocus: false,
            eyeBlink: false, textureOptions: { lod: 'full' }
        });
        if (this.disposed) {
            this.model.destroy();
            return;
        }
        this.app.stage.addChild(this.model);
        const internal = this.model.internalModel;
        this.intrinsic = { width: internal.originalWidth || this.model.width, height: internal.originalHeight || this.model.height };
        // The pinned engine calls save -> Cubism update -> load each frame.
        // Overlay AFTER saving, so neither expression nor audio accumulates in
        // the next frame's baseline. Restoring before drawing would erase it.
        this.core = internal.coreModel;
        this.originalSave = this.core.saveParameters;
        this.core.saveParameters = (...args) => {
            this.originalSave.apply(this.core, args);
            this.writeFrame(performance.now());
        };
        this.parameterIds = Array.from(this.core._model.parameters.ids);
        this.parameters = new Map(this.parameterIds.map((id, i) => [id, i]));
        if (managedMotions) {
            const cache = await loadMotionCache(this.character.motionCacheUrl);
            this.performanceRig = await MaidPerformance.create(this.character.modelUrl, this.definition.FileReferences.Motions, this.parameters,this.core._model.parameters,cache);
            if (this.disposed)
                return;
            this.performanceRig.joined = ['L','R'].every(s => this.parameters.has('ParamTouchInk'+s) &&
                this.parameters.has('ParamTouchJoined'+s));
            this.releaseWrists = attachWristSeams(this.core, this.performanceRig);
            if (this.dedicatedCanvas) {
                this.releaseCanvas = useDedicatedCanvas(this.app, this.model);
                if(this.releaseCanvas)this.releaseJoints = attachJointMaterial(this.app,this.model,this.performanceRig);
            }
            this.connectCharacterRuntime();
            if (this.character.waveHeartUrl && this.releaseCanvas && this.performanceRig.joined) {
                try {
                    this.waveHeart = await attachWaveHeart(this, this.character.waveHeartUrl);
                } catch (error) {
                    console.warn('R12 wave/heart unavailable; using native hands', error);
                }
                if (this.disposed) return;
            }
        }
        if (this.character.connectMaid) {
            try {
                this.outfit = await this.character.connectMaid(this);
            } catch (error) {
                console.warn('[R12] maid attachment unavailable:', error);
            }
            if (this.disposed) return;
        }
        this.nextBlinkAt = performance.now() + 2500;
        this.layout();
        // Drive update with THIS app's bounded ticker, not an unbounded shared
        // ticker; audio writes always happen before this frame is rendered.
        this.updateModel = ticker => {
            if (this.pendingGaze) {
                this.applyCursorPoint(this.pendingGaze);
                this.pendingGaze = null;
            }
            this.model.update(ticker.deltaMS);
        };
        this.app.ticker.add(this.updateModel);
        this.isModelLoaded = true;
        await this.playResolvedAction('Idle');
        console.info('[live2d] character ready: local Cubism model, 30 FPS target, existing TTS adapter');
    }
    connectCharacterRuntime() {
        const rig = this.performanceRig;
        this.characterRuntime = new CharacterRuntime({ driver: {
                getMotionCatalog: () => rig.clips.has('FarewellWave') ? maidCatalogAt(this.currentSurfaceState?.intensity,rig.clips.has('Yawn')) : originalCatalog,
                getAvailableMotions: () => [...rig.clips.keys()],
                getCurrentMotion: () => rig.name === 'Idle' ? 'idle' : rig.name,
                setSurfaceState: surface => { this.currentSurfaceState = surface; },
                applyExpressionMix: (mix, { durationHint }) => {
                    const name = this.currentSurfaceState.emotion;
                    const pending = this.setExpression(name, this.spokenBeatActive ? Infinity : faceDuration[durationHint], mix);
                    this.facePending = pending;
                    void pending.catch(error => console.warn('[live2d] expression:', error.message))
                        .finally(() => { if (this.facePending === pending)
                        this.facePending = null; });
                },
                playMotion: (motion, options) => {
                    if (motion === 'idle' && rig.name === 'Idle') {
                        this.petPerformance?.onIdle();
                        return true;
                    }
                    return rig.play(motion.id || motion, options?.owner);
                }
            } });
        this.currentSurfaceState = this.characterRuntime.currentSurface;
    }
    validateReferences(refs) {
        if (!refs?.Moc)
            throw new Error('Invalid model3.json');
        const paths = [refs.Moc, refs.Physics, refs.Pose, refs.DisplayInfo, ...(refs.Textures || []),
            ...(refs.Expressions || []).map(e => e.File),
            ...Object.values(refs.Motions || {}).flat().flatMap(m => [m.File, m.Sound])].filter(Boolean);
        for (const p of paths) {
            if (typeof p !== 'string' || p.includes('\\') || p.includes('%') || p.split('/').includes('..') || p.startsWith('/') || /^[a-z]+:/i.test(p)) {
                throw new Error('Live2D assets must use relative paths inside the local character pack');
            }
        }
    }
    layout() {
        if (!this.model || !this.intrinsic)
            return;
        const width = Math.max(1, this.container.clientWidth), height = Math.max(1, this.container.clientHeight);
        if (this.app.screen.width !== width || this.app.screen.height !== height)
            this.app.renderer.resize(width, height);
        const scale = Math.min(width / this.intrinsic.width, height / this.intrinsic.height) * 0.94;
        this.model.anchor.set(0.5, 0.5);
        this.model.scale.set(scale);
        this.model.position.set(width / 2, height / 2);
    }
    writeFrame(now) {
        // Sample on the Cubism draw pass, not the preceding animation frame.
        if (this.isSpeaking && this.readAudioMouth) {
            const level = this.readAudioMouth();
            if (level != null) this.setLipSyncValue(level);
        }
        const params = this.core._model.parameters;
        const values = params.values;
        const set = (id, value) => {
            const i = this.parameters.get(id);
            if (i !== undefined)
                values[i] = Math.max(params.minimumValues[i], Math.min(params.maximumValues[i], value));
        };
        if (this.performanceRig) {
            const rig = this.performanceRig;
            rig.scheduledPose = null;
            this.characterRuntime.beginFrame();
            this.characterRuntime.update(finiteRange((now - rig.last) / 1000, 0, 0, .1), {
                currentMotion: rig.name === 'Idle' ? 'idle' : rig.name,
                isSpeaking: this.isSpeaking, lipSyncValue: this.externalLipSyncValue,
                poseSink: pose => { rig.scheduledPose = pose; }
            });
            this.petPerformance?.update();
            this.performanceRig.step(now, set, this.isSpeaking);
            if (rig.owner === 'idle' && !this.isSpeaking && !this.expression &&
                !this.facePending && this.replyActive)
                this.restSurface();
            this.debug.motion = this.performanceRig.name;
        }
        const expression = this.expression;
        // A studio take already animates its own eyes, brows and lip corners.
        // Still honor an explicitly different emotion and the live audio mouth.
        const authored = this.performanceRig?.authoredFace;
        if (expression && now >= expression.until) {
            this.expression = null;
            this.debug.expression = '';
        } else if (expression && (!authored || authored !== expression.name)) {
            for (const [id, transform] of sampleLive2DExpression(expression, now)) {
                const i = this.parameters.get(id);
                if (i !== undefined)
                    set(id, values[i] * transform.scale + transform.offset);
            }
        }
        const elapsed = now - this.nextBlinkAt;
        if (!this.performanceRig && elapsed >= 0) {
            if (elapsed < 230) {
                const openness = elapsed < 90 ? 1 - elapsed / 90 : Math.max(0, (elapsed - 110) / 120);
                for (const id of ['ParamEyeLOpen', 'ParamEyeROpen']) {
                    const i = this.parameters.get(id);
                    if (i !== undefined)
                        set(id, values[i] * openness);
                }
            }
            else {
                this.nextBlinkAt = now + 2500 + Math.random() * 2000;
                this.debug.blinks++;
            }
        }
        // Without audio evidence keep the mouth closed; never invent rapid beats.
        this.waveHeart?.frame();
        const mouth = this.isSpeaking && this.useExternalLipSync ? this.externalLipSyncValue : 0;
        // Real speech owns the mouth. At rest the author's idle/motion owns it.
        if (this.isSpeaking || this.resetMouth)
            set('ParamMouthOpenY', mouth);
        this.resetMouth = false;
        this.debug.mouth = mouth;
        this.debug.frames++;
    }
    async readExpression(name) {
        const entry = this.definition?.FileReferences?.Expressions?.find(e => e.Name === name);
        if (!entry)
            return false;
        if (!this.expressionCache.has(name)) {
            const data = await readLive2DResource(new URL(entry.File, this.character.modelUrl), 'Live2D expression', r => r.json(), 10000);
            if (!Array.isArray(data.Parameters) || data.Parameters.length > 512)
                throw new Error('Invalid Live2D expression');
            if (data.Parameters.some(p => typeof p.Id !== 'string' || !Number.isFinite(p.Value)
                || (p.Blend !== undefined && !['Add', 'Multiply', 'Overwrite'].includes(p.Blend))))
                throw new Error('Invalid Live2D expression parameter');
            this.expressionCache.set(name, { parameters: data.Parameters,
                fadeIn: fadeSeconds(data.FadeInTime), fadeOut: fadeSeconds(data.FadeOutTime) });
        }
        return this.expressionCache.get(name);
    }
    async setExpression(name, durationMs = 5000, mix = null) {
        const sequence = ++this.expressionSequence;
        if (!name || name === 'neutral' || name === 'relaxed') {
            this.releaseExpression();
            return true;
        }
        const primary = await this.readExpression(name);
        if (sequence !== this.expressionSequence || this.disposed)
            return false;
        if (!primary) {
            this.releaseExpression();
            return false;
        }
        let parameters = primary.parameters;
        if (mix) {
            // Keep the authored face, then blend the runtime's secondary shapes.
            const strength = clamp(.48 + .5 * this.currentSurfaceState.intensity + .32 * (mix[name] || 0));
            const layers = await Promise.all(Object.entries(mix)
                .filter(([key]) => key !== name && key !== 'relaxed')
                .map(async ([key, weight]) => {
                const w = clamp(weight);
                if (key === 'blink' || key === 'blinkRight') {
                    return (key === 'blink' ? ['L', 'R'] : ['R']).map(side => ({ Id: 'ParamEye' + side + 'Open', Blend: 'Multiply', Value: 1 - w }));
                }
                const secondary = await this.readExpression(key);
                return secondary ? weightedFace(secondary.parameters, w) : [];
            }));
            if (sequence !== this.expressionSequence || this.disposed)
                return false;
            parameters = [...weightedFace(primary.parameters, strength), ...layers.flat()];
        }
        const start = performance.now();
        this.expression = { ...primary, name, parameters,
            from: sampleLive2DExpression(this.expression, start), previousFadeOut: this.expression?.releaseSeconds ?? this.expression?.fadeOut ?? 1,
            start, until: durationMs === Infinity ? Infinity : start + finiteRange(durationMs, 5000, 200, 10000) };
        this.debug.expression = name;
        return true;
    }
    releaseExpression(now = performance.now()) {
        if (this.expression?.releasing)
            return;
        // Snapshot transforms, not pixels or a recursively growing motion stack.
        const from = sampleLive2DExpression(this.expression, now);
        const fadeOut = this.expression?.fadeOut ?? 1;
        this.expression = from.size && fadeOut > 0 ? { parameters: [], from, start: now, releasing: true, releaseSeconds: fadeOut,
            until: now + fadeOut * 1000, fadeIn: 0, fadeOut: 0, previousFadeOut: fadeOut } : null;
        this.debug.expression = '';
    }
    applyPersonaSurfacePayload(payload, context = {}) {
        if (this.characterRuntime) {
            const input = payload.personaSurface || payload.persona_surface || payload.persona_output ||
                payload.personaOutput || payload.surface || payload;
            if (input.source === 'r12-spoken-end') {
                if (this.spokenBeatActive) {
                    this.spokenBeatActive = false;
                    ++this.expressionSequence;
                    this.releaseExpression();
                    if (input.interrupted) this.finishAvatarSpeech(true);
                    else if (this.performanceRig.holdAt != null) this.performanceRig.play('Idle');
                }
                return this.currentSurfaceState;
            }
            this.petPerformance?.cancel();
            this.spokenBeatActive = input.source === 'r12-spoken-beat';
            const action = payload.action || input.action;
            const gesture = input.gestureIntent || input.gesture_intent || payload.gestureIntent || payload.gesture_intent;
            // A new reply must not inherit an old action or derive one from Markdown.
            const surface = { ...input, text: '', displayText: '', action,
                expression: input.expression || payload.expression,
                gestureIntent: gesture || (action ? undefined : 'none'),
                taskState: input.taskState || input.task_state || 'speaking' };
            this.replyActive = true;
            const allow = Boolean(context.allowExpressiveMotion && (action || (gesture && gesture !== 'none')));
            const result = this.characterRuntime.applyPayload({ surface }, {
                ...context, replaceSurface: true, allowExpressiveMotion: allow,
                allowLegacyActionMotion: allow && Boolean(action), motionOwner: 'cue'
            });
            if (this.spokenBeatActive && context.allowExpressiveMotion && !action && input.performance) {
                const rig = this.performanceRig, previous = rig.directed, previousTime = rig.t;
                if (rig.playDirected(input.performance, input.intensity, input.emotion, input.armSpan, input.armDetail, input)) {
                    this.waveHeart?.cue(previous, previousTime, rig.directed, input.waveHeart, input.armSpan);
                    return result.surface;
                }
            }
            if (this.spokenBeatActive && !action && !input.performance && !result.playedMotion) {
                const face = this.performanceRig.maid?.face(input.emotion);
                if (face && this.performanceRig.play('Listen', 'cue', null, null, face)) return result.surface;
            }
            if (!result.playedMotion && this.performanceRig.owner === 'activity')
                this.performanceRig.play('Idle');
            if (this.spokenBeatActive && !action && this.performanceRig.owner === 'cue')
                this.performanceRig.play(this.isSpeaking ? 'Speak' : 'Idle', 'speech');
            return result.surface;
        }
        const surface = createPersonaSurfaceFromPayload(payload, context);
        this.currentSurfaceState = surface;
        // New packs use semantic names; keep the original whale pack's names
        // working as well. Never leave the previous face for an unsupported one.
        const names = this.definition?.FileReferences?.Expressions || [];
        const expression = [surface.emotion, WHALE_EMOTIONS[surface.emotion]]
            .find(name => name && names.some(entry => entry.Name === name)) || '';
        void this.setExpression(expression).catch(error => console.warn('[live2d] expression:', error.message));
        // No keyword inference and no pretending a missing dance clip exists.
        const explicitSurface = payload.personaSurface || payload.persona_surface || payload.persona_output || payload.personaOutput || payload.surface;
        const action = payload.action || explicitSurface?.action || explicitSurface?.gestureIntent ||
            explicitSurface?.gesture_intent || payload.gestureIntent || payload.gesture_intent;
        if (context?.allowExpressiveMotion && action)
            void this.playResolvedAction(action)
                .catch(error => console.warn('[live2d] motion:', error.message));
        return surface;
    }
    restSurface() {
        this.replyActive = false;
        this.characterRuntime.setSurfaceState({ taskState: 'idle', emotion: 'relaxed', gestureIntent: 'none',
            source: 'live2d-idle' }, { replace: true });
    }
    setAvatarActivity(state) {
        if (this.isSpeaking || !this.characterRuntime)
            return;
        if (state === 'idle') {
            if (this.petPerformance?.active) return;
            if (!this.replyActive) {
                ++this.expressionSequence;
                this.releaseExpression();
                this.restSurface();
                if (this.performanceRig.owner === 'activity')
                    this.performanceRig.play('Idle');
            }
            return;
        }
        if (state !== 'listening' && state !== 'thinking')
            return;
        this.petPerformance?.cancel();
        this.replyActive = false;
        this.characterRuntime.applyPayload({ surface: { taskState: state, gestureIntent: state,
                emotion: state === 'thinking' ? 'thinking' : 'relaxed', source: 'live2d-input' } }, { replaceSurface: true, allowExpressiveMotion: true, motionOwner: 'activity' });
    }
    async playResolvedAction(name) {
        this.petPerformance?.cancel();
        if (this.performanceRig)
            return this.performanceRig.play(name);
        const motions = this.definition?.FileReferences?.Motions || {};
        const group = name === 'idle' ? 'Idle' : name === 'wave' && !motions.wave && motions.greeting ? 'greeting' : name;
        if (!this.definition?.FileReferences?.Motions?.[group]?.length || !this.model)
            return false;
        const result = await this.model.motion(group, 0, group === 'Idle' ? this.vendor.MotionPriority.IDLE : this.vendor.MotionPriority.FORCE, { loop: group === 'Idle' });
        this.debug.motion = group;
        return result !== false;
    }
    handleCursorPoint(point) {
        if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y))
            return;
        // Pointer and desktop IPC samples can both arrive within one frame.
        // Defer only the eye target, not window movement or click hit testing.
        if (this.performanceRig) this.pendingGaze = point;
        else this.applyCursorPoint(point);
    }
    applyCursorPoint(point) {
        const bounds = this.getAvatarHitTestBounds();
        if (!bounds)
            return;
        // Same normalized, distance-preserving focus as the upstream project.
        const x = Math.max(-1, Math.min(1, (point.x - bounds.centerX) / (bounds.width / 2)));
        const y = Math.max(-1, Math.min(1, (point.y - bounds.centerY) / (bounds.height / 2)));
        if (this.performanceRig) {
            this.performanceRig.target = [x, Math.max(-.73, Math.min(.73, -y - .72))];
            this.performanceRig.attention = 1.55;
            return;
        }
        this.model.internalModel.focusController?.focus(x, -y);
    }
    getAvatarHitTestBounds() {
        if (!this.model)
            return null;
        const b = this.model.getBounds();
        const rect = this.container.getBoundingClientRect();
        const left = rect.left + b.x, top = rect.top + b.y;
        return { left, top, right: left + b.width, bottom: top + b.height, width: b.width, height: b.height,
            centerX: left + b.width / 2, centerY: top + b.height / 2, source: 'live2d' };
    }
    beginSpeechMotion() {
        if (!this.characterRuntime)
            return;
        this.petPerformance?.cancel();
        if (!this.replyActive)
            this.characterRuntime.setSurfaceState({ taskState: 'speaking', emotion: 'relaxed',
                gestureIntent: 'none', source: 'live2d-audio' }, { replace: true });
        if (['idle', 'activity'].includes(this.performanceRig.owner))
            this.performanceRig.play('Speak', 'speech');
    }
    createAudioLipSyncTrack(buffer) {
        return createMouthTrack(buffer, this.lipSyncSettings);
    }
    startAudioDrivenSpeech(readAudioMouth = null) {
        this.readAudioMouth = readAudioMouth;
        this.isSpeaking = true;
        this.useExternalLipSync = true;
        this.externalLipSyncValue = 0;
        this.beginSpeechMotion();
    }
    updateAudioLipSync(rms, deltaSeconds) {
        this.setLipSyncValue(stepLive2DMouth(this.externalLipSyncValue, rms, deltaSeconds, this.lipSyncSettings));
    }
    startFallbackSpeech() { this.readAudioMouth = null; this.isSpeaking = true; this.useExternalLipSync = false; this.beginSpeechMotion(); }
    setLipSyncValue(value) {
        this.isSpeaking = true;
        this.useExternalLipSync = true;
        this.externalLipSyncValue = clamp(value);
        if (this.characterRuntime)
            publishCompanionMouth(this.externalLipSyncValue);
    }
    stopSpeaking() {
        this.readAudioMouth = null;
        if (this.isSpeaking && this.characterRuntime) {
            publishCompanionMouth(0);
            this.performanceRig.closeMouth();
            if (this.performanceRig.owner === 'speech')
                this.performanceRig.play('Idle');
            if (!this.replyActive)
                this.restSurface();
        }
        this.isSpeaking = false;
        this.externalLipSyncValue = 0;
        this.resetMouth = true;
    }
    finishAvatarSpeech(interrupted = false) {
        this.stopSpeaking();
        // A failed audio attempt can end before text-only delivery begins. Let
        // the timed face finish unless the turn was actually cancelled.
        if (this.performanceRig && !interrupted)
            return;
        if (this.characterRuntime && interrupted) {
            this.restSurface();
            if (this.performanceRig.owner !== 'idle' || this.performanceRig.gesture)
                this.performanceRig.play('Idle', 'idle', null, null, null, { interrupted: true });
        }
        ++this.expressionSequence;
        this.releaseExpression();
    }
    applyPreferences() { this.layout(); }
    applyRenderProfile() { return { renderer: 'live2d', supported: false }; }
    dispose() {
        this.disposed = true;
        this.isModelLoaded = false;
        ++this.expressionSequence;
        this.characterRuntime = null;
        this.performanceRig = null;
        this.pendingGaze = null;
        // Undo renderer and mesh wrappers in reverse installation order.
        this.outfit?.dispose();
        this.outfit = null;
        this.waveHeart?.close();
        this.waveHeart = null;
        this.releaseWrists?.();
        this.releaseWrists = null;
        this.releaseJoints?.();
        this.releaseJoints = null;
        this.releaseCanvas?.();
        this.releaseCanvas = null;
        this.resizeObserver?.disconnect();
        this.container?.removeEventListener('pointermove', this.pointerMove);
        this.container?.removeEventListener('pointerleave', this.pointerLeave);
        if (this.core && this.originalSave)
            this.core.saveParameters = this.originalSave;
        if (this.updateModel)
            this.app?.ticker?.remove(this.updateModel);
        if (this.app?.renderer)
            this.app.destroy({ removeView: true }, { children: true, texture: true, textureSource: true, baseTexture: true });
        this.model = null;
        this.app = null;
    }
}
