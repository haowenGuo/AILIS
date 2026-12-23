import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { R12PetPerformance, idleStories, tapStories, repeatTaps, tapLibrary, tapCycles, petAccent } from '../src/character/r12-pet-performance.js';
import { touchRelease, petCurves } from '../src/character/r12-pet-poses.js';
import { bendPaws, touchScores } from '../src/character/r12-touch-poses.js';
import { installPetInteractions } from '../src/pet-interactions.js';
import { encores } from '../src/character/r12-touch-encores.js';
import { boards } from '../src/character/r12-touch-boards.js';
import { cheekExit } from '../src/character/r12-cheek-arcs.js';

const asset = file => JSON.parse(readFileSync(new URL('../Resources/AilisR12/' + file, import.meta.url)));
const refs = asset('Ailis.model3.json').FileReferences;
const clips = new Map(Object.entries(refs.Motions).map(([name, [clip]]) =>
    [name, asset(clip.File).Meta.Duration]));

function fixture() {
    const rig = { clips, clock: 0, t: 0, owner: 'idle', pose: {},
        play(name, owner = 'idle') { Object.assign(this, { name, owner, t: 0 }); return true; } };
    const avatar = { performanceRig: rig, isModelLoaded: true, expressionSequence: 0,
        currentSurfaceState: { taskState: 'idle' },
        async setExpression(face) { this.expressionSequence++; this.face = face; },
        releaseExpression() { this.face = ''; } };
    return { avatar, rig, actor: new R12PetPerformance(avatar, () => avatar.busy) };
}

test('all 104 sequences finish inside real R12 tracks and release the expression', () => {
    const sequences = [...Object.entries(idleStories),
        ...Object.entries(tapLibrary).flatMap(([name, choices]) => choices.map(beats => [name, beats]))];
    assert.equal(sequences.length, 104);
    for (const [name, beats] of sequences) {
        const { avatar, rig, actor } = fixture();
        assert.ok(actor.start(name, beats, idleStories[name] ? 'ambient' : 'touch'));
        for (const b of beats) {
            assert.ok(b.until > .65 && b.until < clips.get(b.motion) - .1);
            assert.ok(b.face === 'relaxed' || refs.Expressions.some(e => e.Name === b.face));
            assert.equal(rig.name, b.motion);
            assert.equal(avatar.face, b.face);
            rig.t = b.until;
            actor.update();
        }
        assert.equal(actor.active, null);
        assert.equal(rig.name, 'Idle');
        assert.equal(avatar.face, '');
    }
    assert.ok(petAccent('peek', .72, 'ParamEyeLOpen', 0) > .8);
    assert.equal(petAccent('nuzzle', .64, 'ParamEyeLOpen', 1), 0);
});

test('interleaved zones exhaust independent bags without repeats across refills', () => {
    const { actor, avatar } = fixture();
    assert.equal(actor.tap('background'), false);
    const seen = new Map(), last = new Map();
    const original = Object.entries(tapCycles).map(([zone, stories]) => [zone, stories.slice()]);
    for (let step = 0; step < 61; step++) {
        for (const [name, choices] of Object.entries(tapCycles)) {
            const count = {hair:5,face:20,hand:20,clip:3,ribbon:3,dress:10,shoes:16}[name];
            assert.equal(choices.length, count);
            assert.equal(new Set(choices).size, count);
            if (name !== 'hair') {
                assert.equal(choices.at(-2), tapStories[name]);
                assert.equal(choices.at(-1), repeatTaps[name]);
            }

            avatar.busy = true;
            assert.equal(actor.tap(name), false);
            avatar.busy = false;
            const side = step % 2 ? 'L' : 'R';
            assert.ok(actor.tap(name, side));
            const picked = actor.active.beats;
            assert.notEqual(picked, last.get(name));
            last.set(name, picked);
            if (step % count === 0) seen.set(name, new Set());
            const bag = seen.get(name);
            assert.ok(choices.includes(picked) && !bag.has(picked));
            bag.add(picked);
            if (step % count === count - 1) assert.deepEqual(bag, new Set(choices));
            assert.equal(actor.active.side, side);
        }
    }
    assert.deepEqual(Object.entries(tapCycles), original);
});

test('random draws select different stories, even during a reply, and failed starts consume nothing', () => {
    const { actor, rig } = fixture();
    const draws = [0, .999, 0, .999];
    actor.tapRandom = () => draws.shift();
    const play = rig.play;
    rig.play = () => false;
    assert.equal(actor.tap('hair'), false);
    assert.equal(actor.unplayed.size, 0);
    assert.equal(actor.lastTap.size, 0);
    rig.play = play;
    for (const key of ['H1','D1','G1']) {
        assert.ok(actor.tap('hair'));
        assert.equal(actor.active.beats[0].accent, key);
    }
});

