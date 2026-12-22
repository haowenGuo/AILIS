import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createPersonaSurfaceFromPayload } from '../src/character/persona-surface.js';
import { mixExpressionsForSurface } from '../src/character/emotion-mixer.js';
const require = createRequire(import.meta.url);
const { needsSpokenRewrite, prepareSpokenReply, REWRITE_INSTRUCTION } = require('../electron/ailis-spoken-reply.cjs');
const { speechDiagnostic } = require('../electron/ailis-speech-diagnostics.cjs');
test('diagnostics retain safe failure codes but exclude source text, keys and provider errors', () => {
    const row = speechDiagnostic({ stage: 'tts_dispatch', text: 'private sentence', apiKey: 'secret', error: 'private provider body', providerCode: 'timeout', httpStatus: 504 });
    assert.equal(row.textChars, 16);
    assert.equal(row.textHash.length, 64);
    assert.equal(row.providerCode, 'timeout');
    assert.equal(row.httpStatus, 504);
    assert.equal(row.text, undefined);
    assert.equal(row.apiKey, undefined);
    assert.equal(row.error, undefined);
});
test('every nonempty reply uses the model regardless of length or formatting', async () => {
    assert.equal(needsSpokenRewrite(''), false);
    const empty = await prepareSpokenReply({ text: '', callModel: () => assert.fail('unexpected model call') });
    assert.equal(empty.rewritten, false);
    assert.equal(empty.emotion, null);
    for (const text of ['好呀。', '字'.repeat(150), '字'.repeat(151), '```js\n1\n```', 'https://example.com']) {
        assert.equal(needsSpokenRewrite(text), true, text);
        let calls = 0;
        const result = await prepareSpokenReply({ text, persona: 'AILIS', callModel: async () => {
                calls++;
                return { ok: true, content: JSON.stringify({ text: '口播', emotion: 'relaxed' }) };
            } });
        assert.equal(calls, 1);
        assert.equal(result.emotion, 'relaxed');
    }
});
test('the source is the assistant’s previous answer; the only user turn asks for a spoken rewrite', async () => {
    const persona = '完整人设\n'.repeat(1000);
    const original = '谢谢你提醒我。你明天没网，我建议带支持离线的那个。';
    const result = await prepareSpokenReply({ text: original, persona, callModel: async (request) => {
            assert.deepEqual(request.messages, [
                { role: 'system', content: `${persona}\n\n${REWRITE_INSTRUCTION}` },
                { role: 'assistant', content: original },
                { role: 'user', content: '把你上一条回答转成口播，保持原文语言、说话人、听话人和事实。自然对话原样说，长报告只说最终要点，代码讲含义。按系统规定的 JSON 输出。' }
            ]);
            assert.deepEqual(request.tools, []);
            assert.equal(request.jsonMode, undefined);
            assert.equal(request.recordMemory, false);
            assert.equal(request.includeAilisMemory, false);
            return { ok: true, content: JSON.stringify({ text: ' 测试通过啦。 ', emotion: 'happy' }) };
        } });
    assert.equal(result.text, '测试通过啦。');
    assert.equal(result.emotion, 'happy');
    assert.equal(result.rewritten, true);
});
test('failed or invalid rewrites do not invent a facial expression', async () => {
    for (const result of [
        { ok: false, error: 'offline' }, { ok: true, content: '' },
        { ok: true, content: 'hi', toolCalls: [{}] },
        { ok: true, content: 'not json' },
        { ok: true, content: JSON.stringify({ text: '口播', emotion: 'unsupported' }) },
        { ok: true, content: JSON.stringify({ text: '', emotion: 'happy' }) }
    ]) {
        await assert.rejects(prepareSpokenReply({ text: '# long', persona: 'AILIS', callModel: async () => result }));
    }
});
test('performance belongs to the existing spoken call, not to the wording of the main reply', async () => {
    for (const [gestureIntent, intensity] of [['wink', 0], ['present', 0.85], ['none', 1]]) {
        let calls = 0;
        const out = await prepareSpokenReply({ text: '同一条主回答', persona: '完整人设', callModel: async (request) => {
                calls++;
                assert.equal(request.messages[1].content, '同一条主回答');
                assert.match(request.messages[0].content, /gestureIntent/);
                return { ok: true, content: JSON.stringify({ text: '同一句口播', emotion: 'shy', gestureIntent, intensity }) };
            } });
        assert.deepEqual([calls, out.gestureIntent, out.intensity], [1, gestureIntent, intensity]);
    }
    for (const extra of [{}, { gestureIntent: 'invented', intensity: 9 }, { gestureIntent: 12, intensity: '1' }]) {
        const out = await prepareSpokenReply({ text: '原文', persona: '完整人设', callModel: async () => ({
                ok: true, content: JSON.stringify({ text: '口播', emotion: 'shy', ...extra })
            }) });
        assert.deepEqual([out.text, out.emotion, out.gestureIntent, out.intensity], ['口播', 'shy', 'none', undefined]);
    }
});
// Exercise the actual final-delivery method without starting a browser or a TTS service.
const source = readFileSync(new URL('../src/chat-tts-system.js', import.meta.url), 'utf8');
const method = source.slice(source.indexOf('    startCommittedBubbleSpeech('), source.indexOf('    clearChunkedSpeechSession('));
const makeMethod = (prepare) => new Function('window', 'deriveTtsSpeechText', `return ({${method}}).startCommittedBubbleSpeech;`)({ ailisDesktop: { tts: { prepareSpokenReply: prepare } } }, (_, text) => text);
function host() {
    return { speechPlaybackGeneration: 0, speechProvider: { isSpeechDisabled: false },
        finishChunkedSpeechSession: async () => false,
        playPreferredSpeech: async function (value) { this.played = value; assert.equal(this.avatarCue, undefined, 'no cue before delivery'); this.executeAvatarCue(value.payload); },
        executeAvatarCue: function (payload) { this.avatarCue = payload; },
        showSystemNotice: function () { this.failed = true; } };
}
test('bubble and speech share rewritten text and expression, chat original remains untouched', async () => {
    const h = host();
    const payload = { display_text: '# Original', audio_base64: 'old-audio', surface: { text: '# Original', emotion: 'focused', taskState: 'happy_success' } };
    await makeMethod(async () => ({ ok: true, text: '口播', emotion: 'sad' })).call(h, payload, {});
    assert.equal(payload.display_text, '# Original');
    assert.equal(h.played.payload.display_text, '# Original');
    assert.equal(h.played.payload.speech_text, '口播');
    assert.equal(h.played.payload.bubble_text, '口播');
    assert.equal(h.played.payload.surface.emotion, 'sad');
    assert.equal(h.played.payload.surface.gestureIntent, 'none');
    assert.equal(h.played.payload.surface.taskState, 'speaking');
    assert.equal(h.avatarCue.surface.emotion, 'sad');
    const surface = createPersonaSurfaceFromPayload(h.avatarCue, {
        previousSurface: { emotion: 'happy', legacyExpression: 'happy' }
    });
    const mix = mixExpressionsForSurface(surface);
    assert.equal(surface.emotion, 'sad');
    assert.equal(surface.legacyExpression, 'neutral');
    assert.ok(mix.sad > 0);
    assert.equal(mix.happy, undefined);
    assert.equal(h.played.displayText, '口播');
    assert.equal(h.played.payload.audio_base64, null);
    assert.equal(h.played.preserveMessageContent, true);
});
test('a spoken explanation and its farewell stay separate without editing the original technical answer', async () => {
    const original = 'The flag `sync=false` means automatic sync is off. See you tomorrow!';
    const beats = [
        { text: 'Automatic sync is off. ', emotion: 'neutral', motion: 'none', intensity: 0.4 },
        { text: 'See you tomorrow!', emotion: 'happy', motion: 'FarewellWave', intensity: 0.65 }
    ];
    const payload = { display_text: original, action: 'Agree', audio_base64: 'stale' };
    const h = host();
    let calls = 0;
    h.deliverSpokenPlan = (plan, spoken) => { h.delivered = { plan, spoken }; };
    await makeMethod(({ text }) => prepareSpokenReply({
        text, persona: 'AILIS',
        callModel: async ({ messages }) => {
            calls++;
            assert.deepEqual(messages[1], { role: 'assistant', content: original });
            return { ok: true, content: JSON.stringify({ beats }) };
        }
    })).call(h, payload, {});
    assert.equal(calls, 1);
    assert.equal(payload.display_text, original);
    assert.deepEqual(h.delivered.plan, beats);
    assert.equal(h.delivered.spoken.speech_text, 'Automatic sync is off. See you tomorrow!');
    assert.equal(h.delivered.spoken.bubble_text, h.delivered.spoken.speech_text);
    assert.equal(h.delivered.spoken.action, null);
    assert.equal(h.delivered.spoken.audio_base64, null);
    assert.equal(h.avatarCue, undefined);
});
test('model-selected happy expression is not amplified by a forced relaxed legacy cue', async () => {
    const h = host();
    await makeMethod(async () => ({ ok: true, text: '好呀。', emotion: 'happy' })).call(h, {
        display_text: '好呀。',
        surface: { emotion: 'happy', legacyExpression: 'happy', taskState: 'speaking' }
    }, {});
    const surface = createPersonaSurfaceFromPayload(h.avatarCue, {
        previousSurface: { emotion: 'happy', legacyExpression: 'happy', durationHint: 'hold' }
    });
    const mix = mixExpressionsForSurface(surface);
    assert.equal(surface.legacyExpression, 'neutral');
    assert.ok(mix.happy > 0);
    assert.ok(mix.relaxed < 0.3);
});
test('new turn/stop suppresses a late rewrite; speech off still generates expression', async () => {
    const h = host();
    await makeMethod(async () => { h.speechPlaybackGeneration++; return { ok: true, text: 'late', emotion: 'sad' }; }).call(h, { display_text: '原文' }, {});
    assert.equal(h.played, undefined);
    assert.equal(h.avatarCue, undefined);
    h.speechProvider.isSpeechDisabled = true;
    let calls = 0;
    await makeMethod(async () => { calls++; return { ok: true, text: '口播', emotion: 'happy' }; }).call(h, { display_text: '原文' }, {});
    assert.equal(calls, 1);
    assert.equal(h.played.displayText, '口播');
    assert.equal(h.avatarCue.surface.emotion, 'happy');
});
test('failed or rejected rewrite still delivers the original answer', async () => {
    for (const prepare of [
        async () => ({ ok: false, error: 'provider offline' }),
        async () => { throw new Error('IPC failed'); }
    ]) {
        const h = host();
        await makeMethod(prepare).call(h, { display_text: '原始回答', action: 'wave',
            personaSurface: { gestureIntent: 'celebrate' }, surface: { action: 'wave', legacyAction: 'wave', emotion: 'happy' } }, {});
        assert.equal(h.avatarCue.action, null);
        assert.equal(h.avatarCue.personaSurface, null);
        assert.deepEqual([h.avatarCue.surface.emotion, h.avatarCue.surface.gestureIntent, h.avatarCue.surface.legacyAction], ['neutral', 'none', '']);
        assert.equal(h.played.displayText, '原始回答');
        assert.equal(h.played.payload.speech_text, '原始回答');
    }
});
test('text-only fallback displays the avatar bubble without mouth animation', async () => {
    const sourceMethod = source.slice(source.indexOf('    async playFallbackSpeech('), source.indexOf('    showAutoplayHintOnce('));
    const fallback = new Function('window', 'deriveTtsSpeechText', 'CONFIG', `return ({${sourceMethod}}).playFallbackSpeech;`)({ setTimeout: (resolve) => resolve() }, (_, text) => text, { TEXT_ONLY_SPEECH_MAX_MS: 1000, TEXT_ONLY_SPEECH_MIN_MS: 1, TEXT_ONLY_SPEECH_CHAR_MS: 1 });
    const events = [];
    const h = {
        vrmSystem: { stopSpeaking: () => events.push('mouth_stopped') },
        executeAvatarCue: () => events.push('cue'),
        startAvatarSpeech: () => events.push('bubble_started'),
        endAvatarSpeech: () => events.push('bubble_ended')
    };
    await fallback.call(h, '原始回答', {}, {}, { animateMouth: false, preserveMessageContent: true });
    assert.deepEqual(events, ['mouth_stopped', 'cue', 'bubble_started', 'bubble_ended']);
});
