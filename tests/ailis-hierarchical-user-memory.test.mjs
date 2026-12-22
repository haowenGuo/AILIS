import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { AILISHierarchicalUserMemory, USER_UNDERSTANDING_PROMPT, DEFAULT_MERGE_INPUT_TOKENS } = require('../electron/ailis-hierarchical-user-memory.cjs');
const { AILISMemoryRuntime } = require('../electron/ailis-memory-store.cjs');
const { AILISGateway } = require('../electron/ailis-gateway.cjs');
const { AILISContextCompiler } = require('../electron/ailis-context-compiler.cjs');

async function fixture(t, options = {}) {
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'ailis-hierarchical-test-'));
    t.after(() => fsp.rm(root, { recursive: true, force: true }));
    const calls = [];
    const llmClient = async input => { calls.push(input); return { ok: true, content: 'Known user understanding. '.repeat(6) }; };
    const store = new AILISHierarchicalUserMemory({ rootDir: path.join(root, 'hierarchy'), llmClient,
        maxPromptChars: 2000, mergeInputTokens: 100, ...options });
    return { root, store, calls };
}

const add = (store, id, text = 'past conversation '.repeat(25)) => store.appendCompaction({
    sessionId: 'one-user', sourceId: id, summary: text, at: `2026-10-${String(10 + Number(id.replace(/\D/g, '') || 0)).padStart(2, '0')}T00:00:00Z`
});

test('empty hierarchy contains no inherited profile, does not call the LLM', async t => {
    const { store, calls } = await fixture(t);
    assert.equal(store.buildPromptContext(), '');
    assert.equal((await store.consolidate()).status, 'completed');
    assert.equal(calls.length, 0);
});

test('capture reuses existing compaction, is durable and idempotent', async t => {
    const { store, calls } = await fixture(t);
    assert.equal(add(store, '1').status, 'captured');
    assert.equal(add(store, '1').status, 'duplicate');
    assert.equal(calls.length, 0);
    const restored = new AILISHierarchicalUserMemory({ rootDir: store.rootDir, maxPromptChars: 2000 });
    assert.equal(restored.getStatus().capturedCount, 1);
    assert.match(restored.buildPromptContext(), /past conversation/);
});

test('same-layer summaries roll up recursively, children are archived not injected twice', async t => {
    const { store, calls } = await fixture(t);
    for (let i = 1; i <= 8; i++) { add(store, String(i)); await store.consolidate(); }
    assert.ok(store.getStatus().mergeCount >= 4);
    assert.ok(store.getStatus().layers.some(level => level >= 2));
    assert.ok(store.buildPromptContext().length <= store.maxPromptChars + 60);
    const activeIds = new Set(store.state.frontier.map(node => node.id));
    for (const node of store.state.frontier) for (const child of node.children) {
        assert.ok(!activeIds.has(child));
        assert.ok(fs.existsSync(path.join(store.nodesDir, `${child}.json`)));
    }
    assert.equal(add(store, '1').status, 'duplicate');
    assert.equal(calls[0].messages[0].content, USER_UNDERSTANDING_PROMPT);
    assert.match(USER_UNDERSTANDING_PROMPT, /家庭与重要社会关系/);
    assert.match(USER_UNDERSTANDING_PROMPT, /误解与修复/);
});

test('compaction archive orphan is recovered when a state write did not commit', async t => {
    const { store } = await fixture(t);
    store.save();
    const before = fs.readFileSync(store.statePath, 'utf8');
    add(store, '1');
    fs.writeFileSync(store.statePath, before);
    const restored = new AILISHierarchicalUserMemory({ rootDir: store.rootDir });
    assert.equal(add(restored, '1').status, 'captured');
    assert.equal(restored.state.frontier.length, 1);
});

test('failed state commit does not expose a phantom capture or suppress retry', async t => {
    const { store } = await fixture(t);
    const file = store.statePath;
    store.statePath = store.rootDir;
    assert.throws(() => add(store, '1'));
    assert.equal(store.getStatus().capturedCount, 0);
    assert.equal(store.buildPromptContext(), '');
    store.statePath = file;
    assert.equal(add(store, '1').status, 'captured');
    assert.equal(store.getStatus().capturedCount, 1);
});

