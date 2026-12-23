import { boards } from './r12-touch-boards.js';
import { encores } from './r12-touch-encores.js';

// Seconds are local cut points in the authored Cubism clips, not wall timers.
// The next beat blends from the actual outgoing pose, including both hands.
const beat = (motion, until, face, accent) => ({ motion, until, face, accent });

export const idleStories = {
    daydream: [beat('Think', 2.6, 'thinking'), beat('Curious', 2.25, 'focused'), beat('Smile', 3.2, 'happy')],
    drowsy: [beat('Sleepy', 2.15, 'tired'), beat('Yawn', 5.18, 'relaxed'), beat('Agree', 2.14, 'shy')],
    hello: [beat('Listen', 2.3, 'relaxed'), beat('FarewellWave', 2.9, 'happy'), beat('Wink', 2.55, 'shy')],
    delight: [beat('Surprise', 1.22, 'surprised'), beat('SoftCheer', 2.6, 'victory'), beat('WarmThanks', 3.2, 'happy')],
    rhythm: [beat('Listen', 3.81, 'happy', 'rhythm'), beat('SoftCheer', 2.14, 'victory'), beat('Agree', 1.83, 'happy')],
    stretch: [beat('Sleepy', 1.9, 'tired'), beat('Welcome', 3.65, 'relaxed', 'stretch'), beat('Smile', 2.64, 'happy')],
    search: [beat('CompareSides', 4.12, 'focused'), beat('Think', 1.87, 'thinking'), beat('Agree', 2.15, 'happy')],
    mischief: [beat('Decline', 2.25, 'shy', 'peekAway'), beat('Wink', 2.32, 'happy'), beat('WarmThanks', 2.85, 'shy')]
};

export const tapStories = {
    hair: [beat('Agree', 1.48, 'shy', 'nuzzle'), beat('Smile', 2.3, 'love')],
    clip: [beat('SoftCheer', 1.86, 'victory', 'bounce'), beat('Wink', 2.15, 'happy')],
    face: [beat('Surprise', 1.02, 'surprised'), beat('Wink', 2.25, 'shy')],
    hand: [beat('FarewellWave', 2.58, 'happy', 'wave'), beat('Agree', 1.63, 'happy')],
    ribbon: [beat('WarmThanks', 2.57, 'shy'), beat('Smile', 2.1, 'comforting')],
    dress: [beat('Curious', 1.88, 'thinking'), beat('SoftCheer', 2.18, 'happy', 'bounce')],
    shoes: [beat('Agree', 1.45, 'focused', 'peek'), beat('Curious', 2.27, 'shy')]
};

export const repeatTaps = {
    hair: [beat('Listen', 2.32, 'love', 'cuddle'), beat('Curious', 2.18, 'shy')],
    clip: [beat('Listen', 2.26, 'happy', 'sparkle'), beat('Agree', 1.72, 'victory')],
    face: [beat('Decline', 2.29, 'shy', 'peekAway'), beat('Smile', 2.33, 'happy')],
    hand: [beat('Listen', 2.16, 'happy', 'highFive'), beat('SoftCheer', 2.22, 'victory')],
    ribbon: [beat('FormalBow', 4.15, 'comforting'), beat('Agree', 1.84, 'shy')],
    dress: [beat('CompareSides', 3.07, 'happy', 'showSkirt'), beat('WarmThanks', 2.63, 'shy')],
    shoes: [beat('Listen', 2.25, 'focused', 'toe'), beat('Smile', 2.23, 'happy')]
};

// A full touch score contains its own anticipation, contact and release.
// Use the neutral listening take for the channels the score does not move.
const touch = (key, seconds, face) => [beat('Listen', seconds, face, key)];
const newTaps = {
    hair: [touch('fluff', 3.92, 'love'), touch('peekOut', 3.63, 'shy'),
        touch('paws', 2.91, 'love'), touch('doze', 3.4, 'shy')],
    face: [touch('cheek', 3.34, 'happy'), touch('pout', 3.66, 'comforting'),
        touch('squint', 2.78, 'happy'), touch('giggle', 3.62, 'happy')],
    hand: [touch('catchPalm', 3.64, 'happy'), touch('ripple', 3.86, 'victory'),
        touch('offer', 3.19, 'comforting'), touch('clasp', 3.48, 'shy')],
    dress: [touch('tidy', 3.97, 'shy'), touch('taDa', 3.88, 'victory'),
        touch('curtsy', 2.96, 'happy'), touch('flourish', 3.53, 'victory')],
    shoes: [touch('balance', 3.64, 'happy'), touch('doubleDip', 3.42, 'love'),
        touch('tickle', 2.79, 'shy'), touch('shuffle', 3.02, 'happy')]
};
export const tapLibrary = Object.fromEntries(Object.keys(tapStories).map(name => {
    const added = (encores[name] || []).map(({ key, until, face }) => touch(key, until, face));
    const featured = boards.filter(b => b.zone === name).map(b => touch(b.key,b.seconds,b.face));
    return [name, [...featured, ...added, ...(newTaps[name] || []), tapStories[name], repeatTaps[name]]];
}));

