import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { AILISMemorySummary, EPISODE_LIMIT } = require('../electron/ailis-memory-summary.cjs');
const { SECTIONS, checkCandidate } = require('../electron/ailis-memory-summary-agent.cjs');
const { callDesktopLlmProvider } = require('../electron/desktop-llm-provider.cjs');
const hour = 3600000;
const exec = input => ({ toolCalls: [{ name: 'exec', arguments: { input } }] });
const readBatch = 'const c=JSON.parse(await tools.read_file({path:"changes.json"}));' +
    'for(const path of ["memory_summary.md", ...c.added]) text(await tools.read_file({path}));';
const draft = (body, id) => SECTIONS.map((s, i) => '# ' + s + '\n' +
    (i === 4 ? id : i === 1 ? body : '尚不确定')).join('\n\n');
const save = text => exec('text(await tools.write_file({path:"memory_summary.md",content:' + JSON.stringify(text) + '}));');

function fixture(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-episodes-test-'));
    const rootDir = path.join(dir, 'memory', 'episodes-v2');
    let now = 10 * hour, idle = true, id = 0;
    const calls = [], responses = [];
    const options = { rootDir, clock: () => now, isIdle: () => idle, llmClient: payload => {
        calls.push(payload);
        const value = responses.shift();
        return typeof value === 'function' ? value(payload) : value;
    } };
    const store = new AILISMemorySummary(options);
    t.after(() => {
        store.stop();
        assert.equal(path.dirname(dir), os.tmpdir());
        assert.ok(path.basename(dir).startsWith('ailis-episodes-test-'));
        fs.rmSync(dir, { recursive: true, force: true });
    });
    const capture = (users, compacted = false, sessionId = 'main') => store.capture({
        epoch: store.state().epoch, entry: { id: 'source' + (++id), ts: now, sessionId },
        users, assistant: '收到', compacted
    });
    const episode = summary => responses.push({ content: JSON.stringify({ summary }) });
    const merge = (text, id) => responses.push(exec(readBatch), save(draft(text, id)), { content: 'done' });
    return { store, options, dir, calls, responses, capture, episode, merge,
        advance: ms => { now += ms; }, busy: value => { idle = !value; } };
}

test('idle extraction, actual EXEC, correction, durable cursor, no replay and 6h merge cadence', async t => {
    const f = fixture(t);
    const { store } = f;
    f.capture(['我喜欢咖啡。']);
    f.advance(2 * hour - 1);
    assert.equal(await store.tick(), 'idle');
    f.advance(1);
    f.busy(true);
    assert.equal(await store.tick(), 'idle');
    assert.equal(f.calls.length, 0);
    f.busy(false);
    f.episode('以前喜欢咖啡。');
    f.merge('喜欢咖啡。', 'ep_2');
    assert.equal(await store.tick(), 'merged');
    assert.match(f.calls[2].messages.at(-1).content, /以前喜欢咖啡/);
    const first = store.snapshot();
    assert.equal(first.text, draft('喜欢咖啡。', 'ep_2'));
    assert.equal(first.version, 1);
    f.capture(['后来停喝了。', '更正：现在偶尔喝低因。'], true);
    f.episode('现在偶尔喝低因。');
    assert.equal(await store.tick(), 'extracted');
    assert.equal(f.calls.length, 5);
    assert.doesNotMatch(f.calls[4].messages[1].content, /我喜欢咖啡/);
    assert.deepEqual(JSON.parse(f.calls[4].messages[1].content).map(row => row.content),
        ['后来停喝了。', '更正：现在偶尔喝低因。', '收到']);
    const restarted = new AILISMemorySummary(f.options);
    assert.deepEqual(restarted.snapshot(), first);
    f.advance(6 * hour);
    f.merge('目前偶尔喝低因。', 'ep_5');
    assert.equal(await restarted.tick(), 'merged');
    assert.match(f.calls[6].messages.at(-1).content, /喜欢咖啡。[\s\S]*现在偶尔喝低因。/);
    assert.equal(restarted.snapshot().text, draft('目前偶尔喝低因。', 'ep_5'));
    assert.equal(restarted.status().cursor, 5);
    assert.equal(await restarted.tick(), 'idle');
});