test('a finished reaction cannot repeat on refill even after touching another zone', () => {
    const { actor } = fixture();
    actor.tapRandom = () => .999;
    for (const _ of tapCycles.hair) {
        assert.ok(actor.tap('hair'));
        actor.cancel();
    }
    actor.tapRandom = () => 0;
    assert.ok(actor.tap('hand'));
    assert.ok(actor.tap('hair'));
    assert.equal(actor.active.beats, tapCycles.hair[1]);
});

test('crown taps keep the intended expressions after wrapping, including mid-gesture taps', () => {
    const { actor, avatar } = fixture();
    for (let i = 0; i < 11; i++) {
        assert.ok(actor.tap('hair', 'L'));
        const key = actor.active.beats[0].accent;
        assert.equal(avatar.face, {D1:'shy',E1:'happy',F1:'victory',G1:'comforting',H1:'love'}[key]);
    }
});

test('touches cover all reactions with or without intermediate releases', () => {
    for (const [zone, choices] of Object.entries(tapCycles)) {
        for (const interrupt of [false,true]) {
            const {actor} = fixture();
            const seen = new Set();
            for (const i of choices.keys()) {
                const side = i % 2 ? 'R' : 'L';
                assert.ok(actor.tap(zone, side));
                assert.equal(actor.active.side, side);
                seen.add(actor.active.beats);
                if (!interrupt) actor.cancel();
            }
            assert.deepEqual(seen, new Set(choices));
        }
    }
});

test('repeated touches prefer replies without dropping or replaying other gestures', () => {
    const { actor, avatar } = fixture();
    for (const [zone, rows] of Object.entries(encores)) {
        assert.equal(rows.length, 6);
        const seen = new Set();
        const replies = new Set([...boards.filter(b => b.zone === zone), ...rows].filter(b => b.reply).map(b => b.key));
        for (let i = 0; i < tapCycles[zone].length; i++) {
            assert.ok(actor.tap(zone, 'L'));
            if (i > 0 && tapCycles[zone].some(story => !seen.has(story) && replies.has(story[0].accent)))
                assert.ok(replies.has(actor.active.beats[0].accent));
            seen.add(actor.active.beats);
        }
        assert.deepEqual(seen, new Set(tapCycles[zone]));
        assert.ok(actor.tap(zone));
        assert.notEqual(actor.active.beats, [...seen].at(-1));
        actor.cancel();
    }
    avatar.isSpeaking = true;
    actor.contact('hair', 'R');
    assert.equal(avatar.performanceRig.contact, undefined);
});

test('the eye reflex has no motion ownership and is cleared on cancel and speech', () => {
    const { actor, avatar, rig } = fixture();
    actor.contact('face', 'L');
    assert.deepEqual(rig.contact, { name: 'face', side: 'L', start: 0 });
    assert.equal(actor.active, null);
    assert.equal(actor.unplayed.size, 0);
    actor.endContact();
    assert.equal(rig.contact, null);
    actor.contact('hand', 'R');
    avatar.isSpeaking = true;
    actor.update();
    assert.equal(rig.contact, null);
    assert.equal(rig.owner, 'idle');
});