// The seven new reactions require the opt-in cheek rig. Keep the accepted
// five in the normal desktop build and never mix the two rotations.
const pats=boards.some(b=>b.key==='S1') ? ['S1','S2','S3','S4','S5','S6','S7'] : ['D1','E1','F1','G1','H1'];
export const reviewCycles = {
    ...tapLibrary,
    hair: tapLibrary.hair.filter(([beat]) => pats.includes(beat.accent))
};

// Keep the rehearsal catalogue stable, even when a take is off the live bill.
// Publish both sides together. New lower-body drawings require a contact review.
const released = (zone, keys) => reviewCycles[zone].filter(([beat]) => keys.includes(beat.accent ?? beat.motion));
export const tapCycles = {
    ...reviewCycles,
    shoes: released('shoes', ['D4','E4','F4','G4','H4','B3','windUp','peek',
        'footFlick','tapRush','skate','heelFreeze','doubleDip','tickle','shuffle','toe']),
    dress: released('dress', ['B2','hemCheck','spotlight','encoreBow','taDa','flourish','Curious',
        'frillShake','curtsy','showSkirt'])
};

const replyTaps = new Set(Object.entries(tapCycles).flatMap(([zone, stories]) =>
    stories.filter(([beat]) =>
        boards.some(b => b.zone === zone && b.reply && b.key === beat.accent) ||
        encores[zone]?.some(b => b.reply && b.key === beat.accent))));

function pulse(t, center, radius) {
    const x = Math.abs(t - center) / radius;
    return x < 1 ? .5 + .5 * Math.cos(Math.PI * x) : 0;
}

// Secondary movement uses the same parameter limits and crossfade as the base track.
export function petAccent(kind, t, id, value) {
    if (kind === 'nuzzle') {
        if (id === 'ParamEyeLOpen' || id === 'ParamEyeROpen') return value * (1 - pulse(t, .64, .48));
        if (id === 'ParamAilisAngleZ') return value - 3.8 * pulse(t, .74, .71);
        if (id === 'ParamLean') return value - 1.6 * pulse(t, .84, .62);
        if (id === 'ParamFringeFollow') return value + .28 * pulse(t, .91, .52);
    } else if (kind === 'bounce') {
        if (id === 'ParamLean') return value + 1.4 * pulse(t, .6, .46) - 1.35 * pulse(t, 1.31, .49);
        if (id === 'ParamWeight') return value + .2 * pulse(t, .66, .45) - .21 * pulse(t, 1.4, .44);
        if (id === 'ParamSkirtFollow') return value - .21 * pulse(t, .8, .42) + .22 * pulse(t, 1.51, .34);
    } else if (kind === 'peek') {
        // Keep the eyes open during the nod's usual blink so the glance reads.
        if (id === 'ParamEyeLOpen' || id === 'ParamEyeROpen') return Math.max(value, .9 * pulse(t, .72, .72));
        if (id === 'ParamAilisAngleY') return value - 3 * pulse(t, .75, .64);
        if (id === 'ParamAilisAngleZ') return value + 2.4 * pulse(t, .8, .62);
        if (id === 'ParamEyeBallY') return value - .62 * pulse(t, .69, .62);
        if (id === 'ParamWeight') return value - .33 * pulse(t, .82, .61);
    }
    return value;
}

