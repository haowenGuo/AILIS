import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

import { mapAudioEnvelopeToMouthValue, TTSAudioPlayer } from '../src/tts-audio-player.js';
import { Live2DModelSystem } from '../src/character/live2d-model-system.js';

test('R12 audio track centers attacks and releases, skips silence and follows media seeks', () => {
    const actor = new Live2DModelSystem();
    actor.lipSyncSettings = { gain: 6.4, smoothingSeconds: .042, noiseFloor: .006 };
    const samples = new Float32Array(16000).fill(.002);
    samples.fill(.1, 1600, 4800);
    samples.fill(.05, 6400, 11200);
    const track = actor.createAudioLipSyncTrack({ numberOfChannels: 1, sampleRate: 16000,
        length: samples.length, duration: 1, getChannelData: () => samples });
    for (const [time, expected] of [[0,0],[.1,.32],[.2,.64],[.3,.32],[.35,0],[.56,.32],
        [.31,.18],[.2,.64],[.9,0],[1,0],[NaN,0]]) {
        assert.ok(Math.abs(track(time) - expected) < .001, String(time));
    }
});

test('R12 samples the playback cursor on the draw pass, then releases it on interruption', () => {
    const actor = new Live2DModelSystem();
    const values = [0];
    actor.parameters = new Map([['ParamMouthOpenY', 0]]);
    actor.core = { _model:{ parameters:{ values, minimumValues:[0], maximumValues:[1] } } };
    let cursor = .7;
    actor.startAudioDrivenSpeech(() => cursor);
    actor.writeFrame(0);
    assert.equal(values[0], .7);
    cursor = .12;
    actor.writeFrame(100);
    assert.equal(values[0], .12);
    actor.stopSpeaking();
    actor.writeFrame(110);
    assert.equal(values[0], 0);
    assert.equal(actor.readAudioMouth, null);
});

test('Live2D follows audio energy rather than pulsing on a sustained vowel', () => {
    const measure = (fps) => {
        const actor = new Live2DModelSystem();
        actor.lipSyncSettings = { gain: 6.4, smoothingSeconds: .07, noiseFloor: .006 };
        const player = Object.create(TTSAudioPlayer.prototype);
        player.vrmSystem = actor;
        player.audioContext = { currentTime: 1 };
        player.lastLipSyncAudioTime = 1;
        player.timeDomainData = new Uint8Array(64);
        let amplitude = 12;
        player.analyserNode = { getByteTimeDomainData: data => data.fill(128 + amplitude) };
        const samples = [];
        actor.startAudioDrivenSpeech();
        for (let i = 1; i <= fps; ++i) {
            player.audioContext.currentTime = 1 + i / fps;
            player.updateLipSyncFromAudio();
            samples.push(actor.externalLipSyncValue);
        }
        assert.ok(samples.every((v, i) => i === 0 || v >= samples[i - 1]));
        assert.ok(Math.abs(samples.at(-1) - .6) < .001);
        amplitude = 0;
        player.audioContext.currentTime += .1;
        player.updateLipSyncFromAudio();
        assert.ok(actor.externalLipSyncValue > .1 && actor.externalLipSyncValue < .2);
        actor.stopSpeaking();
        assert.equal(actor.externalLipSyncValue, 0);
        return samples[fps / 10 - 1];
    };
    assert.ok(Math.abs(measure(30) - measure(60)) < 1e-6);
});

test('audio envelope mapping keeps speech visible without over-opening the mouth', () => {
    assert.equal(mapAudioEnvelopeToMouthValue(0), 0);
    assert.equal(mapAudioEnvelopeToMouthValue(0.03), 0);
    assert.ok(mapAudioEnvelopeToMouthValue(0.08) >= 0.25);
    assert.ok(mapAudioEnvelopeToMouthValue(0.08) <= 0.3);
    assert.ok(mapAudioEnvelopeToMouthValue(0.25) >= 0.5);
    assert.ok(mapAudioEnvelopeToMouthValue(0.25) <= 0.57);
    assert.equal(mapAudioEnvelopeToMouthValue(1), 0.86);
});

test('audio envelope mapping preserves visible articulation during sustained speech', () => {
    const closedSyllable = mapAudioEnvelopeToMouthValue(0.25, 0);
    const midSyllable = mapAudioEnvelopeToMouthValue(0.25, 0.5);
    const openSyllable = mapAudioEnvelopeToMouthValue(0.25, 1);

    assert.ok(closedSyllable >= 0.07);
    assert.ok(closedSyllable <= 0.1);
    assert.ok(closedSyllable < midSyllable);
    assert.ok(midSyllable < openSyllable);
    assert.ok(openSyllable - closedSyllable >= 0.4);
    assert.equal(mapAudioEnvelopeToMouthValue(1, 1), 0.86);
});