test('bad extraction retains source, bad draft keeps old version, retry only repeats the failed stage', async t => {
    const f = fixture(t);
    f.capture(['原始事实'], true);
    f.responses.push({ content: '{"summary":"半截' });
    assert.equal(await f.store.tick(), 'failed');
    assert.equal(f.store.status().cursor, 0);
    assert.equal(await f.store.tick(), 'backoff');
    f.advance(hour);
    f.episode('已核对');
    f.merge('原始信息', 'ep_2');
    assert.equal(await f.store.tick(), 'merged');
    f.advance(6 * hour);
    f.capture(['新的纠正'], true);
    f.episode('纠正');
    f.merge('试图虚构来源', 'ep_999');
    assert.equal(await f.store.tick(), 'failed');
    assert.equal(f.store.status().unpublished, 1);
    assert.equal(f.store.snapshot().text, draft('原始信息', 'ep_2'));
    f.advance(hour);
    f.merge('更正后', 'ep_4');
    assert.equal(await f.store.tick(), 'merged');
    assert.equal(f.calls.filter(c => !c.tools.length).length, 3);
    assert.equal(f.store.snapshot().version, 2);
});

test('explicit no-signal advances once; overlong text is split without losing the middle', async t => {
    const f = fixture(t);
    const text = '前'.repeat(EPISODE_LIMIT) + '纠正🌱' + '尾'.repeat(EPISODE_LIMIT);
    f.capture([text], true);
    for (let i = 0; i < 10 && f.store.status().pending; i++) {
        f.episode('');
        assert.equal(await f.store.tick(), 'extracted');
    }
    assert.equal(f.store.status().pending, 0);
    assert.equal(f.store.status().episodes, 0);
    assert.ok(f.calls.length > 1);
    const rows = f.calls.flatMap(c => JSON.parse(c.messages[1].content));
    assert.equal(rows.filter(row => row.role === 'user').map(row => row.content).join(''), text);
    assert.equal(await f.store.tick(), 'idle');
});

test('reset during background work prevents resurrection and serializes across instances', async t => {
    const f = fixture(t);
    f.capture(['我的信息'], true);
    const other = new AILISMemorySummary(f.options);
    let finish;
    f.responses.push(() => new Promise(resolve => { finish = resolve; }));
    const pending = f.store.tick();
    assert.equal(await f.store.tick(), 'idle');
    await assert.rejects(other.tick(), { code: 'AILIS_SESSION_BUSY' });
    other.forget();
    finish({ content: '{"summary":"过期结果"}' });
    assert.equal(await pending, 'interrupted');
    assert.equal(f.store.status().pending, 0);
    assert.equal(f.store.status().episodes, 0);
    assert.equal(f.store.snapshot().text, '');
});

test('EXEC only sees this virtual directory; read-before-write, reference and size checks', async t => {
    const f = fixture(t);
    f.capture(['abc sk-12345678901234567890123'], true);
    f.episode('一段经历');
    f.responses.push(save(draft('未读', 'ep_2')), { content: 'done' });
    assert.equal(await f.store.tick(), 'failed');
    assert.doesNotMatch(f.calls[0].messages[1].content, /123456789/);
    f.advance(hour);
    f.responses.push(exec('text(await tools.read_file({path:"../state.json"}))'));
    assert.equal(await f.store.tick(), 'failed');
    const files = new Map([['episodes/ep_2.md', () => '']]);
    assert.ok(checkCandidate(draft('超'.repeat(15000), 'ep_2'), files));
    assert.ok(checkCandidate(draft('sk-123456789012345678901234', 'ep_2'), files));
    assert.ok(checkCandidate(draft('错误', 'ep_20'), files));
    assert.equal(checkCandidate(draft('有效', 'ep_2'), files), '');
});

function memoryClient(store, writable = false, sessionId = 'main') {
    const { recall, memories } = require('../electron/ailis-memory-files.cjs');
    const { validateAgainstSchema } = require('../electron/ailis-tool-contracts.cjs');
    const epoch = store.state().epoch;
    return async (name, args = {}) => {
        const result = await recall(store, { epoch, sessionId, writable, isActive: () => true,
            tool: 'memories.' + name, args });
        assert.deepEqual(validateAgainstSchema(result, memories.tools.find(t => t.name === name).output_schema), []);
        return result;
    };
}