const storyNames = Object.keys(idleStories);
export class R12PetPerformance {
    constructor(avatar, isBusy) {
        this.avatar = avatar;
        this.isBusy = isBusy;
        this.nextIdle = 52; // let the first 50-second living idle play in full
        this.active = null;
        this.pressed = false;
        this.remaining = [];
        this.unplayed = new Map();
        this.lastTap = new Map();
        this.tapRandom = Math.random;
    }
    available() {
        const a = this.avatar;
        return a.isModelLoaded && !this.isBusy() && !a.isSpeaking && !a.replyActive && !a.spokenBeatActive &&
            !a.facePending && a.currentSurfaceState?.taskState === 'idle' &&
            (a.performanceRig.owner === 'idle' || a.performanceRig.owner === this.active?.owner);
    }
    // Called only by the existing CharacterRuntime idle scheduler.
    onIdle() {
        const rig = this.avatar.performanceRig;
        if (this.pressed || this.active || !this.available() || rig.clock < this.nextIdle ||
            rig.pose.ParamFoldL > .01 || rig.pose.ParamFoldR > .01 || rig.pose.ParamShelfLoad > .01) return;
        if (!this.remaining.length) this.remaining = storyNames.slice();
        const pool = this.remaining.filter(name => name !== this.previous);
        const name = pool[Math.floor(Math.random() * pool.length)];
        if (this.start(name, idleStories[name], 'ambient')) {
            this.previous = name;
            this.remaining.splice(this.remaining.indexOf(name), 1);
        }
    }
    contact(name, side) {
        if (!encores[name] || !this.available()) return;
        const rig = this.avatar.performanceRig;
        rig.contact = { name, side, start: rig.clock };
    }
    endContact() {
        this.avatar.performanceRig.contact = null;
    }
    tap(name, side = 'R') {
        if (!Object.hasOwn(tapCycles, name) || !this.available()) return false;
        // Lazy shuffle bag: draw without replacement so a reply can take
        // priority mid-gesture without skipping the other stories.
        const remaining = this.unplayed.get(name) ?? tapCycles[name];
        const previous = this.lastTap.get(name);
        const eligible = remaining.length > 1 ? remaining.filter(story => story !== previous) : remaining;
        const continuing = this.active?.owner === 'touch' && this.active.name === name;
        const replies = continuing ? eligible.filter(story => replyTaps.has(story)) : [];
        const pool = replies.length ? replies : eligible;
        const selected = pool[Math.floor(this.tapRandom() * pool.length)];
        if (!this.start(name, selected, 'touch', side)) return false;
        this.lastTap.set(name, selected);
        if (remaining.length > 1) this.unplayed.set(name, remaining.filter(story => story !== selected));
        else this.unplayed.delete(name);
        return true;
    }
    start(name, beats, owner, side) {
        if (!beats.every(b => this.avatar.performanceRig.clips.has(b.motion))) return false;
        const a = this.avatar, rig = a.performanceRig;
        const score = rig.maid?.story(beats, side);
        if (score) {
            if (!rig.play('Listen', owner, null, null, score)) return false;
            ++a.expressionSequence;
            a.releaseExpression();
            this.active = { name, owner, beats, side, score };
            return true;
        }
        this.active = { name, owner, beats, side, index: 0 };
        return this.playBeat();
    }
    playBeat() {
        const a = this.avatar, story = this.active;
        const b = story.beats[story.index];
        if (!b || !a.performanceRig.play(b.motion, story.owner, b.accent, story.side)) {
            this.cancel();
            return false;
        }
        void a.setExpression(b.face, Infinity).catch(error => console.warn('[R12] pet expression:', error.message));
        story.faceSequence = a.expressionSequence;
        return true;
    }
    update() {
        if (this.avatar.performanceRig.contact && !this.available()) this.endContact();
        const story = this.active;
        if (!story) return;
        const rig = this.avatar.performanceRig;
        if (!this.available() || rig.owner !== story.owner) return this.cancel();
        // A studio story is a single timeline, including its own face and return.
        if (story.score) return;
        if (rig.t >= story.beats[story.index].until) {
            story.index++;
            this.playBeat();
        }
    }
    cancel() {
        if (!this.active) return;
        const a = this.avatar, rig = a.performanceRig;
        if (this.active.faceSequence === a.expressionSequence) {
            ++a.expressionSequence;
            a.releaseExpression();
        }
        if (rig.owner === this.active.owner) rig.play('Idle');
        this.active = null;
        this.nextIdle = rig.clock + 50 + Math.random() * 24;
    }
}