test('audio player keeps opening and closing under a sustained audio envelope', () => {
    const previousAudio = globalThis.Audio;
    globalThis.Audio = class FakeAudio {
        constructor() {
            this.currentTime = 0;
            this.preload = '';
        }
    };

    try {
        const mouthValues = [];
        const player = new TTSAudioPlayer({
            setLipSyncValue(value) {
                mouthValues.push(value);
            }
        });
        player.timeDomainData = new Uint8Array(64);
        player.analyserNode = {
            getByteTimeDomainData(buffer) {
                for (let index = 0; index < buffer.length; index += 1) {
                    buffer[index] = index % 2 === 0 ? 160 : 96;
                }
            }
        };

        for (let frame = 1; frame <= 60; frame += 1) {
            player.audioElement.currentTime = frame / 60;
            player.updateLipSyncFromAudio();
        }

        const stableValues = mouthValues.slice(10);
        assert.ok(Math.max(...stableValues) <= 0.86);
        assert.ok(Math.max(...stableValues) >= 0.8);
        assert.ok(Math.min(...stableValues) <= 0.2);
        assert.ok(Math.max(...stableValues) - Math.min(...stableValues) >= 0.6);
    } finally {
        if (previousAudio === undefined) {
            delete globalThis.Audio;
        } else {
            globalThis.Audio = previousAudio;
        }
    }
});

function withTimeout(promise, timeoutMs = 250) {
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            setTimeout(() => reject(new Error(`timed out after ${timeoutMs}ms`)), timeoutMs);
        })
    ]);
}

async function waitUntil(predicate, timeoutMs = 250) {
    const startedAt = Date.now();
    while (!predicate()) {
        if (Date.now() - startedAt > timeoutMs) {
            throw new Error(`condition not met after ${timeoutMs}ms`);
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
}

test('TTS audio player stop resolves pending playback promise', async () => {
    const previousWindow = globalThis.window;
    const previousAudio = globalThis.Audio;
    const previousCreateObjectURL = globalThis.URL.createObjectURL;
    const previousRevokeObjectURL = globalThis.URL.revokeObjectURL;

    class FakeAudio {
        constructor() {
            this.duration = 1.8;
            this.currentTime = 0;
            this.paused = true;
            this.preload = '';
            this.src = '';
            this.onended = null;
            this.onerror = null;
            this.pauseCount = 0;
        }

        load() {}

        play() {
            this.paused = false;
            return Promise.resolve();
        }

        pause() {
            this.pauseCount += 1;
            this.paused = true;
        }
    }

    globalThis.window = {
        ailisDesktop: {
            platform: 'electron',
            preferences: {}
        },
        location: {
            href: 'http://127.0.0.1:5173/pet.html',
            hostname: '127.0.0.1'
        },
        localStorage: {
            getItem() {
                return '';
            },
            setItem() {}
        },
        atob(value) {
            return Buffer.from(value, 'base64').toString('binary');
        },
        requestAnimationFrame() {
            return 1;
        },
        cancelAnimationFrame() {}
    };
    globalThis.Audio = FakeAudio;
    globalThis.URL.createObjectURL = () => 'blob:ailis-test-audio';
    globalThis.URL.revokeObjectURL = () => {};

    try {
        const moduleUrl = `${pathToFileURL(path.join(process.cwd(), 'src/tts-audio-player.js')).href}?test=${Date.now()}`;
        const { TTSAudioPlayer } = await import(moduleUrl);
        let stopSpeakingCount = 0;
        const player = new TTSAudioPlayer({
            startAudioDrivenSpeech() {},
            startFallbackSpeech() {},
            stopSpeaking() {
                stopSpeakingCount += 1;
            },
            setLipSyncValue() {}
        }, { getPlaybackRate: () => .9 });

        let wallDuration;
        const playback = player.playSpeech({
            onPlaybackStart: seconds => { wallDuration = seconds; },
            audioBase64: Buffer.from('fake-audio').toString('base64'),
            mimeType: 'audio/wav',
            displayText: '正在播放的语音',
            alignment: null
        });

        await waitUntil(() => wallDuration != null);
        assert.equal(wallDuration, 2);
        assert.equal(player.audioElement.preservesPitch, true);
        assert.equal(player.audioElement.playbackRate, .9);
        assert.equal(player.audioElement.defaultPlaybackRate, .9);
        await player.stop();
        await withTimeout(playback);

        assert.ok(stopSpeakingCount >= 1);
    } finally {
        globalThis.URL.createObjectURL = previousCreateObjectURL;
        globalThis.URL.revokeObjectURL = previousRevokeObjectURL;
        if (previousAudio === undefined) {
            delete globalThis.Audio;
        } else {
            globalThis.Audio = previousAudio;
        }
        if (previousWindow === undefined) {
            delete globalThis.window;
        } else {
            globalThis.window = previousWindow;
        }
    }
});
