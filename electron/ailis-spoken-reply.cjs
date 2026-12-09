'use strict';
const SPOKEN_EMOTIONS = new Set([
    'neutral', 'relaxed', 'happy', 'shy', 'sad', 'anxious',
    'angry', 'tired', 'surprised', 'thinking', 'focused', 'comforting',
    'serious', 'suspicious', 'jealous', 'bored', 'victory', 'sleep', 'love'
]);
const SPOKEN_GESTURES = new Set(['none', 'greeting', 'farewell', 'smile', 'wink', 'present',
    'celebrate', 'surprised', 'curious', 'agree', 'decline', 'sleepy', 'thanks', 'thinking']);
const FIXED_RESULT_PROTOCOL = `只输出 JSON 对象：text 是口播正文；emotion 从 ${[...SPOKEN_EMOTIONS].join('、')} 中选择；gestureIntent 从 ${[...SPOKEN_GESTURES].join('、')} 中选择，不需要动作时选 none；intensity 是 0 到 1 的表现强度。不要在正文中加入动作指令。`;
const REWRITE_INSTRUCTION = '将以下回答改写成适合 AILIS 人物自然朗读的口播。保留核心结论、重要提醒和原有称呼，不添加事实；原文已适合朗读时保持原样。省略代码、链接、路径和 Markdown 标记；长内容简要概括。根据口播语义选择人物表情。' + FIXED_RESULT_PROTOCOL;
function rewriteInstruction(outer) {
    if (!outer)
        return REWRITE_INSTRUCTION;
    const fs = require('node:fs'), path = require('node:path');
    if (!path.isAbsolute(outer.root))
        throw Error('Expected an absolute outer root');
    const parts = outer.development ? ['tmp', 'outer-native-dev'] : ['dist', 'native'];
    let filename = outer.root;
    for (const part of [...parts, 'harness', 'spoken-reply.txt']) {
        filename = path.join(filename, part);
        if (fs.lstatSync(filename).isSymbolicLink())
            throw Error('Linked spoken instruction');
    }
    const stat = fs.statSync(filename);
    if (!stat.isFile() || stat.size > 16384)
        throw Error('Invalid spoken instruction');
    const value = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(filename));
    if (!value.trim() || value.includes('\0') || Buffer.byteLength(value) > 16384)
        throw Error('Invalid spoken instruction');
    return value + FIXED_RESULT_PROTOCOL;
}
function needsSpokenRewrite(text) {
    return Boolean(String(text || '').trim());
}
function parseSpokenReply(content) {
    let parsed;
    try {
        parsed = JSON.parse(String(content || '').trim());
    }
    catch {
        throw new Error('口播整理没有返回有效 JSON');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
        typeof parsed.text !== 'string' || !parsed.text.trim() ||
        typeof parsed.emotion !== 'string' || !SPOKEN_EMOTIONS.has(parsed.emotion)) {
        throw new Error('口播整理缺少有效正文或表情');
    }
    return { text: parsed.text.trim(), emotion: parsed.emotion,
        gestureIntent: SPOKEN_GESTURES.has(parsed.gestureIntent) ? parsed.gestureIntent : 'none',
        intensity: Number.isFinite(parsed.intensity) && parsed.intensity >= 0 && parsed.intensity <= 1
            ? parsed.intensity : undefined };
}
async function prepareSpokenReply({ text, persona, outer, callModel, trace = () => { } }) {
    const original = String(text || '').trim();
    trace('decision', { inputChars: Array.from(original).length, personaChars: String(persona || '').length });
    if (!original) {
        trace('skipped', { reason: 'empty' });
        return { ok: true, text: '', emotion: null, rewritten: false };
    }
    if (!String(persona || '').trim()) {
        trace('failed', { reason: 'missing_persona' });
        throw new Error('口播重写缺少 AILIS 完整人设');
    }
    const startedAt = Date.now();
    trace('model_started', {});
    const result = await callModel({
        messages: [
            { role: 'system', content: `${persona}\n\n${rewriteInstruction(outer)}` },
            { role: 'user', content: original }
        ],
        tools: [],
        recordMemory: false,
        includeAilisMemory: false,
        timeoutMs: 45000
    });
    if (!result?.ok || !String(result.content || '').trim() || result.toolCalls?.length) {
        trace('failed', {
            reason: !result?.ok ? 'provider_failure' : result.toolCalls?.length ? 'unexpected_tool_call' : 'empty_response',
            providerCode: result?.code,
            httpStatus: result?.status,
            durationMs: Date.now() - startedAt
        });
        throw new Error(result?.error || '口播重写没有返回正文');
    }
    const spoken = parseSpokenReply(result.content);
    trace('model_completed', { outputChars: spoken.text.length, unchanged: spoken.text === original, emotion: spoken.emotion, durationMs: Date.now() - startedAt });
    return { ok: true, ...spoken, rewritten: true };
}
module.exports = { needsSpokenRewrite, prepareSpokenReply, REWRITE_INSTRUCTION };