test('fifty touch scores use supported, ordered keyforms and directional gestures follow the tap', () => {
    const { Curves, Meta } = asset(refs.Motions.Listen[0].File);
    const clip = { duration: Meta.Duration, curves: Curves.map(c => ({
        Id: c.Id, samples: Float32Array.from(c.Segments.filter((_, i) => i % 3 === 1))
    })) };
    // Check both the model's actual channel catalog and the player's ability
    // to release each channel not already present in the padded Listen clip.
    const model = new Set(asset('Ailis.cdi3.json').Parameters.map(c => c.Id));
    const supported = new Set([...asset(refs.Motions.Idle[0].File).Curves.map(c => c.Id), ...Object.keys(touchRelease)]);
    const cuts = new Map(Object.values(tapLibrary).flat(2).map(b => [b.accent, b.until]));
    assert.equal(Object.keys(touchScores).length, 50);
    assert.equal(new Set(Object.values(encores).flat().map(row => JSON.stringify(row.score))).size, 30);
    for (const [key, score] of Object.entries(touchScores)) {
        for (const [channel, keys] of Object.entries(score)) {
            assert.ok(supported.has('Param' + channel), channel);
            assert.ok(keys.length && keys.length % 2 === 0 && keys.every(Number.isFinite));
            for (let i = 0; i < keys.length; i += 2) {
                assert.ok(keys[i] > (keys[i - 2] ?? 0) && keys[i] < cuts.get(key), key + ':' + channel);
            }
        }
        for (const side of ['L', 'R']) for (const c of petCurves(clip, key, side)) {
            assert.ok(model.has(c.Id) && supported.has(c.Id) && c.samples.every(Number.isFinite), c.Id);
            if (c.Id in touchRelease) {
                assert.equal(Math.abs(c.samples[Math.floor(cuts.get(key) * 60)]), 0, key + ':' + c.Id);
                assert.equal(c.span, touchRelease[c.Id]);
            }
        }
    }
    const track = (key, side, id) => petCurves(clip, key, side).find(c => c.Id === 'Param' + id).samples;
    for (const side of ['L', 'R']) {
        const other = side === 'L' ? 'R' : 'L';
        assert.ok(track('squint', side, 'Eye' + other + 'Open')[30] < .1);
        assert.ok(track('squint', side, 'Eye' + side + 'Open')[30] > .8);
        assert.ok(track('offer', side, 'Elbow' + side)[60] > 40);
        assert.ok(track('tickle', side, 'Knee' + side)[30] > .8);
        assert.ok(track('shuffle', side, 'Knee' + other)[63] > .7);
        assert.ok(track('flourish', side, 'Weight')[48] * (side === 'R' ? 1 : -1) > .6);
        assert.ok(track('cheek', side, 'StageNear' + side)[72] > .99);
        assert.ok(track('catchPalm', side, 'StageOffer' + side)[84] > .96);
        assert.ok(track('ripple', side, 'StageNear' + side)[54] > .79);
        assert.ok(track('ripple', side, 'StageNear' + other)[54] < .2);
        assert.ok(track('balance', side, 'Knee' + side)[47] > .9);
        assert.ok(track('peekOut', side, 'Lean')[80] * (side === 'R' ? 1 : -1) > 5);
        assert.ok(track('tidy', side, 'SkirtFollow')[88] * (side === 'R' ? 1 : -1) > .6);
        assert.ok(track('taDa', side, 'Weight')[74] * (side === 'R' ? 1 : -1) > .82);
    }
});

test('cheek contact leads with the right hand, holds a smile and releases full-size palms', () => {
    const curves = petCurves({ duration: clips.get('Listen'), curves: [] }, 'faceFrame', 'R');
    const at = (id, t) => curves.find(c => c.Id === 'Param' + id).samples[Math.round(t * 60)];
    const palmLength = (get, s) => Math.hypot(1 + 2 * get('ArcHC' + s), get('ArcHS' + s));
    assert.ok(at('ArcFCR', .65) < -.9 && at('ArcFCL', .65) > -.7);
    assert.ok(at('EyeLOpen', 1.38) < .1 && at('EyeROpen', 1.38) < .1 && at('MouthOpenY', 1.38) > .4);
    assert.ok(at('EyeLOpen', 2.23) < .2 && at('EyeROpen', 2.23) > .8);
    for (const s of ['L', 'R']) {
        for (let i = 0; i <= 240; i++) assert.ok(Math.abs(palmLength(k => at(k, i / 60), s) - 1) < 1e-5);
        assert.equal(at('ArmFront' + s, 3.94), 0);
    }
    for (const cut of [.51, .8, 1.3, 1.85, 2.6, 3.15, 3.76]) {
        const release = cheekExit(curves, cut, 10), pose = {};
        for (let i = 0; i <= 38; i++) {
            if (!release(10 + i / 60, pose, () => {})) break;
            for (const s of ['L', 'R']) {
                const size = palmLength(k => pose['Param' + k], s);
                assert.ok(Math.abs(size - 1) < .015, cut + ':' + s + ':' + size);
            }
        }
        assert.equal(release(10.65, pose, () => {}), false);
    }
    assert.equal(cheekExit(curves, 4, 10), null);
});

test('the paw bend rotates both hands and forearms without shortening them during release', () => {
    const pose = {};
    for (const side of ['L','R']) {
        for (const [joint, value] of Object.entries({ Shoulder:0, Elbow:120, Wrist:32, ArcFC:0, ArcFS:0, ArcHC:0, ArcHS:0 }))
            pose['Param' + joint + side] = value;
    }
    for (const weight of [.1,.4,.7,1]) {
        const out = {};
        bendPaws(pose, weight, (name, value) => { out[name] = value; });
        for (const side of ['L','R']) for (const joint of ['F','H']) {
            const a = (side === 'L' ? 1 : -1) * (joint === 'F' ? 120 : 152) * Math.PI / 180;
            const c = Math.cos(a) + 2 * out['ParamArc' + joint + 'C' + side];
            const s = Math.sin(a) + out['ParamArc' + joint + 'S' + side];
            assert.ok(Math.abs(Math.hypot(c, s) - 1) < 1e-6);
        }
    }
});

test('a bag exhausts all idle stories once and never echoes the last one across a refill', () => {
    const { actor, rig } = fixture();
    let last;
    for (let round = 0; round < 4; round++) {
        const names = new Set();
        for (let i = 0; i < 8; i++) {
            rig.clock += 120;
            actor.onIdle();
            assert.notEqual(actor.active.name, last);
            last = actor.active.name;
            names.add(last);
            actor.cancel();
        }
        assert.equal(names.size, 8);
    }
});