test('memories: pending, unindexed, long transcript, 1-based offsets and revocation', async t => {
    const f = fixture(t);
    const { store } = f;
    const call = memoryClient(store, false, 'other');
    const original = '我之前说过' + '🌱'.repeat(6500) + '修正：我喜欢无糖';
    f.capture([original], true, 'other');
    const query = { path: 'history/current', queries: ['无糖'] };
    const { matches } = await call('search', query);
    assert.equal(matches.length, 1);
    assert.match(matches[0].content, /修正/);
    const pending = { path: matches[0].path };
    assert.match((await call('read', pending)).content, /无糖/);
    f.episode('');
    assert.equal(await store.tick(), 'extracted');
    await assert.rejects(call('read', pending), /invalid_memory_reference/);
    assert.equal((await call('search', { ...query, path: 'MEMORY.md' })).matches.length, 0);
    const archive = await call('search', query);
    assert.equal(archive.matches.length, 1);
    const path = archive.matches[0].path;
    const page = await call('read', { path, max_lines: 1 });
    assert.equal(page.truncated, true);
    assert.equal(JSON.parse(page.content).content, original);
    const end = await call('read', { path, line_offset: 2 });
    assert.equal(end.start_line_number, 2);
    assert.equal(end.truncated, false);
    assert.match(end.content, /收到/);
    await assert.rejects(call('read', { path: 'history/../../state.json' }), /invalid_memory_reference/);
    await assert.rejects(call('read', { path, line_offset: 0 }), /invalid_memory_arguments/);
    await assert.rejects(call('search', { queries: [''] }), /invalid_memory_queries/);
    assert.equal(store.forget('source1'), true);
    assert.equal(fs.existsSync(store.historyPath(2)), false);
    await assert.rejects(call('read', { path }), /memory_read_unavailable/);
});

test('memories: oversized legacy JSONL lines stay readable and searchable without rewriting history', async t => {
    const f = fixture(t);
    const call = memoryClient(f.store);
    const original = 'a'.repeat(11999) + '🌱' + 'b'.repeat(91000) + '结尾';
    f.capture([original], true);
    f.episode('');
    await f.store.tick();
    const match = (await call('search', { path: 'history', queries: ['结尾'] })).matches[0];
    assert.ok(match.match_line_number > 1);
    const first = await call('read', { path: match.path });
    assert.equal(first.truncated, true);
    const second = await call('read', { path: match.path, line_offset: first.content.split('\n').length + 1 });
    assert.equal(second.truncated, false);
    const lines = (first.content + '\n' + second.content).split('\n');
    assert.equal(lines[match.match_line_number - 1], match.content);
    assert.equal(lines.map(line => JSON.parse(line)).filter(row => row.role === 'user').map(row => row.content).join(''), original);
});

test('memories: directory listing, case, normalized terms and query-bound cursors', async t => {
    const f = fixture(t);
    const call = memoryClient(f.store);
    for (let i = 0; i < 11; i++) f.capture(['search token ' + i]);
    const root = await call('list');
    assert.equal(root.path, null);
    assert.ok(root.entries.some(e => e.path === 'history' && e.entry_type === 'directory'));
    const dir = { path: 'history/current', max_results: 8 };
    const page = await call('list', dir);
    assert.equal(page.entries.length, 8);
    const next = await call('list', { ...dir, cursor: page.next_cursor });
    const last = await call('list', { ...dir, cursor: next.next_cursor });
    assert.equal(next.entries.length, 8);
    assert.equal(last.entries.length, 6);
    assert.equal(last.next_cursor, null);
    assert.equal(new Set([...page.entries, ...next.entries, ...last.entries].map(e => e.path)).size, 22);
    assert.equal((await call('search', { ...dir, queries: ['SEARCH TOKEN'] })).matches.length, 0);
    const query = { ...dir, queries: ['SEARCH-TOKEN'], case_sensitive: false, normalized: true };
    const first = await call('search', query);
    assert.equal(first.matches.length, 8);
    assert.ok(first.truncated);
    const second = await call('search', { ...query, cursor: first.next_cursor });
    assert.equal(second.next_cursor, null);
    assert.equal(new Set([...first.matches, ...second.matches].map(h => h.path)).size, 11);
    await assert.rejects(call('search', { ...query, path: 'history', cursor: first.next_cursor }), /invalid_memory_cursor/);
});

