import test from 'node:test';
import assert from 'node:assert/strict';
import { Live2DModelSystem, MaidPerformance } from '../src/character/live2d-model-system.js';

function player({ maid = true, pose = {} } = {}) {
    const base = {
        AilisAngleX: 0, AilisAngleY: 0, AilisAngleZ: 0, EyeBallX: 0, EyeBallY: 0,
        EyeLOpen: 1, EyeROpen: 1, MouthOpenY: .125, Breath: 0, Lean: 0, Weight: 0,
        HairFollow: 0, FringeFollow: 0, LockFollowL: 0, LockFollowR: 0, ...pose
    };
    const channels = Object.keys(base);
    const curves = channels.map(key => ({
        Id: 'Param' + key, samples: new Float32Array(61).fill(base[key])
    }));
    const rig = new MaidPerformance(new Map([['Idle', {duration: 1, curves}]]));
    if (maid) rig.maid = {};
    const parameters = new Map(curves.map(({Id}, i) => [Id, i]));
    const values = new Float32Array(channels.length);
    const avatar = Object.assign(Object.create(Live2DModelSystem.prototype), {
        core: {_model: {parameters: {values, minimumValues: values.map(() => -30),
            maximumValues: values.map(() => 30)}}},
        parameters, performanceRig: rig, characterRuntime: {beginFrame() {}, update() {}},
        debug: {frames: 0}, getAvatarHitTestBounds: () => ({width: 200, height: 500, centerX: 100, centerY: 250})
    });
    function tick(fps = 30) {
        avatar.writeFrame(rig.last + 1000 / fps);
        return Object.fromEntries(channels.map((k,i) => [k,values[i]]));
    }
    return {avatar, rig, tick, look: (x,y) => avatar.applyCursorPoint({x,y})};
}

test('cursor pursuit changes only the eyes, even when crossing opposite corners', () => {
    for (const fps of [24, 30, 60]) {
        const {tick, look} = player();
        const control = player();
        for (const [x, y] of [[0,0], [200,500], [0,500], [200,0]]) {
            look(x,y);
            let frame;
            for (let i = 0; i < fps; i++) {
                frame = tick(fps);
                const idle = control.tick(fps);
                for (const id of Object.keys(frame)) {
                    if (id !== 'EyeBallX' && id !== 'EyeBallY')
                        assert.ok(Math.abs(frame[id] - idle[id]) < 1e-5, id);
                }
            }
            assert.ok(frame.EyeBallX * (x ? 1 : -1) > .85);
            assert.ok(frame.EyeBallY * (y ? -1 : 1) > .2);
        }
        for (let i = 0; i < fps * 3; i++) tick(fps);
        const settled = tick(fps);
        assert.ok(Math.hypot(settled.EyeBallX, settled.EyeBallY) < .002);
    }
});

test('cursor pursuit preserves authored head turns, closed eyes, directed gaze and speech', () => {
    const {avatar, rig, tick, look} = player({pose: {AilisAngleX: 24, AilisAngleY: -18,
        AilisAngleZ: 3, EyeLOpen: 0, EyeBallX: -.5, EyeBallY: .25}});
    look(0, 0);
    for (let i = 0; i < 20; i++) {
        const frame = tick();
        assert.deepEqual([frame.AilisAngleX, frame.AilisAngleY, frame.AilisAngleZ], [24, -18, 3]);
        assert.equal(frame.EyeLOpen, 0);
    }
    rig.directGaze = true;
    avatar.isSpeaking = avatar.useExternalLipSync = true;
    avatar.externalLipSyncValue = .625;
    for (const owner of ['touch', 'speech']) {
        rig.owner = owner;
        look(200, 500);
        for (let i = 0; i < 30; i++) tick();
        const frame = tick();
        assert.equal(frame.MouthOpenY, .625);
        assert.ok(Math.abs(frame.EyeBallX + .5) < .001 && Math.abs(frame.EyeBallY - .25) < .001);
        assert.equal(frame.AilisAngleX, 24);
        assert.equal(frame.AilisAngleY, -18);
    }
});

test('R12 keeps the original eye-height mapping and tracking curve', () => {
    const maid = player(), legacy = player({maid:false});
    for (const [x, y, target] of [[200,0,[1,.28]], [0,500,[-1,-.73]], [100,70,[0,0]]]) {
        maid.look(x,y);
        legacy.look(x,y);
        assert.deepEqual(maid.rig.target, target);
        for (let i=0;i<15;i++) {
            const a = maid.tick(), b = legacy.tick();
            assert.ok(Math.abs(a.EyeBallX-b.EyeBallX)<1e-6 && Math.abs(a.EyeBallY-b.EyeBallY)<1e-6);
        }
    }
});