for (const [label, response] of [
    ['empty', { ok: true, content: '' }],
    ['failed', { ok: false, error: 'synthetic failure' }],
    ['truncated', { ok: true, content: 'incomplete', finish_reason: 'length' }],
    ['tool call', { ok: true, content: 'not an answer', toolCalls: [{ name: 'exec' }] }]
]) test(`${label} LLM output never consumes original summaries`, async t => {
    const { store } = await fixture(t, { llmClient: async () => response });
    add(store, '1'); add(store, '2');
    const before = store.state.frontier.map(node => node.id);
    const result = await store.consolidate();
    assert.equal(result.ok, false);
    assert.deepEqual(store.state.frontier.map(node => node.id), before);
    assert.equal(store.state.mergeCount, 0);
    assert.ok(store.getStatus().lastError);
});

test('complete long rollup has no character/shrink cap and is persisted intact without self-recompression', async t => {
    const longSummary = '用户明确描述了背景、家庭、兴趣、关系变化与近期生活状态。'.repeat(700);
    let calls = 0;
    const { store } = await fixture(t, { llmClient: async payload => {
        calls++;
        const input = JSON.parse(payload.messages[1].content);
        assert.equal(Object.hasOwn(input, 'outputMaxCharacters'), false);
        for (const key of ['max_tokens', 'maxTokens', 'max_output_tokens', 'maxOutputTokens']) {
            assert.equal(Object.hasOwn(payload, key), false);
        }
        assert.equal(payload.messages[0].content, USER_UNDERSTANDING_PROMPT);
        return { ok: true, content: longSummary, finishReason: 'stop' };
    } });
    add(store, '1'); add(store, '2');
    const result = await store.consolidate();
    assert.equal(result.ok, true);
    assert.equal(result.merges, 1);
    assert.equal(calls, 1, 'a single large parent must wait for another same-layer node');
    assert.equal(store.getStatus().pending, false);
    assert.equal(store.state.frontier[0].text, longSummary);
    assert.equal(JSON.parse(await fsp.readFile(path.join(store.nodesDir, store.state.frontier[0].id + '.json'))).text, longSummary);
    const restored = new AILISHierarchicalUserMemory({ rootDir: store.rootDir, mergeInputTokens: 100 });
    assert.equal(restored.state.frontier[0].text, longSummary);
    assert.equal(restored.getStatus().promptPreviewTruncated, true);
});

test('later correction is supplied intact and can replace an earlier assumption', async t => {
    const { store } = await fixture(t, { llmClient: async input => {
        const payload = JSON.parse(input.messages[1].content);
        assert.match(payload.summaries[0].text, /old assumption/);
        assert.match(payload.summaries[1].text, /explicit correction/);
        return { ok: true, content: 'User prefers detailed reasoning, not repetitive filler.' };
    } });
    add(store, '1', 'old assumption: short replies always. '.repeat(12));
    add(store, '2', 'explicit correction: detailed reasoning, no repetitive filler. '.repeat(9));
    assert.equal((await store.consolidate()).ok, true);
    assert.doesNotMatch(store.buildPromptContext(), /short replies always/);
    assert.match(store.buildPromptContext(), /detailed reasoning/);
});

test('concurrent new capture survives a pending consolidation', async t => {
    let release;
    const { store } = await fixture(t, { llmClient: () => new Promise(resolve => { release = resolve; }) });
    add(store, '1'); add(store, '2');
    const pending = store.consolidate();
    const third = add(store, '3', 'recent explicit change');
    release({ ok: true, content: 'Earlier user understanding.' });
    assert.equal((await pending).ok, true);
    assert.ok(store.state.frontier.some(node => node.id === third.id));
});