test('memories: explicit notes, read-only scope, proximity matching, consolidation and forgetting', async t => {
    const f = fixture(t);
    const call = memoryClient(f.store, true);
    const readOnly = memoryClient(f.store);
    const filename = '2026-12-16T10-09-01-coffee.md';
    const note = '更正\n低因 咖啡\n停喝普通咖啡\n只在早餐';
    const add = 'add_ad_hoc_note';
    await assert.rejects(readOnly(add, { filename, note }), /memory_write_unavailable/);
    await assert.rejects(call(add, { filename, note: 'sk-' + '0'.repeat(35) }), /invalid_memory_note_secret/);
    await assert.rejects(call(add, { filename: '../' + filename, note }), /invalid_memory_note/);
    assert.deepEqual(await call(add, { filename, note }), {});
    await assert.rejects(call(add, { filename, note }), /memory_note_exists/);
    const dir = 'extensions/ad_hoc/notes';
    const path = dir + '/' + filename;
    assert.deepEqual((await readOnly('list', { path: dir })).entries, [{ path, entry_type: 'file' }]);
    assert.equal((await readOnly('read', { path })).content, note);
    const same = { path, queries: ['低因', '咖啡'], match_mode: { type: 'all_on_same_line' } };
    assert.equal((await call('search', same)).matches.length, 1);
    const nearby = { path, queries: ['咖啡', '早餐'], match_mode: { type: 'all_within_lines', line_count: 2 } };
    const result = await call('search', { ...nearby, context_lines: 1 });
    assert.deepEqual(result.matches, [{ path, match_line_number: 3, content_start_line_number: 2,
        matched_queries: nearby.queries, content: '低因 咖啡\n停喝普通咖啡\n只在早餐' }]);
    await assert.rejects(call('search', { ...nearby, match_mode: { type: 'all_within_lines' } }), /invalid_memory_arguments/);
    f.merge('只喝低因', 'ep_1');
    assert.equal(await f.store.tick(), 'merged');
    assert.match(f.store.snapshot().text, /只喝低因/);
    assert.equal(f.store.forget(filename), true);
    await assert.rejects(readOnly('read', { path }), /memory_read_unavailable/);
    await assert.rejects(memoryClient(f.store)('read', { path }), /invalid_memory_reference/);
});

test('forget by source removes the entire affected episode, invalidates old snapshots and rebuilds from the others', async t => {
    const f = fixture(t);
    const { store } = f;
    f.capture(['要删除的经历'], true);
    f.capture(['独立经历'], true);
    f.episode('要删除的经历');
    f.episode('独立经历');
    f.merge('有两段经历', 'ep_4');
    assert.equal(await store.tick(), 'extracted');
    assert.equal(await store.tick(), 'merged');
    const old = store.snapshot();
    assert.equal(store.forget('source1'), true);
    assert.notEqual(store.snapshot().epoch, old.epoch);
    assert.equal(store.snapshot().text, '');
    assert.equal(fs.existsSync(store.episodePath(2)), false);
    assert.equal(fs.existsSync(store.versionPath(old.version)), false);
    assert.equal(store.status().unpublished, 1);
    f.merge('仅剩独立经历', 'ep_4');
    assert.equal(await store.tick(), 'merged');
    assert.doesNotMatch(JSON.stringify(f.calls.at(-1).messages), /要删除的经历|有两段经历/);
    assert.equal(store.snapshot().text, draft('仅剩独立经历', 'ep_4'));
});

