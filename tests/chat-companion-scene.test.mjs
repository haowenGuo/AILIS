import assert from 'node:assert/strict';
import test from 'node:test';
import { CompanionSceneState, illustrationExpression } from '../src/chat-companion-scene.js';
import { COMPANION_MOUTH_EVENT, createCompanionRelay } from '../src/companion-performance.js';
import { ChatTTSSystem } from '../src/chat-tts-system.js';
import { CompanionFrames, ILLUSTRATIONS } from '../src/companion-illustration-data.js';
import fs from 'node:fs';
import { createHash } from 'node:crypto';

test('approved assets are copied byte-for-byte and every declared image is packaged', () => {
    const folder = new URL('../src/assets/chat/expressions/', import.meta.url);
    const manifest = JSON.parse(fs.readFileSync(new URL('provenance.json', folder)));
    for (const file of manifest.files) {
        assert.equal(createHash('sha256').update(fs.readFileSync(new URL(file.to, folder))).digest('hex').toUpperCase(), file.sha256);
    }
    for (const item of Object.values(ILLUSTRATIONS)) {
        for (const url of [...(item.frames || []), item.url, item.blink].filter(Boolean)) assert.ok(fs.existsSync(new URL(url)));
    }
});

test('all ten expressions use explicit structured values', () => {
    const pairs = { neutral:'calm', happy:'happy', comforting:'caring', surprised:'curious',
        tired:'sleepy', shy:'shy', suspicious:'thinking', anxious:'concerned', angry:'pout', playful:'wink' };
    for (const [emotion, expression] of Object.entries(pairs)) assert.equal(illustrationExpression({emotion}), expression);
    assert.equal(illustrationExpression({emotion:'neutral', expression:'blinkRight'}), 'wink');
});

test('frame transitions use drawn frames through neutral, including interrupted actions', () => {
    const frames = new CompanionFrames();
    frames.select('shy', 0);
    assert.deepEqual(frames.sample(380), {name:'shy', index:5});
    frames.select('concerned', 400);
    assert.ok(frames.queue.some(frame => frame.name === 'shy' && frame.index === 0));
    assert.deepEqual(frames.sample(476), {name:'shy', index:4});
    frames.select('wink', 476);
    assert.ok(frames.queue.every(frame => frame.name !== 'concerned'));
    assert.deepEqual(frames.sample(2000), {name:'wink', index:5});
    frames.select('wave', 2100);
    frames.sample(2400);
    frames.select('calm', 2400, true);
    assert.deepEqual(frames.sample(9000), {name:'calm', index:0});
    assert.equal(frames.queue.length, 0);
});

test('only explicit emotion enums select expressions, never free-text sentiment', () => {
    for (const [emotion, expected] of [['happy', 'happy'], ['comforting', 'caring'], ['focused', 'thinking'], ['neutral', 'calm']]) {
        assert.equal(illustrationExpression({ emotion }), expected);
    }
    assert.equal(illustrationExpression({ text: '开心！难过！', expression: 'unknown' }), 'calm');
    assert.equal(illustrationExpression(null), 'calm');
});

test('activity and explicit cues remain separate from audio frames', () => {
    const state = new CompanionSceneState(); state.setSession('a');
    state.cue({ emotion: 'happy' }); assert.equal(state.frame().expression, 'happy');
    state.setActivity('thinking'); assert.equal(state.frame().expression, 'thinking');
    state.accept({ type: 'companion-cue', sessionId: 'a', surface: { emotion: 'comforting' } });
    state.setActivity('idle'); assert.deepEqual(state.frame(), { expression: 'caring', level: 0 });
    assert.equal(state.accept({ type: 'companion-cue', sessionId: 'b', surface: { emotion: 'happy' } }), false);
    state.setSession('b'); assert.deepEqual(state.frame(), { expression: 'calm', level: 0 });
});

test('speech requires fresh levels; interruptions, late frames and session changes cannot leave an open mouth', () => {
    const state = new CompanionSceneState(); state.setSession('a');
    const event = { type: 'companion-voice', sessionId: 'a', id: 'one', at: 1000, level: 0, phase: 'start' };
    assert.equal(state.accept(event, 1000), true); assert.equal(state.frame(1000).level, 0);
    state.accept({ ...event, phase: 'frame', level: .8 }, 1000);
    assert.equal(state.frame(1100).level, .8); assert.equal(state.frame(1300).level, 0);
    assert.equal(state.accept({ ...event, level: NaN }, 1000), false);
    assert.equal(state.accept({ ...event, at: 1 }, 4000), false);
    state.accept({ ...event, id: 'two', at: 1100, phase: 'frame', level: 1 }, 1100);
    assert.equal(state.accept({ ...event, phase: 'end', at: 1101 }, 1101), false, 'old end must not stop newer speech');
    state.accept({ ...event, id: 'two', at: 1102, phase: 'end' }, 1102);
    assert.equal(state.frame(1102).level, 0);
    assert.equal(state.accept({ ...event, id: 'two', phase: 'frame', at: 1103, level: 1 }, 1103), false);
    state.setSession('b'); assert.equal(state.accept({ ...event, level: 1 }, 1100), false);
});

test('pet relay throttles real amplitude, closes immediately, and cleans up listeners', () => {
    let time = 1000, sessionId = 'a';
    const target = new EventTarget(), sent = [];
    const relay = createCompanionRelay({ target, send: e => sent.push(e), session: () => sessionId, now: () => time });
    const level = value => target.dispatchEvent(new CustomEvent(COMPANION_MOUTH_EVENT, { detail: { level: value } }));
    level(.5); assert.equal(sent.length, 0, 'no fabricated speech without playback start');
    relay.speech({ phase: 'start', id: 'm1' }); level(.6);
    time += 10; level(.7); assert.equal(sent.length, 2);
    level(0); assert.equal(sent.at(-1).level, 0);
    relay.speech({ phase: 'start', id: 'm2' });
    relay.speech({ phase: 'end', id: 'm1' });
    time += 100; level(.9); assert.equal(sent.at(-1).messageId, 'm2');
    sessionId = 'b'; time += 100; level(.8);
    assert.equal(sent.at(-1).phase, 'end'); assert.equal(sent.at(-1).sessionId, 'a');
    relay.cue({ emotion: 'happy' }); assert.equal(sent.at(-1).sessionId, 'b');
    relay.dispose(); const count = sent.length; level(.9); assert.equal(sent.length, count);
});

test('host final projection preserves the model surface even when voice is disabled', async () => {
    const oldWindow = globalThis.window, oldStorage = globalThis.localStorage;
    const system = Object.create(ChatTTSSystem.prototype); let receive, received;
    Object.assign(system, { sessionId: 'a', messageHistory: [], messageListEl: { replaceChildren() {} },
        setBusy() {}, stopLingeringSpeech() {}, createAIMessage: () => ({}), updateMessageContent() {},
        startCommittedBubbleSpeech: payload => { received = payload; } });
    globalThis.localStorage = { setItem() {} };
    globalThis.window = { addEventListener() {}, ailisDesktop: { tasks: {
        currentSession: async () => ({ sessionId: 'a' }), snapshot: async () => ({ runs: [] }),
        onEvent: callback => { receive = callback; return () => {}; }
    } } };
    try {
        await system.bindHostTasks();
        receive({ type: 'item', sessionId: 'a', item: { id: 'final', kind: 'assistant', status: 'final',
            text: '在呢。', speechText: '在呢。', surface: { emotion: 'comforting' } } });
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(received.surface.emotion, 'comforting');
    } finally { globalThis.window = oldWindow; globalThis.localStorage = oldStorage; }
});