test('the same-side wave, high five and toe tap preserve original memory and mirror once', () => {
    for (const key of ['wave','highFive','toe']) {
        const motion = key === 'wave' ? 'FarewellWave' : 'Listen';
        const { Curves, Meta } = asset(refs.Motions[motion][0].File);
        const clip = { duration: Meta.Duration, curves: Curves.map(c => ({
            Id: c.Id, samples: Float32Array.from(c.Segments.filter((_, i) => i % 3 === 1))
        })) };
        const original = structuredClone(clip);
        const left = petCurves(clip, key, 'L'), right = petCurves(clip, key, 'R') || clip.curves;
        assert.equal(left, petCurves(clip, key, 'L'));
        const channel = key === 'toe' ? 'ParamAnkle' : 'ParamElbow';
        const values = left.find(c => c.Id === channel + 'L').samples;
        assert.deepEqual(values, right.find(c => c.Id === channel + 'R').samples);
        assert.ok(key === 'toe' ? Math.min(...values) < -4 : Math.max(...values) > 85);
        assert.deepEqual(clip, original);
    }
});

test('idle respects the original loop, folded hands, press, cooldown and previous story', () => {
    const { actor, rig } = fixture();
    rig.clock = 50;
    actor.onIdle();
    assert.equal(actor.active, null);
    rig.clock = 66;
    rig.pose.ParamFoldL = .5;
    actor.onIdle();
    assert.equal(actor.active, null);
    rig.pose.ParamFoldL = 0;
    actor.pressed = true;
    actor.onIdle();
    assert.equal(actor.active, null);
    actor.pressed = false;
    actor.onIdle();
    const first = actor.active.name;
    assert.equal(rig.owner, 'ambient');
    assert.ok(actor.tap('hand'));
    assert.ok(tapCycles.hand.includes(actor.active.beats));
    assert.equal(rig.owner, 'touch');
    actor.cancel();
    rig.clock += 49;
    actor.onIdle();
    assert.equal(actor.active, null);
    rig.clock += 26;
    actor.onIdle();
    assert.notEqual(actor.active.name, first);
});

test('speech, pending reply and input states own the actor; stale releases never clear a newer cue', async () => {
    for (const block of [{ isSpeaking: true }, { replyActive: true }, { busy: true },
        { spokenBeatActive: true }, { facePending: true }, { currentSurfaceState: { taskState: 'listening' } },
        { currentSurfaceState: { taskState: 'thinking' } }]) {
        const { actor, avatar, rig } = fixture();
        actor.tap('hair');
        Object.assign(avatar, block);
        actor.update();
        assert.equal(actor.active, null);
        assert.equal(actor.tap('clip'), false);
        rig.clock = 122;
        actor.onIdle();
        assert.equal(actor.active, null);
    }
    const { actor, avatar, rig } = fixture();
    actor.tap('dress');
    await avatar.setExpression('focused');
    rig.play('Present', 'cue');
    actor.update();
    assert.equal(avatar.face, 'focused');
    assert.equal(rig.name, 'Present');
});

test('single, double, second-down drag, right click, cancel and disposal are exclusive', () => {
    const root = new EventTarget(), host = new EventTarget(), calls = [];
    let timer, hit = 'hand';
    host.setTimeout = fn => (timer = fn);
    host.clearTimeout = () => { timer = null; };
    host.ailisDesktop = { showChatWindow: () => calls.push('chat'), dragPetWindow: () => calls.push('drag'),
        showControlMenu: () => calls.push('menu') };
    const actor = { available: () => true, tap: part => calls.push(part) };
    const dispose = installPetInteractions(root, actor, () => ({ part: hit }), host);
    const send = (type, x = 1) => root.dispatchEvent(Object.assign(new Event(type),
        { button: 0, pointerId: 1, pointerType: 'mouse', screenX: 0, screenY: 0, clientX: x, clientY: 10 }));
    const click = () => { send('pointerdown'); send('pointerup'); send('lostpointercapture'); };
    click();
    hit = 'dress';
    assert.deepEqual(calls, []);
    timer();
    click(); click();
    assert.equal(timer, null);
    click(); send('pointerdown'); send('pointermove', 9); send('pointerup');
    assert.equal(timer, null);
    click(); send('contextmenu');
    assert.equal(timer, null);
    send('pointerdown'); send('pointercancel'); send('pointerup');
    assert.equal(actor.pressed, false);
    click(); host.dispatchEvent(new Event('blur'));
    assert.equal(timer, null);
    click(); dispose(); click();
    assert.equal(timer, null);
    assert.deepEqual(calls, ['hand', 'chat', 'drag', 'menu']);
});