test('real desktop provider + unified turns: append-only, restart, policy changes and clear', async t => {
    const { AILISGateway } = require('../electron/ailis-gateway.cjs');
    const { projectChatRole } = require('../electron/ailis-provider-role-policy.cjs');
    let gateway;
    t.after(async () => { await gateway?.stop(); });
    const f = fixture(t);
    const requests = [], replies = [];
    let onRequest;
    const server = http.createServer(async (req, res) => {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const data = JSON.parse(raw);
        requests.push(data);
        if (onRequest) await onRequest(data);
        const reply = replies.shift() || { content: '回答正文' };
        const message = reply.toolCalls ? { role: 'assistant', content: '', tool_calls: reply.toolCalls.map(call => ({
            type: 'function', id: 'call_' + requests.length, function: { name: call.name, arguments: JSON.stringify(call.arguments) }
        })) } : { role: 'assistant', ...reply };
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ choices: [{ message, finish_reason: reply.finish || (reply.toolCalls ? 'tool_calls' : 'stop') }],
            usage: { prompt_tokens: 100, completion_tokens: 10 } }));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const settings = { provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1',
        model: 'test-model', apiKey: 'test-only', timeoutMs: 10000 };
    const makeGateway = enabled => new AILISGateway({
        port: 0, workspaceRoot: f.dir, projectRoot: path.resolve('.'),
        auditDir: f.dir, emberHarnessEnabled: false, memorySummaryEnabled: enabled,
        profileCurationLlm: payload => callDesktopLlmProvider(settings, payload)
    });
    gateway = makeGateway(true);
    t.after(() => {
        server.closeAllConnections();
        server.close();
    });
    const send = async (sessionId, message, memoryPolicy = 'read_write', overrides = {}) => {
        const result = await gateway.runAgent({ sessionId, message, context: {
            agentRole: 'unified_agent', agentLoop: 'llm', directToolExecutor: true, memoryPolicy, llmSettings: settings,
            ...overrides
        } });
        assert.equal(result.status, 'completed', result.error);
        return requests.at(-1).messages;
    };
    const first = await send('s', '我以前喜欢咖啡');
    const policyCount = messages => messages.filter(m => m.content?.includes('<ailis_memory_instructions>')).length;
    assert.equal(policyCount(first), 1);
    const execSpec = () => requests.at(-1).tools.find(t => t.function?.name === 'exec').function.description;
    assert.match(execSpec(), /memories__add_ad_hoc_note\(args:/);
    assert.equal(gateway.memorySummary.status().pending, 2);
    assert.equal(requests.length, 1);
    const advance = async (summary, n) => {
        replies.push({ content: JSON.stringify({ summary }) }, exec(readBatch), save(draft(summary, 'ep_' + n)), { content: 'done' });
        assert.equal(await gateway.memorySummary.tick(), 'merged');
        assert.equal(requests.at(-1).tools[0].function.name, 'exec');
        assert.equal(requests.at(-1).messages.at(-1).role, 'tool');
        assert.match(requests.at(-1).messages.at(-1).content, /"ok":true/);
    };
    gateway.memorySummary.clock = () => Date.now() + 3 * hour;
    replies.push({ content: '{"summary":"合法 JSON 但被截断"}', finish: 'length' });
    assert.equal(await gateway.memorySummary.tick(), 'failed');
    assert.equal(gateway.memorySummary.status().cursor, 0);
    gateway.memorySummary.clock = () => Date.now() + 3.5 * hour;
    await advance('第一版摘要', 2);
    const next = await send('s', '继续同一会话', 'read_only');
    assert.deepEqual(next.slice(0, first.length), first);
    assert.doesNotMatch(JSON.stringify(next), /第一版摘要/);
    const other = await send('other', '现在偶尔喝低因');
    const summaryMessage = other.find(m => m.content?.includes('第一版摘要'));
    assert.ok(summaryMessage);
    assert.equal(projectChatRole(summaryMessage, { provider: 'deepseek' }), 'user');
    gateway.memorySummary.clock = () => Date.now() + 10 * hour;
    await advance('第二版摘要', 4);
    await gateway.stop();
    gateway = makeGateway(true);
    const resumed = await send('other', '继续', 'read_only');
    assert.deepEqual(resumed.slice(0, other.length), other);
    assert.doesNotMatch(JSON.stringify(resumed), /第二版摘要/);
    assert.match(JSON.stringify(await send('fresh', '新的会话', 'read_only')), /第二版摘要/);
    assert.doesNotMatch(JSON.stringify(await send('fresh', '关闭', 'disabled')), /版摘要/);
    assert.doesNotMatch(JSON.stringify(requests.at(-1).tools), /memories__/);
    assert.equal(policyCount(requests.at(-1).messages), 0);
    const recallFrom = async (id, needle, scope) => {
        const source = 'const result=await tools.memories__search(' + JSON.stringify({ queries: [needle], path: 'MEMORY.md' }) +
            '); text(result); const hit=result.matches[0].content.split(" | ");' +
            'if(hit[1]!==' + JSON.stringify(scope) + ')throw Error("scope");' +
            'text(await tools.memories__read({path:hit[2]}));' +
            'const proof=await tools.memories__read({path:hit[3]}); store("memoryProof",proof);text(proof);';
        replies.push(exec(source), exec('text(load("memoryProof"))'));
        const messages = await send(id, '核对之前的原话', 'read_only', {
            permissionProfile: 'danger-full-access', approvalPolicy: 'auto', confirmationPolicy: 'auto',
            executeExternal: true, allowOutsideWorkspace: true, allowComputerWideAccess: true
        });
        const tools = requests.at(-1).tools;
        assert.match(execSpec(), /memories__search\(args:/);
        assert.doesNotMatch(execSpec(), /add_ad_hoc_note|memories_search|ailis_memory_instructions/);
        assert.ok(!tools.some(spec => spec.function.name.startsWith('memories')));
        assert.equal(policyCount(messages), 1);
        assert.equal(gateway.codeModeRuntime.sessionStore({ sessionId: id }).memoryProof, undefined);
        const results = messages.filter(m => m.role === 'tool');
        assert.match(results.at(-2).content, /episodes\/ep_/);
        return results.at(-1)?.content || '';
    };
    const past = await recallFrom('reader', '第一版摘要', 'other');
    assert.match(past, /我以前喜欢咖啡/);
    assert.doesNotMatch(past, /现在偶尔喝低因/);
    const reader = await send('reader', '临时禁用', 'disabled');
    assert.doesNotMatch(JSON.stringify(reader), /第一版摘要|我以前喜欢咖啡|memoryProof/);
    const { createExecToolSpec } = require('../electron/codex-code-mode-protocol.cjs');
    const { memoriesForTurn } = require('../electron/ailis-memory-files.cjs');
    const outside = await gateway.codeModeRuntime.execute({
        profileId: createExecToolSpec([memoriesForTurn(true)]).x_ailis_code_mode_profile,
        context: { sessionId: 'reader', runId: 'stale', recallCallId: 'prior' },
        input: 'text(await tools.memories__list({}));'
    });
    assert.match(outside.text, /memory_read_unavailable/);
    assert.equal(gateway.memorySummary.status().pending, 0);
    const old = gateway.sessionContextStore.getCheckpoint('other');
    old.items.push({ type: 'message', role: 'assistant',
        content: [{ type: 'output_text', text: 'historical trace '.repeat(12000) }] });
    gateway.sessionContextStore.commitCheckpoint('other', old);
    replies.push({ content: '<ailis_semantic_task_memory>\nObjective: continue the current read-only task. ' +
        'Evidence reference: evidence-ref-42. No remaining external actions.\n</ailis_semantic_task_memory>' });
    const compacted = await send('other', '接着刚才的任务', 'read_write',
        { contextSoftTokenLimit: 10000, contextHardTokenLimit: 20000, contextStopTokenLimit: 100000 });
    assert.match(JSON.stringify(requests.at(-2)), /ailis_semantic_compaction_request/);
    assert.doesNotMatch(JSON.stringify(requests.at(-2)), /第一版摘要/);
    assert.doesNotMatch(JSON.stringify(compacted), /第一版摘要/);
    assert.equal(compacted.filter(m => m.content?.includes('第二版摘要')).length, 1);
    assert.ok(gateway.memorySummary.state().pending.at(-1).sealed);
    const earlier = await recallFrom('other', '第二版摘要', 'current');
    assert.match(earlier, /现在偶尔喝低因/);
    assert.doesNotMatch(earlier, /我以前喜欢咖啡/);
    let accepted;
    onRequest = async () => {
        onRequest = null;
        accepted = await gateway.runAgent({ sessionId: 'steer', agentRole: 'main', message: '中途修正A' });
    };
    const steered = await send('steer', '原始要求A');
    assert.ok(accepted.steerAccepted);
    assert.match(JSON.stringify(steered), /中途修正A/);
    const parts = gateway.memorySummary.state().pending.filter(row => row.session === 'steer')
        .map(row => JSON.parse(fs.readFileSync(gateway.memorySummary.pendingPath(row.n), 'utf8')).content);
    assert.deepEqual(parts, ['原始要求A', '中途修正A', '回答正文']);
    replies.push(exec('text(await tools.memories__add_ad_hoc_note({filename:"2026-12-16T09-22-00-tea.md",note:"红茶"}));' +
        'text(await tools.memories__list({path:"extensions/ad_hoc/notes"}));'));
    const written = await send('note', '请记住我喜欢红茶', 'read_write', {
        permissionProfile: 'danger-full-access', approvalPolicy: 'auto', confirmationPolicy: 'auto',
        executeExternal: true, allowOutsideWorkspace: true, allowComputerWideAccess: true
    });
    assert.match(written.filter(m => m.role === 'tool').at(-1).content, /-tea.md/);
    assert.equal(gateway.memorySummary.state().episodes.at(-1).title, '红茶');
    await gateway.stop();
    gateway = makeGateway(false);
    assert.equal((await gateway.clearMemory()).ok, true);
    await gateway.stop();
    gateway = makeGateway(true);
    assert.equal(gateway.memorySummary.snapshot().text, '');
    assert.doesNotMatch(JSON.stringify(await send('other', '再次恢复', 'read_only')), /版摘要/);
});