test('clear during an LLM call cannot resurrect forgotten active memory', async t => {
    let release;
    const { store } = await fixture(t, { llmClient: () => new Promise(resolve => { release = resolve; }) });
    add(store, '1'); add(store, '2');
    const pending = store.consolidate(); store.reset();
    release({ ok: true, content: 'Old private profile.' });
    assert.equal((await pending).status, 'reset_during_consolidation');
    assert.equal(store.buildPromptContext(), '');
    assert.equal(store.getStatus().capturedCount, 0);
});

test('injection preview budget never promotes complete stored nodes ahead of their token threshold', async t => {
    const { store } = await fixture(t, { maxPromptChars: 450,
        mergeInputTokens: 8192, llmClient: async () => ({ ok: true, content: 'A compact complete user understanding.' }) });
    add(store, '1', 'x'.repeat(340)); add(store, '2', 'y'.repeat(340));
    assert.equal((await store.consolidate()).ok, true);
    assert.equal(store.state.frontier.length, 2);
    assert.equal(store.state.mergeCount, 0);
    assert.equal(store.getStatus().pending, false);
    assert.equal(store.getStatus().promptPreviewTruncated, true);
    assert.match(store.buildPromptContext(), /本轮注入预算预览/);
    assert.ok(store.buildPromptContext().indexOf('yyyy') < store.buildPromptContext().indexOf('xxxx'));
    assert.equal(JSON.parse(await fsp.readFile(path.join(store.nodesDir, store.state.frontier[0].id + '.json'))).text, 'x'.repeat(340));
    add(store, '3', 'NEW EXPLICIT CORRECTION');
    assert.match(store.buildPromptContext(), /NEW EXPLICIT CORRECTION/);
});

test('default per-layer threshold is the same 460800-token conversation compaction baseline, not 8192', async t => {
    const { store, calls } = await fixture(t, { mergeInputTokens: null });
    assert.equal(DEFAULT_MERGE_INPUT_TOKENS, 460800);
    assert.equal(store.getStatus().mergeInputTokens, DEFAULT_MERGE_INPUT_TOKENS);
    add(store, '1', 'a'.repeat(20000)); add(store, '2', 'b'.repeat(20000));
    assert.equal((await store.consolidate()).merges, 0);
    assert.equal(calls.length, 0);
    assert.equal(store.state.frontier.length, 2);
});

test('default threshold is reached at 460800 estimated tokens, not the preview character ceiling', async t => {
    const { store, calls } = await fixture(t, { mergeInputTokens: null });
    add(store, '1', 'a '.repeat(460798)); add(store, '2', 'b '.repeat(460798));
    assert.equal((await store.consolidate()).merges, 0);
    add(store, '3', '12345678');
    assert.equal((await store.consolidate()).merges, 1);
    assert.equal(calls.length, 1);
    assert.deepEqual(store.getStatus().layers, [1]);
});

test('all layers inherit the actual summary1 hard threshold and restore it after restart', async t => {
    const { store } = await fixture(t, { mergeInputTokens: null, maxPromptChars: 450 });
    store.appendCompaction({ sessionId: 'synthetic', sourceId: '1', summary: 'a'.repeat(800),
        budgetReport: { inputLimitTokens: 2400, thresholdTokens: { soft: 150, hard: 400, stop: 500 } } });
    add(store, '2', 'b'.repeat(800));
    assert.equal(store.getStatus().mergeInputTokens, 400);
    assert.equal(store.getStatus().mergeThresholdSource, 'conversation_compaction_hard_threshold');
    assert.equal((await store.consolidate()).merges, 1);
    add(store, '3', 'c'.repeat(800)); add(store, '4', 'd'.repeat(800));
    assert.equal((await store.consolidate()).merges, 1);
    assert.equal(store.state.frontier.filter(node => node.level === 1).length, 2);
    assert.equal(store.getStatus().pending, false, 'neither preview overflow nor different layers may force a promotion');
    const restored = new AILISHierarchicalUserMemory({ rootDir: store.rootDir });
    assert.equal(restored.mergeInputTokens, 400);
    assert.equal(restored.getStatus().pending, false);
    restored.appendCompaction({ sessionId: 'synthetic', sourceId: '5', summary: 'changed model window',
        budgetReport: { inputLimitTokens: 9000, thresholdTokens: { hard: 8100 } } });
    assert.equal(restored.mergeInputTokens, 8100);
});

