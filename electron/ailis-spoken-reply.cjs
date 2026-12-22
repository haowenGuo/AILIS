'use strict';
const { performancePrompt, paintedPrompt, validPerformance, validIntent } = require('./r12-performance.mjs');
const SPOKEN_EMOTIONS = new Set([
    'neutral', 'relaxed', 'happy', 'shy', 'sad', 'anxious',
    'angry', 'tired', 'surprised', 'thinking', 'focused', 'comforting',
    'serious', 'suspicious', 'jealous', 'bored', 'victory', 'sleep', 'love'
]);
const SPOKEN_GESTURES = new Set(['none', 'greeting', 'farewell', 'smile', 'wink', 'present',
    'celebrate', 'surprised', 'curious', 'agree', 'decline', 'sleepy', 'thanks', 'thinking']);
// Spoken cues are authored R12 clips, not synonyms for emotional intensity.
// Idle, Listen and Speak belong to the activity/audio state machine.
const R12_SPOKEN_MOTIONS = Object.freeze({
    none: '自然陈述，不加手势', Smile: '笑着回应对方', Welcome: '招呼来人',
    FarewellWave: '仅限独立的道别短句', Wink: '俏皮地眨一只眼', Present: '向听者介绍一件事',
    CompareSides: '左右对照两个选项，不用于先后步骤', Think: '停下来思索',
    Curious: '好奇探询', Surprise: '意外反应', Agree: '点头赞同', Decline: '摇头否定',
    Thanks: '我向对方道谢，不用于回应别人的感谢', WarmThanks: '我向对方郑重致谢', FormalBow: '正式行礼鞠躬，并非热情就要鞠躬',
    Cheer: '欢庆', SoftCheer: '克制地庆祝', Sleepy: '显出困意', Yawn: '真的打哈欠'
});
const FIXED_RESULT_PROTOCOL = `本角色使用 R12 Live2D。只输出 JSON 对象，beats 为 1 至 3 个片段的数组。每拍必填 text、emotion、motion、intensity；自然对话默认 motion="none"，有交流意图就交给动作导演（intent）。
各段 text 直接拼接，段间不会自动加空格；英文分段时把句间空格留在前段末尾。保留标点，不重复，不写表演说明。
emotion 只选 ${[...SPOKEN_EMOTIONS].join('、')}（好奇用 thinking 或 surprised，不能发明新值）。intensity 是 0 到 1 的表现强度，按语气区分轻微、自然、强烈。不要输出旧的 gestureIntent。
先定台词，再按交流意图变化切段。每拍一开口就触发表情和动作，按段首选，不依据后文或引文。比如先致谢、再说明、最后告别分三拍，告别拍只放告别本身。连续平静说明合为一拍，来不及分段不抢拍。` + performancePrompt + `
仅当本人明确演示固定动作而非自然交流时，motion 才可用以下非 none 名称，不同时填 intent 或 performance：
${Object.entries(R12_SPOKEN_MOTIONS).filter(([id]) => id !== 'none').map(([id, gloss]) => id + '=' + gloss).join('；')}。
动作名描述的是身体表演，不是台词分类。普通问好、庆祝、道别等用 motion="none" 和 intent。本人真的做出微笑、打哈欠、鞠躬这类动作则直接指定 Smile、Yawn、FormalBow，不能拿相近的交流意图代替。`;
const REWRITE_INSTRUCTION = `你负责为 AILIS 已写好的回答配音。只使用原文信息，不回应、不续写、不翻译。保留原文的称呼、人称、致谢和告别。不要把未做的事说成承诺，不推断原因或新增建议。
纯口语只标注表演，不改台词。数字、单位符号、比较边界原样保留，不换算、不改成近似叫法。
代码、配置项和日志要讲给不看屏幕的人听：直接说它表示什么，不读变量名、标记名、运算符或字面值，拆开读也不行。仅当答案就是准确名称或拼写时，保留原名和大小写。省略 Markdown、网址和路径。
长文已在屏幕上。先把更正和例外合入结论，第一句就说清最终谁能做什么、何时做，不要先报原计划再改口。再说限制、仍未确定的事和必要的下一步。保留关键数字、单位和否定，省去标题、背景和内部流程。整条简报通常两三句（中文约 50 至 80 字），事实完整优先。若步骤本身就是答案，保留顺序和前提。
` + FIXED_RESULT_PROTOCOL;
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
function parseSpokenReply(content, trace, painted) {
    let parsed;
    try {
        parsed = JSON.parse(String(content || '').trim());
    }
    catch {
        throw new Error('口播整理没有返回有效 JSON');
    }
    if (parsed && Object.hasOwn(parsed, 'beats')) {
        if (!Array.isArray(parsed.beats) || parsed.beats.length < 1 || parsed.beats.length > 3)
            throw new Error('口播分段数量无效');
        const beats = parsed.beats.map((b,index) => {
            const hasIntent = b && Object.hasOwn(b, 'intent');
            if (hasIntent && validIntent(b.intent) && !Object.hasOwn(b,'motion') && !Object.hasOwn(b,'performance'))
                b = { ...b, motion:'none' };
            if (!b || typeof b.text !== 'string' || !b.text.trim() || !SPOKEN_EMOTIONS.has(b.emotion) ||
                typeof b.motion !== 'string' || !Object.hasOwn(R12_SPOKEN_MOTIONS, b.motion) ||
                !Number.isFinite(b.intensity) || b.intensity < 0 || b.intensity > 1)
                throw new Error('口播分段包含无效文本、表情或动作');
            const beat = { text: b.text, emotion: b.emotion, motion: b.motion, intensity: b.intensity };
            if (Object.hasOwn(b, 'performance')) {
                // An unusable optional movement must never cost the caller a valid voice line.
                if (b.motion === 'none' && validPerformance(b.performance, {painted,emotion:b.emotion})) beat.performance = b.performance;
                else trace('performance_rejected', {
                    beat:index, reason: b.motion !== 'none' ? 'motion_conflict' :
                        b.performance?.hands && (b.performance.leftHand || b.performance.rightHand)
                            ? 'hand_conflict' : 'invalid_performance'
                });
            }
            if (hasIntent) {
                // An explicit instruction always wins. Never replace an invalid
                // explicit gesture with a locally improvised one, either.
                if (b.motion !== 'none' || Object.hasOwn(b,'performance'))
                    trace('performance_rejected', {beat:index, reason:'intent_conflict'});
                else if (validIntent(b.intent)) beat.intent = b.intent;
                else trace('performance_rejected', {beat:index, reason:'invalid_intent'});
            }
            return beat;
        });
        return { text: beats.map(b => b.text).join('').trim(), emotion: beats[0].emotion, beats };
    }
    // Older providers may still answer with the single-cue contract.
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
async function prepareSpokenReply({ text, persona, outer, callModel, trace = () => { }, painted = false }) {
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
            { role: 'system', content: `${persona}\n\n${rewriteInstruction(outer)}${painted === true ? paintedPrompt : ''}` },
            { role: 'assistant', content: original },
            { role: 'user', content: '把你上一条回答转成口播，保持原文语言、说话人、听话人和事实。自然对话原样说，长报告只说最终要点，代码讲含义。' +
                (painted === true ? '先分清本人表演与讲解、转述。自然对话用 intent，教学步骤不是本人的表演。只有我明确做的身体动作才直接指定；左右手同时分工一拍，先后动作分拍，否定和肯定必须分拍。核对末拍无遗漏。' : '') +
                '按系统规定的 JSON 输出。' }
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
    const spoken = parseSpokenReply(result.content, trace, painted === true);
    trace('model_completed', { outputChars: spoken.text.length, unchanged: spoken.text === original, emotion: spoken.emotion, durationMs: Date.now() - startedAt });
    return { ok: true, ...spoken, rewritten: true };
}
module.exports = { needsSpokenRewrite, prepareSpokenReply, REWRITE_INSTRUCTION, R12_SPOKEN_MOTIONS, SPOKEN_EMOTIONS };