test('combined snapshot keeps preferences, relationship, project and evidence alongside a long summary', async t => {
    const { root, store } = await fixture(t, { maxPromptChars: 3000 });
    const memory = new AILISMemoryRuntime({ rootDir: path.join(root, 'memory'),
        hierarchicalUserMemory: store, rsiRetrievalEnabled: true });
    memory.updateBlock('user', 'ordinary user profile');
    memory.updateBlock('relationship', 'ordinary relationship');
    memory.updateBlock('project', 'ordinary project');
    memory.recordTurn({ userMessage: 'inspect satellite', assistantMessage: 'evidence of satellite' });
    const compiler = new AILISContextCompiler({ memoryRuntime: memory });
    const opts = { agentMode: 'unified', currentUserMessage: 'satellite', maxChars: 20000,
        interactionPreferences: 'prefer short replies' };
    const before = compiler.compile(opts);
    add(store, '1', 'Family history start ' + 'a'.repeat(15000) + ' recent correction');
    const after = compiler.compile(opts);
    const prompt = after.asDeveloperInstruction();
    for (const expected of ['ordinary user profile', 'ordinary relationship', 'ordinary project',
        'prefer short replies', 'evidence of satellite', 'Family history start', 'recent correction']) {
        assert.ok(prompt.includes(expected), expected);
    }
    for (const section of before.sections) assert.equal(after.budgets[section.id], section.budgetTokens);
    assert.equal(after.budgets.hierarchy, before.budgets.current_task);
    assert.ok(prompt.length <= opts.maxChars);
    assert.equal(compiler.compile({ ...opts, agentMode: 'task_agent' }).asDeveloperInstruction()
        .includes('Family history start'), false);
    memory.clearMemory();
    assert.equal(store.buildPromptContext(), '');
});

test('ordinary curation runs even when the hierarchy model fails; retry and stale capture are safe', async t => {
    const { root, store } = await fixture(t, { llmClient: async () => ({ ok: false }) });
    let calls = 0;
    const gateway = new AILISGateway({ auditDir: path.join(root, 'gateway'), workspaceRoot: root,
        hierarchicalUserMemory: store, emberHarnessEnabled: false,
        userProfileCurator: { runDailyCuration: () => { calls++; return { ok: true }; } } });
    t.after(() => gateway.stop());
    const payload = { epoch: store.state.epoch, sessionId: 'one', summary: 'a'.repeat(500),
        mode: 'portable_semantic_summary' };
    assert.equal(gateway.recordHierarchicalCompaction({ ...payload, mode: 'opaque' }).status, 'not_applicable');
    for (const responseId of ['a','b']) gateway.recordHierarchicalCompaction({ ...payload, responseId });
    assert.equal((await gateway.runScheduledProfileCuration()).ok, true);
    assert.equal(calls, 1);
    assert.equal(store.getStatus().activeNodeCount, 2);
    store.llmClient = async () => ({ ok: true, content: 'consolidated result' });
    await gateway.runScheduledProfileCuration();
    assert.equal(calls, 2);
    assert.deepEqual(store.getStatus().layers, [1]);
    assert.deepEqual(store.getStatus().layerStats, [{ level: 1, nodes: 1, tokens: 5 }]);
    gateway.memoryRuntime.clearMemory();
    assert.equal(gateway.recordHierarchicalCompaction(payload).status, 'not_applicable');
    assert.equal(store.getStatus().activeNodeCount, 0);
});

test('a clear with the experiment off also invalidates the stored hierarchy', async t => {
    const { root, store } = await fixture(t);
    add(store, '1');
    new AILISMemoryRuntime({ rootDir: root }).clearMemory();
    assert.equal(new AILISHierarchicalUserMemory({ rootDir: store.rootDir }).buildPromptContext(), '');
});
